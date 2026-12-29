// 必须是 worker 安全的子路径，理由同 `worker.ts` 顶部注释：包根 barrel 会拉进
// React 组件，Vite 开发模式的 React Refresh preamble 会解引用 `window`。
// 用 `onnxruntime-web/wasm` 这个子路径，而不是包根的 `onnxruntime-web`。
// 两者看起来都是「纯 wasm」，实测差别巨大：包根 "." 导出解析到
// `dist/ort.bundle.min.mjs`，这份构建产物里硬编码了一行
// `new URL("ort-wasm-simd-threaded.jsep.wasm", import.meta.url)`——不管运行时
// 会不会真的走到那个分支，Vite/Rollup 的静态资源探测都会按这行字面量把
// 26.8 MB 的 jsep wasm 一起打进产物（构建后 `dist/assets/` 能直接看到它）。
// `onnxruntime-web/wasm` 解析到 `dist/ort.wasm.bundle.min.mjs`，这份构建产物
// 里完全没有这行引用，因为它是纯 CPU-only 的子集，不含任何 WebGPU 相关代码
// （webgpu 相关代码才会引用 jsep/asyncify/jspi 这几个 wasm 变体）。227 KB 的
// 模型不值得为它走 WebGPU，本文件固定用 wasm 后端，`/wasm` 子路径正合适。
import * as ort from "onnxruntime-web/wasm";
import standardMjs from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import standardWasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { fetchModel } from "@repo/model-core";
import { assertPixels, type Pixels } from "@repo/image-core/pixels";
import type {
  PluginWorkerRequest,
  PluginWorkerResponse,
} from "@repo/plugin-sdk";
import {
  IOU_THRESHOLD,
  SCORE_THRESHOLD,
  YUNET_ASSET,
  YUNET_INPUT_SIZE,
} from "./config";
import { decodeFacesToSource, nms, toRgbTensor } from "./lib/yunet";
import {
  assertKnownFaceRequestType,
  faceErrorMessage,
} from "./lib/face-dispatch";
import type { DetectPayload, DetectResult } from "./face-protocol";

/**
 * @file 人脸识别的独立 worker——manifest 敢声明 `optional-model-download` 的
 * 实现基础。
 *
 * 这个文件本身在模块顶层不做任何网络请求、不创建 `InferenceSession`：
 * `session` 只在第一次收到 `detect` 消息时才通过 `ensureSession` 惰性建立，
 * 之后缓存在模块作用域，同一个 worker 实例内的后续 `detect` 请求直接复用。
 *
 * 更上一层的惰性由 `ImageMosaicPlugin.tsx` 保证：这个文件本身只在用户点击
 * 「自动识别人脸」时才会被 `new Worker(...)` 构造出来，构造之前它连字节码
 * 都不会被浏览器拉取，更谈不上执行到这里的顶层 import。
 */

let session: ort.InferenceSession | null = null;

function configureRuntime(): void {
  ort.env.wasm.proxy = false;
  // 直接指向 base 制品：这个 worker 永远走 wasm 后端，不存在需要按能力
  // 选择 asyncify/jspi 的场景（那是 background-remover 的 WebGPU 路径才有的
  // 分支），所以不需要 `resolveWasmPaths`。
  ort.env.wasm.wasmPaths = { mjs: standardMjs, wasm: standardWasm };
}

async function ensureSession(
  onProgress: (received: number, total: number | null) => void,
): Promise<ort.InferenceSession> {
  if (session) return session;
  configureRuntime();
  const modelBytes = await fetchModel(YUNET_ASSET, onProgress);
  session = await ort.InferenceSession.create(new Uint8Array(modelBytes), {
    executionProviders: ["wasm"],
    graphOptimizationLevel: "all",
  });
  return session;
}

/** 把 ORT 的 run() 结果整理成 `decodeFacesToSource` 期望的 `Record<string, Float32Array>`。 */
function toOutputRecord(
  results: ort.InferenceSession.OnnxValueMapType,
): Record<string, Float32Array> {
  const outputs: Record<string, Float32Array> = {};
  for (const [name, tensor] of Object.entries(results)) {
    if (!(tensor.data instanceof Float32Array)) {
      throw new Error(`Model output ${name} is not a float32 tensor.`);
    }
    outputs[name] = tensor.data;
  }
  return outputs;
}

async function detect(
  payload: DetectPayload,
  onProgress: (received: number, total: number | null) => void,
): Promise<DetectResult> {
  const activeSession = await ensureSession(onProgress);

  const pixels: Pixels = {
    data: new Uint8ClampedArray(payload.rgba),
    width: payload.width,
    height: payload.height,
  };
  assertPixels(pixels);

  const letterbox = toRgbTensor(pixels, YUNET_INPUT_SIZE);
  const input = new ort.Tensor("float32", letterbox.data, [
    1,
    3,
    YUNET_INPUT_SIZE,
    YUNET_INPUT_SIZE,
  ]);

  const results = await activeSession.run({
    [activeSession.inputNames[0]]: input,
  });
  try {
    const outputs = toOutputRecord(results);
    const faces = nms(
      decodeFacesToSource(outputs, letterbox, SCORE_THRESHOLD),
      IOU_THRESHOLD,
    );
    return { faces };
  } finally {
    // Release ORT tensor memory after every detection (batch-safe).
    for (const tensor of [input, ...Object.values(results)]) {
      try {
        (tensor as { dispose?: () => void }).dispose?.();
      } catch {
        // Already disposed.
      }
    }
  }
}

function respondProgress(
  requestId: string,
  received: number,
  total: number | null,
): void {
  const percent = total ? received / total : 0;
  const response: PluginWorkerResponse<never> = {
    requestId,
    status: "progress",
    progress: percent,
    // 只传与语言无关的数量，「已下载」字样由主线程按界面语言补上。
    message: `${Math.round(received / 1024)} KB`,
  };
  self.postMessage(response);
}

self.onmessage = async (event: MessageEvent<PluginWorkerRequest<unknown>>) => {
  const { requestId, type, payload } = event.data;

  try {
    // 绝不能静默落空：见 face-dispatch.ts 顶部注释。
    assertKnownFaceRequestType(type);

    const result = await detect(payload as DetectPayload, (received, total) =>
      respondProgress(requestId, received, total),
    );
    const response: PluginWorkerResponse<DetectResult> = {
      requestId,
      status: "done",
      result,
    };
    self.postMessage(response);
  } catch (error) {
    // faceErrorMessage 会把未知的原始引擎报错折叠成通用中文兜底——原始细节
    // （wasm 堆栈、后端选择失败原因等）在这里落一份到 worker 自己的
    // DevTools 控制台，开发者排查时还找得到，用户看到的是映射后的文案。
    console.error("[face.worker] 人脸识别失败：", error);
    const response: PluginWorkerResponse<never> = {
      requestId,
      status: "error",
      message: faceErrorMessage(error),
    };
    self.postMessage(response);
  }
};
