import { BG_ERRORS } from "../errors";

export type PreprocessConfig = {
  size: number;
  mean: readonly [number, number, number];
  std: readonly [number, number, number];
};

export function toTensor(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  config: PreprocessConfig,
): Float32Array {
  if (width < 1 || height < 1 || rgba.length !== width * height * 4) {
    throw new Error(BG_ERRORS.invalidPixels);
  }
  const { size, mean, std } = config;
  if (!Number.isInteger(size) || size < 1 || std.some((value) => value === 0)) {
    throw new Error(BG_ERRORS.invalidPreprocess);
  }
  const plane = size * size;
  const output = new Float32Array(plane * 3);
  for (let y = 0; y < size; y += 1) {
    const sourceY = Math.min(height - 1, Math.floor((y * height) / size));
    for (let x = 0; x < size; x += 1) {
      const sourceX = Math.min(width - 1, Math.floor((x * width) / size));
      const source = (sourceY * width + sourceX) * 4;
      const target = y * size + x;
      for (let channel = 0; channel < 3; channel += 1) {
        output[channel * plane + target] =
          (rgba[source + channel] / 255 - mean[channel]) / std[channel];
      }
    }
  }
  return output;
}
