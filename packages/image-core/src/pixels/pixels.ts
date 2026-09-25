import { IMAGE_CORE_ERRORS } from "../io/errors";

/**
 * Structural stand-in for `ImageData`.
 *
 * The browser's `ImageData` satisfies this shape, so callers pass one straight
 * in; meanwhile the pixel functions stay testable under vitest without needing a
 * DOM implementation of the class.
 */
export type Pixels = {
  /**
   * Pinned to `ArrayBuffer` rather than `ArrayBufferLike` so these buffers stay
   * assignable to `ImageData`, which rejects a possible `SharedArrayBuffer`.
   */
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
};

export function clonePixels(source: Pixels): Pixels {
  return {
    data: new Uint8ClampedArray(source.data),
    width: source.width,
    height: source.height,
  };
}

export function assertPixels(source: Pixels): void {
  const expected = source.width * source.height * 4;
  if (source.width <= 0 || source.height <= 0) {
    throw new Error(IMAGE_CORE_ERRORS.invalidSize);
  }
  if (source.data.length !== expected) {
    throw new Error(IMAGE_CORE_ERRORS.pixelMismatch);
  }
}
