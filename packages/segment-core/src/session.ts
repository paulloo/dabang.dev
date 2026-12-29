import * as ort from "onnxruntime-web/webgpu";
import standardMjs from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import standardWasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
// The `.jsep` build is deliberately not imported — see ArtifactSet in
// @repo/model-core's runtime-paths. It is unusable under ORT 1.27 and its
// 26.8 MB wasm exceeds Cloudflare's 25 MiB per-asset limit, failing the deploy.
import asyncifyMjs from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";
import asyncifyWasm from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import jspiMjs from "onnxruntime-web/ort-wasm-simd-threaded.jspi.mjs?url";
import jspiWasm from "onnxruntime-web/ort-wasm-simd-threaded.jspi.wasm?url";
import {
  detectJspi,
  resolveWasmPaths,
  type ArtifactSet,
  type Backend,
} from "@repo/model-core";
import { PREPROCESS_CONFIG } from "./config";
import { BG_ERRORS } from "./errors";
import { toTensor } from "./preprocess";

const ARTIFACTS: ArtifactSet = {
  base: { mjs: standardMjs, wasm: standardWasm },
  asyncify: { mjs: asyncifyMjs, wasm: asyncifyWasm },
  jspi: { mjs: jspiMjs, wasm: jspiWasm },
};

function configureRuntime(backend: Backend): void {
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = resolveWasmPaths(backend, ARTIFACTS, detectJspi());
}

/** Releases ORT tensor memory; tolerant of non-tensor values and test doubles. */
function disposeTensor(value: unknown): void {
  try {
    (value as { dispose?: () => void } | null)?.dispose?.();
  } catch {
    // Already disposed or not disposable.
  }
}

/**
 * Active ONNX Runtime segmentation session with normalized tensor inference and
 * idempotent resource cleanup.
 */
export type SegmentSession = {
  backend: Backend;
  fallbackReason: string | null;
  infer(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
  ): Promise<{ output: Float32Array; size: number }>;
  release(): Promise<void>;
};

/**
 * Creates a segmentation session from raw ONNX model bytes, falling back from
 * WebGPU to WASM when WebGPU session creation fails.
 */
export async function createSegmentSession(
  modelBytes: ArrayBuffer,
  backend: Backend,
): Promise<SegmentSession> {
  configureRuntime(backend);
  const bytes = new Uint8Array(modelBytes);
  let session: ort.InferenceSession | null = null;
  let activeBackend: Backend = backend;
  let fallbackReason: string | null = null;

  try {
    session = await ort.InferenceSession.create(bytes, {
      executionProviders: [backend],
      graphOptimizationLevel: "all",
    });
  } catch (error) {
    if (backend !== "webgpu") throw error;
    fallbackReason = error instanceof Error ? error.message : String(error);
    session = await ort.InferenceSession.create(bytes, {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    });
    activeBackend = "wasm";
  }

  return {
    backend: activeBackend,
    fallbackReason,
    async infer(rgba: Uint8ClampedArray, width: number, height: number) {
      if (!session) throw new Error(BG_ERRORS.notLoaded);
      const tensor = toTensor(rgba, width, height, PREPROCESS_CONFIG);
      const input = new ort.Tensor("float32", tensor, [
        1,
        3,
        PREPROCESS_CONFIG.size,
        PREPROCESS_CONFIG.size,
      ]);
      const results = await session.run({ [session.inputNames[0]]: input });
      try {
        const result = results[session.outputNames[0]];
        if (!(result.data instanceof Float32Array)) {
          throw new Error(BG_ERRORS.maskFormat);
        }
        const output = new Float32Array(result.data);
        return { output, size: PREPROCESS_CONFIG.size };
      } finally {
        // ISNet emits several 1024x1024 maps per run; without dispose() each
        // inference leaks tens of MB of WASM/WebGPU memory in batch mode.
        disposeTensor(input);
        for (const tensor of Object.values(results)) disposeTensor(tensor);
      }
    },
    async release() {
      const current = session;
      session = null;
      await current?.release();
    },
  };
}
