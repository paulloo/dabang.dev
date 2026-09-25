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
} from "@repo/model-core";
import type {
  PluginWorkerRequest,
  PluginWorkerResponse,
} from "@repo/plugin-sdk";
import { PREPROCESS_CONFIG } from "./config";
import { BG_ERRORS } from "./errors";
import { toTensor } from "./lib/preprocess";
import type {
  InitPayload,
  InitResult,
  SegmentPayload,
  SegmentResult,
} from "./protocol";

let session: ort.InferenceSession | null = null;
let activeBackend: InitResult["backend"] | null = null;
let fallbackReason: string | null = null;

const ARTIFACTS: ArtifactSet = {
  base: { mjs: standardMjs, wasm: standardWasm },
  asyncify: { mjs: asyncifyMjs, wasm: asyncifyWasm },
  jspi: { mjs: jspiMjs, wasm: jspiWasm },
};

function configureRuntime(backend: InitPayload["backend"]): void {
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = resolveWasmPaths(backend, ARTIFACTS, detectJspi());
}

async function initialize(payload: InitPayload): Promise<InitResult> {
  if (session && activeBackend === payload.backend)
    return { backend: activeBackend, fallbackReason };
  await session?.release();
  session = null;
  fallbackReason = null;
  configureRuntime(payload.backend);
  const bytes = new Uint8Array(payload.modelBytes);
  try {
    session = await ort.InferenceSession.create(bytes, {
      executionProviders: [payload.backend],
      graphOptimizationLevel: "all",
    });
    activeBackend = payload.backend;
  } catch (error) {
    if (payload.backend !== "webgpu") throw error;
    fallbackReason = error instanceof Error ? error.message : String(error);
    session = await ort.InferenceSession.create(bytes, {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    });
    activeBackend = "wasm";
  }
  return { backend: activeBackend, fallbackReason };
}

async function segment(payload: SegmentPayload): Promise<SegmentResult> {
  if (!session) throw new Error(BG_ERRORS.notLoaded);
  const rgba = new Uint8ClampedArray(payload.rgba);
  const tensor = toTensor(
    rgba,
    payload.width,
    payload.height,
    PREPROCESS_CONFIG,
  );
  const input = new ort.Tensor("float32", tensor, [
    1,
    3,
    PREPROCESS_CONFIG.size,
    PREPROCESS_CONFIG.size,
  ]);
  const results = await session.run({ [session.inputNames[0]]: input });
  const result = results[session.outputNames[0]];
  if (!(result.data instanceof Float32Array))
    throw new Error(BG_ERRORS.maskFormat);
  const output = new Float32Array(result.data);
  return { output, size: PREPROCESS_CONFIG.size };
}

// Returns a code (translated on the main thread) or the raw engine message.
function errorMessage(error: unknown): string {
  const value = error instanceof Error ? error.message : String(error);
  if (/out of memory|oom|allocation/i.test(value)) {
    return BG_ERRORS.outOfMemory;
  }
  return value || BG_ERRORS.inferenceFailed;
}

self.onmessage = async (event: MessageEvent<PluginWorkerRequest>) => {
  const { requestId, type, payload } = event.data;
  try {
    const result =
      type === "init"
        ? await initialize(payload as InitPayload)
        : type === "segment"
          ? await segment(payload as SegmentPayload)
          : null;
    if (!result) return;
    const response: PluginWorkerResponse<typeof result> = {
      requestId,
      status: "done",
      result,
    };
    const transfer = "output" in result ? [result.output.buffer] : [];
    self.postMessage(response, { transfer });
  } catch (error) {
    const response: PluginWorkerResponse<never> = {
      requestId,
      status: "error",
      message: errorMessage(error),
    };
    self.postMessage(response);
  }
};
