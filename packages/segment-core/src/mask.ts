import { BG_ERRORS } from "./errors";

export function resizeMask(
  mask: Uint8ClampedArray,
  size: number,
  width: number,
  height: number,
): Uint8ClampedArray {
  const source = new OffscreenCanvas(size, size);
  const sourceContext = source.getContext("2d", { willReadFrequently: true });
  const target = new OffscreenCanvas(width, height);
  const targetContext = target.getContext("2d", { willReadFrequently: true });
  if (!sourceContext || !targetContext)
    throw new Error(BG_ERRORS.canvasUnsupported);
  const rgba = new Uint8ClampedArray(size * size * 4);
  for (let index = 0; index < mask.length; index += 1) {
    rgba[index * 4] = rgba[index * 4 + 1] = rgba[index * 4 + 2] = mask[index];
    rgba[index * 4 + 3] = 255;
  }
  sourceContext.putImageData(
    new ImageData(Uint8ClampedArray.from(rgba), size, size),
    0,
    0,
  );
  targetContext.imageSmoothingEnabled = true;
  targetContext.imageSmoothingQuality = "high";
  targetContext.drawImage(source, 0, 0, width, height);
  const resized = targetContext.getImageData(0, 0, width, height).data;
  return Uint8ClampedArray.from(
    { length: width * height },
    (_, index) => resized[index * 4],
  );
}
