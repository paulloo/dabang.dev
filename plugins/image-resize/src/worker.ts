import encodeWebpDefault from "@jsquash/webp/encode";
// Must be the worker-safe subpath, never the package root: the root barrel
// pulls in React components, and Vite's dev-mode React Refresh preamble
// dereferences `window`, which does not exist here.
import {
  IMAGE_CORE_ERRORS,
  IMAGE_FORMATS,
  encodeImageDataToBytes,
  type ImageFormat,
} from "@repo/image-core/io";
import type {
  PluginWorkerRequest,
  PluginWorkerResponse,
} from "@repo/plugin-sdk";
import {
  computeResizePlan,
  resolveOutputFormat,
  validateResizeSettings,
  type ResizePlan,
  type ResizeSettings,
} from "./lib/resize-plan";
import {
  WORKER_FAILED,
  settingsErrorCode,
  type ResizeRequestPayload,
  type ResizeResult,
} from "./protocol";

export type RenderedFrame = {
  data: ImageData;
  plan: ResizePlan;
};

export type ResizeWorkerDeps = {
  renderFrame: (
    blob: Blob,
    settings: ResizeSettings,
    outputFormat: ImageFormat,
  ) => Promise<RenderedFrame>;
  encodeCanvas: typeof encodeImageDataToBytes;
  encodeWebp: (
    image: ImageData,
    options: { quality: number },
  ) => Promise<ArrayBuffer>;
};

async function renderFrameDefault(
  blob: Blob,
  settings: ResizeSettings,
  outputFormat: ImageFormat,
): Promise<RenderedFrame> {
  const bitmap = await createImageBitmap(blob);
  try {
    const plan = computeResizePlan(bitmap.width, bitmap.height, settings);
    const canvas = new OffscreenCanvas(plan.canvasWidth, plan.canvasHeight);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error(IMAGE_CORE_ERRORS.noCanvas);

    const supportsAlpha = IMAGE_FORMATS[outputFormat].supportsAlpha;
    const needsBackdrop =
      !supportsAlpha || (plan.hasPadding && !settings.transparentPad);

    if (needsBackdrop) {
      ctx.fillStyle = settings.background;
      ctx.fillRect(0, 0, plan.canvasWidth, plan.canvasHeight);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      bitmap,
      plan.srcX,
      plan.srcY,
      plan.srcWidth,
      plan.srcHeight,
      plan.dstX,
      plan.dstY,
      plan.dstWidth,
      plan.dstHeight,
    );

    return {
      data: ctx.getImageData(0, 0, plan.canvasWidth, plan.canvasHeight),
      plan,
    };
  } finally {
    bitmap.close();
  }
}

const DEFAULT_DEPS: ResizeWorkerDeps = {
  renderFrame: renderFrameDefault,
  encodeCanvas: encodeImageDataToBytes,
  encodeWebp: (image, options) => encodeWebpDefault(image, options),
};

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : WORKER_FAILED;
}

/** Exported for unit tests; the worker message handler below is the production caller. */
export async function resizeImage(
  payload: ResizeRequestPayload,
  deps: ResizeWorkerDeps = DEFAULT_DEPS,
): Promise<ResizeResult> {
  const { file, filename, mime, settings } = payload;
  const issue = validateResizeSettings(settings);
  if (issue) throw new Error(settingsErrorCode(issue));

  const outputFormat = resolveOutputFormat(settings.format, mime, filename);
  const { data, plan } = await deps.renderFrame(file, settings, outputFormat);

  if (outputFormat === "webp") {
    const encoded = await deps.encodeWebp(data, { quality: settings.quality });
    return {
      bytes: new Uint8Array(encoded),
      width: plan.canvasWidth,
      height: plan.canvasHeight,
      format: "webp",
      clamped: plan.clamped,
    };
  }

  if (outputFormat === "jpeg") {
    const bytes = await deps.encodeCanvas(data, "jpeg", {
      quality: settings.quality / 100,
      background: settings.background,
    });
    return {
      bytes,
      width: plan.canvasWidth,
      height: plan.canvasHeight,
      format: "jpeg",
      clamped: plan.clamped,
    };
  }

  const bytes = await deps.encodeCanvas(data, "png");
  return {
    bytes,
    width: plan.canvasWidth,
    height: plan.canvasHeight,
    format: "png",
    clamped: plan.clamped,
  };
}

// Guard so importing `resizeImage` in unit tests under happy-dom/node doesn't
// clobber `window.onmessage`.
if (
  typeof self !== "undefined" &&
  typeof (self as { document?: unknown }).document === "undefined"
) {
  self.onmessage = async (
    event: MessageEvent<PluginWorkerRequest<ResizeRequestPayload>>,
  ) => {
    const { requestId, type, payload } = event.data;
    if (type !== "resize") {
      const response: PluginWorkerResponse<ResizeResult> = {
        requestId,
        status: "error",
        message: `Unsupported request type: ${type}`,
      };
      self.postMessage(response);
      return;
    }

    try {
      const result = await resizeImage(payload);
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
}
