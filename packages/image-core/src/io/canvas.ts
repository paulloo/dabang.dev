/**
 * @file Canvas decode/encode round-trip, shared by every image plugin.
 *
 * Everything here works in a Web Worker: `OffscreenCanvas` and
 * `createImageBitmap` are both available off the main thread, which is what lets
 * plugins honour the studio's "never block the main thread" rule (spec 004
 * PERF-001). Nothing in this module touches `document`.
 */

import {
  IMAGE_FORMATS,
  clampToPixelBudget,
  resolveQuality,
  type FittedSize,
  type ImageFormat,
} from "./formats";
import { IMAGE_CORE_ERRORS } from "./errors";

const NO_CANVAS = IMAGE_CORE_ERRORS.noCanvas;

export type DecodedImage = {
  data: ImageData;
  /** True when the source exceeded the pixel budget and was scaled down. */
  clamped: boolean;
  /** Dimensions before any clamping, so the UI can explain what happened. */
  sourceWidth: number;
  sourceHeight: number;
};

export type DecodeOptions = {
  /** Scale the longest side down to at most this many pixels. */
  maxSide?: number;
};

function context2d(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  // Deliberately no `willReadFrequently`: these canvases are written once and
  // read once. The hint forces a software-backed surface, which would make the
  // one large drawImage far slower to save on repeat reads that never happen.
  const context = canvas.getContext("2d");
  if (!context) throw new Error(NO_CANVAS);
  return context;
}

function fitFor(
  width: number,
  height: number,
  maxSide: number | undefined,
): FittedSize {
  const budgeted = clampToPixelBudget(width, height);
  if (maxSide === undefined) return budgeted;

  const longest = Math.max(budgeted.width, budgeted.height);
  if (longest <= maxSide) return budgeted;

  const ratio = maxSide / longest;
  return {
    width: Math.max(1, Math.floor(budgeted.width * ratio)),
    height: Math.max(1, Math.floor(budgeted.height * ratio)),
    // A deliberate downscale to `maxSide` is not a budget violation, so only the
    // pixel-budget clamp is reported to the user.
    clamped: budgeted.clamped,
  };
}

/**
 * Decodes any blob the browser can read into RGBA pixels, scaling down if it
 * would blow the pixel budget or exceed `maxSide`.
 */
export async function decodeToImageData(
  blob: Blob,
  options: DecodeOptions = {},
): Promise<DecodedImage> {
  const source = await createImageBitmap(blob);
  const sourceWidth = source.width;
  const sourceHeight = source.height;

  const fitted = fitFor(sourceWidth, sourceHeight, options.maxSide);
  const needsResize =
    fitted.width !== sourceWidth || fitted.height !== sourceHeight;

  // Starts as `source` so a throw from the resize below still leaves something
  // for the finally to close.
  let bitmap = source;
  try {
    if (needsResize) {
      // Downscale through createImageBitmap rather than drawImage. The browser
      // does it natively and off-thread, where scaling a 24-megapixel bitmap
      // down inside a 2D context is markedly slower — that path dominated the
      // time to first preview on large photos.
      bitmap = await createImageBitmap(source, {
        resizeWidth: fitted.width,
        resizeHeight: fitted.height,
        resizeQuality: "high",
      });
      source.close();
    }

    const canvas = new OffscreenCanvas(fitted.width, fitted.height);
    const context = context2d(canvas);
    context.drawImage(bitmap, 0, 0);

    return {
      data: context.getImageData(0, 0, fitted.width, fitted.height),
      clamped: fitted.clamped,
      sourceWidth,
      sourceHeight,
    };
  } finally {
    // Bitmaps are off-heap; waiting for GC here is how batch runs OOM.
    bitmap.close();
  }
}

export type EncodeOptions = {
  quality?: number;
  /**
   * Flattened behind the pixels before encoding. Required for JPEG, which has no
   * alpha channel and would otherwise turn transparent regions black.
   */
  background?: string;
};

/**
 * Encodes RGBA pixels to a Blob in the requested format.
 *
 * Throws rather than returning a mislabelled blob when the browser cannot encode
 * the format: `convertToBlob` silently falls back to PNG, which would leave the
 * user with a `.webp` file containing PNG bytes.
 */
export async function encodeImageData(
  data: ImageData,
  format: ImageFormat,
  options: EncodeOptions = {},
): Promise<Blob> {
  const spec = IMAGE_FORMATS[format];
  const canvas = new OffscreenCanvas(data.width, data.height);
  const context = context2d(canvas);

  if (options.background) {
    // putImageData ignores compositing, so the backdrop has to be painted and
    // then drawn over — hence the intermediate canvas below.
    context.fillStyle = options.background;
    context.fillRect(0, 0, data.width, data.height);

    const layer = new OffscreenCanvas(data.width, data.height);
    context2d(layer).putImageData(data, 0, 0);
    context.drawImage(layer, 0, 0);
  } else {
    context.putImageData(data, 0, 0);
  }

  const blob = await canvas.convertToBlob({
    type: spec.mime,
    quality:
      options.quality === undefined
        ? undefined
        : resolveQuality(format, options.quality),
  });

  if (blob.type && blob.type !== spec.mime) {
    throw new Error(IMAGE_CORE_ERRORS.unsupportedOutput);
  }
  return blob;
}

/** Convenience wrapper for callers that want bytes to transfer out of a worker. */
export async function encodeImageDataToBytes(
  data: ImageData,
  format: ImageFormat,
  options: EncodeOptions = {},
): Promise<Uint8Array> {
  const blob = await encodeImageData(data, format, options);
  return new Uint8Array(await blob.arrayBuffer());
}
