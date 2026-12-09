import { describe, expect, it } from "vitest";
import { toTensor } from "./preprocess";

const config = { size: 2, mean: [0, 0, 0], std: [1, 1, 1] } as const;

describe("toTensor", () => {
  it("creates NCHW data in RGB plane order", () => {
    const rgba = new Uint8ClampedArray([
      255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255,
    ]);
    expect(Array.from(toTensor(rgba, 2, 2, config))).toEqual([
      1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1,
    ]);
  });
  it("resizes to the configured output length", () => {
    expect(
      toTensor(new Uint8ClampedArray([255, 0, 0, 255]), 1, 1, config),
    ).toHaveLength(12);
  });
  it("applies normalization", () => {
    const result = toTensor(new Uint8ClampedArray([255, 128, 0, 255]), 1, 1, {
      size: 1,
      mean: [0.5, 0.5, 0.5],
      std: [0.5, 0.5, 0.5],
    });
    expect(result[0]).toBe(1);
    expect(result[1]).toBeCloseTo((128 / 255) * 2 - 1);
    expect(result[2]).toBe(-1);
  });
});
