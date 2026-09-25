/**
 * Worker-safe entry point: pixel decode/encode and format policy, with no React
 * and no `document` anywhere in the module graph.
 *
 * Plugin workers MUST import from here rather than from the package root. The
 * root barrel re-exports `.tsx` components, and in dev Vite injects the React
 * Refresh preamble into those modules — which touches `window` and throws the
 * moment a Worker evaluates them, killing the worker before it can reply.
 */

export type { FittedSize, FormatSpec, ImageFormat } from "./src/io/formats";
export {
  DEFAULT_QUALITY,
  IMAGE_FORMATS,
  MAX_IMAGE_PIXELS,
  MAX_IMAGE_SIDE,
  clampToPixelBudget,
  resolveBackground,
  resolveQuality,
} from "./src/io/formats";
export type {
  DecodeOptions,
  DecodedImage,
  EncodeOptions,
} from "./src/io/canvas";
export {
  decodeToImageData,
  encodeImageData,
  encodeImageDataToBytes,
} from "./src/io/canvas";
export type { ImageCoreErrorCode } from "./src/io/errors";
export { IMAGE_CORE_ERRORS } from "./src/io/errors";
