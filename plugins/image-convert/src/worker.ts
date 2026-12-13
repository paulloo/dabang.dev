import encodeWebpDefault from "@jsquash/webp/encode";
// Must be the worker-safe subpath, never the package root: the root barrel
// pulls in React components, and Vite's dev-mode React Refresh preamble
// dereferences `window`, which does not exist here.
import {
  IMAGE_CORE_ERRORS,
  decodeToImageData,
  encodeImageDataToBytes,
} from "@repo/image-core/io";
import type {
  PluginWorkerRequest,
  PluginWorkerResponse,
} from "@repo/plugin-sdk";
import { validateConvertSettings, type IcoSize } from "./lib/convert-formats";
import { computeIcoLayout, encodeBmp, wrapPngAsIco } from "./lib/encoders";
import {
  WORKER_FAILED,
  settingsErrorCode,
  type ConvertRequestPayload,
  type ConvertResult,
} from "./protocol";

export type ConvertWorkerDeps = {
  decode: typeof decodeToImageData;
  encodeCanvas: typeof encodeImageDataToBytes;
  encodeWebp: (
    image: ImageData,
    options: { quality: number },
  ) => Promise<ArrayBuffer>;
  renderIcoFrame: (
    blob: Blob,
    icoSize: IcoSize,
  ) => Promise<{ data: ImageData; clamped: boolean }>;
};

async function renderIcoFrameDefault(
  blob: Blob,
  icoSize: IcoSize,
): Promise<{ data: ImageData; clamped: boolean }> {
  if (icoSize === 0) {
    const decoded = await decodeToImageData(blob, { maxSide: 256 });
    return { data: decoded.data, clamped: decoded.clamped };
  }

  const bitmap = await createImageBitmap(blob);
  try {
    const layout = computeIcoLayout(bitmap.width, bitmap.height, icoSize);
    const canvas = new OffscreenCanvas(layout.canvasWidth, layout.canvasHeight);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error(IMAGE_CORE_ERRORS.noCanvas);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      bitmap,
      layout.offsetX,
      layout.offsetY,
      layout.drawWidth,
      layout.drawHeight,
    );
    return {
      data: ctx.getImageData(0, 0, layout.canvasWidth, layout.canvasHeight),
      clamped: false,
    };
  } finally {
    bitmap.close();
  }
}

const DEFAULT_DEPS: ConvertWorkerDeps = {
  decode: decodeToImageData,
  encodeCanvas: encodeImageDataToBytes,
  encodeWebp: (image, options) => encodeWebpDefault(image, options),
  renderIcoFrame: renderIcoFrameDefault,
};

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : WORKER_FAILED;
}

/** Exported for unit tests; the worker message handler below is the production caller. */
export async function convertImage(
  payload: ConvertRequestPayload,
  deps: ConvertWorkerDeps = DEFAULT_DEPS,
): Promise<ConvertResult> {
  const { file, settings } = payload;
  const issue = validateConvertSettings(settings);
  if (issue) throw new Error(settingsErrorCode(issue));

  if (settings.format === "ico") {
    const { data, clamped } = await deps.renderIcoFrame(file, settings.icoSize);
    const pngBytes = await deps.encodeCanvas(data, "png");
    const bytes = wrapPngAsIco(pngBytes, data.width, data.height);
    return {
      bytes,
      width: data.width,
      height: data.height,
      format: "ico",
      clamped,
    };
  }

  const decoded = await deps.decode(file);
  const { data, clamped } = decoded;

  if (settings.format === "bmp") {
    const bytes = encodeBmp(data, settings.background);
    return {
      bytes,
      width: data.width,
      height: data.height,
      format: "bmp",
      clamped,
    };
  }

  if (settings.format === "webp") {
    const encoded = await deps.encodeWebp(data, { quality: settings.quality });
    return {
      bytes: new Uint8Array(encoded),
      width: data.width,
      height: data.height,
      format: "webp",
      clamped,
    };
  }

  if (settings.format === "jpeg") {
    const bytes = await deps.encodeCanvas(data, "jpeg", {
      quality: settings.quality / 100,
      background: settings.background,
    });
    return {
      bytes,
      width: data.width,
      height: data.height,
      format: "jpeg",
      clamped,
    };
  }

  // PNG: lossless, preserves alpha
  const bytes = await deps.encodeCanvas(data, "png");
  return {
    bytes,
    width: data.width,
    height: data.height,
    format: "png",
    clamped,
  };
}

// Guard so importing `convertImage` in unit tests under happy-dom/node doesn't
// clobber `window.onmessage`.
if (
  typeof self !== "undefined" &&
  typeof (self as { document?: unknown }).document === "undefined"
) {
  self.onmessage = async (
    event: MessageEvent<PluginWorkerRequest<ConvertRequestPayload>>,
  ) => {
    const { requestId, type, payload } = event.data;
    if (type !== "convert") {
      const response: PluginWorkerResponse<ConvertResult> = {
        requestId,
        status: "error",
        message: `Unsupported request type: ${type}`,
      };
      self.postMessage(response);
      return;
    }

    try {
      const result = await convertImage(payload);
      const response: PluginWorkerResponse<ConvertResult> = {
        requestId,
        status: "done",
        result,
      };
      self.postMessage(response, { transfer: [result.bytes.buffer] });
    } catch (error) {
      const response: PluginWorkerResponse<ConvertResult> = {
        requestId,
        status: "error",
        message: errorMessage(error),
      };
      self.postMessage(response);
    }
  };
}
