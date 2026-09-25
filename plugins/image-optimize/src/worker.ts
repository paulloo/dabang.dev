import encodeWebp from "@jsquash/webp/encode";
import initWasm, {
  decode_and_resize,
} from "./wasm/pkg/dabang_local_image_wasm.js";
import type {
  PluginWorkerRequest,
  PluginWorkerResponse,
} from "@repo/plugin-sdk";
import { toWebpOptions, validateEncodeSettings } from "./lib/encode-settings";
import {
  WORKER_FAILED,
  settingsErrorCode,
  type ResizeRequestPayload,
  type ResizeResult,
} from "./protocol";

let wasmReady: Promise<unknown> | null = null;

function loadWasm(): Promise<unknown> {
  wasmReady ??= initWasm();
  return wasmReady;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  // The Wasm core rejects with a plain string carrying a user-facing message;
  // the main thread translates it (lib/worker-errors.ts).
  return typeof error === "string" ? error : WORKER_FAILED;
}

/** Exported for tests; the message handler below is the only production caller. */
export async function resize(
  payload: ResizeRequestPayload,
): Promise<ResizeResult> {
  const invalid = validateEncodeSettings(payload.encode);
  if (invalid) throw new Error(settingsErrorCode(invalid));

  await loadWasm();
  const decoded = decode_and_resize(
    new Uint8Array(payload.fileBytes),
    payload.targetWidth,
  );
  // take_rgba() consumes the Wasm handle, so the dimensions have to be read
  // off it first — afterwards `decoded` points at freed memory.
  const width = decoded.width;
  const height = decoded.height;
  // wasm-bindgen hands back a freshly allocated, never-shared buffer, so the
  // narrowing from ArrayBufferLike that ImageData requires is sound.
  const rgba = decoded.take_rgba() as Uint8Array<ArrayBuffer>;

  const frame = new ImageData(
    new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength),
    width,
    height,
  );
  const encoded = await encodeWebp(frame, toWebpOptions(payload.encode));

  return { bytes: new Uint8Array(encoded), width, height };
}

self.onmessage = async (
  event: MessageEvent<PluginWorkerRequest<ResizeRequestPayload>>,
) => {
  const { requestId, type, payload } = event.data;
  if (type !== "resize") return;

  try {
    const result = await resize(payload);
    const response: PluginWorkerResponse<ResizeResult> = {
      requestId,
      status: "done",
      result,
    };
    self.postMessage(response, { transfer: [result.bytes.buffer] });
  } catch (error) {
    const response: PluginWorkerResponse<ResizeResult> = {
      requestId,
      status: "error",
      message: errorMessage(error),
    };
    self.postMessage(response);
  }
};
