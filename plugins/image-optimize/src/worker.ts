import initWasm, { resize_to_webp } from "./wasm/pkg/dabang_local_image_wasm.js";
import type { PluginWorkerRequest, PluginWorkerResponse } from "@repo/plugin-sdk";
import type { ResizeRequestPayload, ResizeResult } from "./protocol";

let wasmReady: Promise<unknown> | null = null;

function loadWasm(): Promise<unknown> {
  wasmReady ??= initWasm();
  return wasmReady;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "图片处理失败，请换一张图片重试。";
}

self.onmessage = async (
  event: MessageEvent<PluginWorkerRequest<ResizeRequestPayload>>,
) => {
  const { requestId, type, payload } = event.data;
  if (type !== "resize") return;

  try {
    await loadWasm();
    const input = new Uint8Array(payload.fileBytes);
    const output = resize_to_webp(input, payload.targetWidth, payload.quality);
    const bytes = new Uint8Array(output.byteLength);
    bytes.set(output);
    const response: PluginWorkerResponse<ResizeResult> = {
      requestId,
      status: "done",
      result: { bytes },
    };
    self.postMessage(response, { transfer: [bytes.buffer] });
  } catch (error) {
    const response: PluginWorkerResponse<ResizeResult> = {
      requestId,
      status: "error",
      message: errorMessage(error),
    };
    self.postMessage(response);
  }
};
