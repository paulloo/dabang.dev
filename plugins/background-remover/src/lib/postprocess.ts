import { BG_ERRORS } from "../errors";

export type Background =
  | { kind: "transparent" }
  | { kind: "color"; hex: string };

export function normalizeMask(
  output: Float32Array,
  size: number,
): Uint8ClampedArray {
  if (output.length !== size * size) throw new Error(BG_ERRORS.invalidMask);
  let min = Infinity;
  let max = -Infinity;
  for (const value of output) {
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  const mask = new Uint8ClampedArray(output.length);
  if (max === min) return mask;
  for (let index = 0; index < output.length; index += 1) {
    mask[index] = Math.round(((output[index] - min) / (max - min)) * 255);
  }
  return mask;
}

function color(hex: string): [number, number, number] {
  const match = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex);
  if (!match) throw new Error(BG_ERRORS.invalidColor);
  return [
    Number.parseInt(match[1], 16),
    Number.parseInt(match[2], 16),
    Number.parseInt(match[3], 16),
  ];
}

export function composite(
  sourceRgba: Uint8ClampedArray,
  maskAtSourceSize: Uint8ClampedArray,
  width: number,
  height: number,
  background: Background,
): Uint8ClampedArray {
  if (
    sourceRgba.length !== width * height * 4 ||
    maskAtSourceSize.length !== width * height
  ) {
    throw new Error(BG_ERRORS.invalidComposite);
  }
  const result = new Uint8ClampedArray(sourceRgba.length);
  const backgroundRgb =
    background.kind === "color" ? color(background.hex) : null;
  for (let pixel = 0; pixel < maskAtSourceSize.length; pixel += 1) {
    const index = pixel * 4;
    const alpha =
      (sourceRgba[index + 3] / 255) * (maskAtSourceSize[pixel] / 255);
    if (backgroundRgb) {
      for (let channel = 0; channel < 3; channel += 1) {
        result[index + channel] = Math.round(
          sourceRgba[index + channel] * alpha +
            backgroundRgb[channel] * (1 - alpha),
        );
      }
      result[index + 3] = 255;
    } else {
      result[index] = sourceRgba[index];
      result[index + 1] = sourceRgba[index + 1];
      result[index + 2] = sourceRgba[index + 2];
      result[index + 3] = Math.round(alpha * 255);
    }
  }
  return result;
}
