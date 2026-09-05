import { describe, expect, it } from "vitest";
import { unsharpMask } from "./sharpen";
import type { Pixels } from "@repo/image-core/pixels";

function solid(
  width: number,
  height: number,
  rgba: [number, number, number, number],
): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = rgba[0];
    data[i + 1] = rgba[1];
    data[i + 2] = rgba[2];
    data[i + 3] = rgba[3];
  }
  return { data, width, height };
}

function setPixel(image: Pixels, x: number, y: number, rgba: number[]): void {
  const p = (y * image.width + x) * 4;
  image.data[p] = rgba[0];
  image.data[p + 1] = rgba[1];
  image.data[p + 2] = rgba[2];
  image.data[p + 3] = rgba[3];
}

function pixelAt(image: Pixels, x: number, y: number): number[] {
  const p = (y * image.width + x) * 4;
  return [
    image.data[p],
    image.data[p + 1],
    image.data[p + 2],
    image.data[p + 3],
  ];
}

/** A vertical step edge: dark left half, bright right half. */
function stepEdge(size: number): Pixels {
  const image = solid(size, size, [60, 60, 60, 255]);
  for (let y = 0; y < size; y += 1) {
    for (let x = size / 2; x < size; x += 1) {
      setPixel(image, x, y, [190, 190, 190, 255]);
    }
  }
  return image;
}

const DEFAULTS = { radius: 2, amount: 1, threshold: 0 };

describe("unsharpMask", () => {
  it("is the identity when amount is 0", () => {
    const source = stepEdge(16);
    const result = unsharpMask(source, { ...DEFAULTS, amount: 0 });
    expect(Array.from(result.data)).toEqual(Array.from(source.data));
  });

  it("is the identity when radius is 0", () => {
    const source = stepEdge(16);
    const result = unsharpMask(source, { ...DEFAULTS, radius: 0 });
    expect(Array.from(result.data)).toEqual(Array.from(source.data));
  });

  it("does not modify the input", () => {
    const source = stepEdge(16);
    const before = Uint8ClampedArray.from(source.data);
    unsharpMask(source, DEFAULTS);
    expect(Array.from(source.data)).toEqual(Array.from(before));
  });

  it("increases local contrast across an edge", () => {
    const size = 16;
    const source = stepEdge(size);
    const result = unsharpMask(source, DEFAULTS);

    const darkSide = pixelAt(result, size / 2 - 1, 8)[0];
    const brightSide = pixelAt(result, size / 2, 8)[0];

    // The dark side of the edge gets darker, the bright side brighter — that
    // overshoot pair is precisely what "sharper" means.
    expect(darkSide).toBeLessThan(60);
    expect(brightSide).toBeGreaterThan(190);
  });

  it("leaves flat regions untouched", () => {
    const source = solid(16, 16, [128, 128, 128, 255]);
    const result = unsharpMask(source, DEFAULTS);
    expect(Array.from(result.data)).toEqual(Array.from(source.data));
  });

  it("suppresses differences below the threshold", () => {
    // A 6-level step is real detail but low amplitude, like sensor noise.
    const source = solid(16, 16, [128, 128, 128, 255]);
    for (let y = 0; y < 16; y += 1) {
      for (let x = 8; x < 16; x += 1) setPixel(source, x, y, [134, 134, 134, 255]);
    }

    const amplified = unsharpMask(source, { ...DEFAULTS, threshold: 0 });
    const suppressed = unsharpMask(source, { ...DEFAULTS, threshold: 40 });

    expect(Array.from(amplified.data)).not.toEqual(Array.from(source.data));
    expect(Array.from(suppressed.data)).toEqual(Array.from(source.data));
  });

  it("still sharpens edges above the threshold", () => {
    const source = stepEdge(16);
    const result = unsharpMask(source, { ...DEFAULTS, threshold: 10 });
    expect(Array.from(result.data)).not.toEqual(Array.from(source.data));
  });

  it("clamps overshoot into 0-255 instead of wrapping", () => {
    const source = stepEdge(16);
    const result = unsharpMask(source, { ...DEFAULTS, amount: 20 });

    for (const value of result.data) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(255);
    }
    // With that much gain the edge must have railed to both extremes.
    expect(pixelAt(result, 7, 8)[0]).toBe(0);
    expect(pixelAt(result, 8, 8)[0]).toBe(255);
  });

  it("copies alpha through byte for byte", () => {
    const source = stepEdge(16);
    for (let y = 0; y < 16; y += 1) {
      for (let x = 0; x < 16; x += 1) {
        const p = (y * 16 + x) * 4;
        source.data[p + 3] = (x * 16 + y) % 256;
      }
    }

    const result = unsharpMask(source, DEFAULTS);

    for (let i = 3; i < source.data.length; i += 4) {
      expect(result.data[i]).toBe(source.data[i]);
    }
  });

  it("sharpens harder as amount grows", () => {
    const source = stepEdge(16);
    const gentle = unsharpMask(source, { ...DEFAULTS, amount: 0.5 });
    const strong = unsharpMask(source, { ...DEFAULTS, amount: 2 });

    expect(pixelAt(strong, 8, 8)[0]).toBeGreaterThan(pixelAt(gentle, 8, 8)[0]);
    expect(pixelAt(strong, 7, 8)[0]).toBeLessThan(pixelAt(gentle, 7, 8)[0]);
  });
});
