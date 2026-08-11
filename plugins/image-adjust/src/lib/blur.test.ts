import { describe, expect, it } from "vitest";
import { boxSizesForGauss, gaussianBlur } from "./blur";
import type { Pixels } from "./pixels";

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

function pixelAt(image: Pixels, x: number, y: number): number[] {
  const p = (y * image.width + x) * 4;
  return [
    image.data[p],
    image.data[p + 1],
    image.data[p + 2],
    image.data[p + 3],
  ];
}

function setPixel(image: Pixels, x: number, y: number, rgba: number[]): void {
  const p = (y * image.width + x) * 4;
  image.data[p] = rgba[0];
  image.data[p + 1] = rgba[1];
  image.data[p + 2] = rgba[2];
  image.data[p + 3] = rgba[3];
}

function totalLuma(image: Pixels): number {
  let total = 0;
  for (let i = 0; i < image.data.length; i += 4) {
    total += image.data[i] + image.data[i + 1] + image.data[i + 2];
  }
  return total;
}

describe("boxSizesForGauss", () => {
  it("returns one width per pass", () => {
    expect(boxSizesForGauss(5, 3)).toHaveLength(3);
    expect(boxSizesForGauss(5, 5)).toHaveLength(5);
  });

  it("returns only odd widths, so each box is symmetric", () => {
    for (const sigma of [0.5, 1, 2, 7.3, 40, 100]) {
      for (const size of boxSizesForGauss(sigma)) {
        expect(size % 2).toBe(1);
      }
    }
  });

  it("grows the boxes as sigma grows", () => {
    const small = boxSizesForGauss(2).reduce((a, b) => a + b, 0);
    const large = boxSizesForGauss(20).reduce((a, b) => a + b, 0);
    expect(large).toBeGreaterThan(small);
  });

  it("degrades to no-op widths for a zero sigma", () => {
    expect(boxSizesForGauss(0)).toEqual([1, 1, 1]);
  });
});

describe("gaussianBlur", () => {
  it("is the identity at sigma 0 and does not touch the input", () => {
    const source = solid(4, 4, [10, 20, 30, 255]);
    setPixel(source, 1, 1, [200, 100, 50, 255]);
    const before = Uint8ClampedArray.from(source.data);

    const result = gaussianBlur(source, 0);

    expect(Array.from(result.data)).toEqual(Array.from(before));
    expect(Array.from(source.data)).toEqual(Array.from(before));
    // A copy, not the same buffer — callers must be able to mutate the result.
    expect(result.data).not.toBe(source.data);
  });

  it("leaves the input untouched at a non-zero sigma", () => {
    const source = solid(8, 8, [10, 20, 30, 255]);
    setPixel(source, 4, 4, [255, 255, 255, 255]);
    const before = Uint8ClampedArray.from(source.data);

    gaussianBlur(source, 3);

    expect(Array.from(source.data)).toEqual(Array.from(before));
  });

  it("keeps a uniform image uniform, including at the edges", () => {
    // This is the edge-handling test. Sampling transparent black outside the
    // canvas — what ctx.filter does — would darken the border pixels here.
    const source = solid(16, 16, [120, 130, 140, 255]);
    const result = gaussianBlur(source, 6);

    for (const [x, y] of [
      [0, 0],
      [15, 0],
      [0, 15],
      [15, 15],
      [8, 0],
      [0, 8],
      [8, 8],
    ]) {
      expect(pixelAt(result, x, y)).toEqual([120, 130, 140, 255]);
    }
  });

  it("does not bleed the colour of transparent pixels into visible ones", () => {
    // Left half opaque white, right half fully transparent with black RGB —
    // exactly how a decoder hands back a cut-out PNG. Without premultiplication
    // the blur averages that black in and the seam turns grey.
    const source = solid(16, 16, [255, 255, 255, 255]);
    for (let y = 0; y < 16; y += 1) {
      for (let x = 8; x < 16; x += 1) setPixel(source, x, y, [0, 0, 0, 0]);
    }

    const result = gaussianBlur(source, 3);

    // Wherever any opacity survives, the colour must still read as white.
    for (let y = 0; y < 16; y += 1) {
      for (let x = 0; x < 16; x += 1) {
        const [r, g, b, a] = pixelAt(result, x, y);
        if (a > 0) {
          expect(r).toBeGreaterThan(250);
          expect(g).toBeGreaterThan(250);
          expect(b).toBeGreaterThan(250);
        }
      }
    }
  });

  it("softens the alpha edge rather than leaving it hard", () => {
    const source = solid(16, 16, [255, 255, 255, 255]);
    for (let y = 0; y < 16; y += 1) {
      for (let x = 8; x < 16; x += 1) setPixel(source, x, y, [0, 0, 0, 0]);
    }

    const result = gaussianBlur(source, 3);
    const alphaAtSeam = pixelAt(result, 8, 8)[3];
    expect(alphaAtSeam).toBeGreaterThan(0);
    expect(alphaAtSeam).toBeLessThan(255);
  });

  it("roughly conserves total brightness on an opaque image", () => {
    const source = solid(32, 32, [0, 0, 0, 255]);
    for (let y = 10; y < 22; y += 1) {
      for (let x = 10; x < 22; x += 1) setPixel(source, x, y, [255, 255, 255, 255]);
    }

    const blurred = gaussianBlur(source, 4);
    // Blur redistributes energy; edge clamping and rounding move it a little,
    // but nothing should vanish.
    expect(totalLuma(blurred)).toBeGreaterThan(totalLuma(source) * 0.9);
    expect(totalLuma(blurred)).toBeLessThan(totalLuma(source) * 1.1);
  });

  it("spreads an isolated bright pixel over its neighbourhood", () => {
    const source = solid(21, 21, [0, 0, 0, 255]);
    setPixel(source, 10, 10, [255, 255, 255, 255]);

    const result = gaussianBlur(source, 3);

    expect(pixelAt(result, 10, 10)[0]).toBeLessThan(255);
    expect(pixelAt(result, 11, 10)[0]).toBeGreaterThan(0);
    expect(pixelAt(result, 10, 11)[0]).toBeGreaterThan(0);
    // Falls off with distance.
    expect(pixelAt(result, 11, 10)[0]).toBeGreaterThanOrEqual(
      pixelAt(result, 13, 10)[0],
    );
  });

  it("blurs symmetrically in x and y", () => {
    const source = solid(21, 21, [0, 0, 0, 255]);
    setPixel(source, 10, 10, [255, 255, 255, 255]);

    const result = gaussianBlur(source, 3);

    expect(pixelAt(result, 12, 10)[0]).toBe(pixelAt(result, 10, 12)[0]);
    expect(pixelAt(result, 8, 10)[0]).toBe(pixelAt(result, 10, 8)[0]);
  });

  it("handles single-pixel and single-row images without crashing", () => {
    expect(() => gaussianBlur(solid(1, 1, [5, 5, 5, 255]), 4)).not.toThrow();
    expect(() => gaussianBlur(solid(10, 1, [5, 5, 5, 255]), 4)).not.toThrow();
    expect(() => gaussianBlur(solid(1, 10, [5, 5, 5, 255]), 4)).not.toThrow();
  });

  it("rejects pixel buffers that do not match the stated size", () => {
    expect(() =>
      gaussianBlur({ data: new Uint8ClampedArray(8), width: 4, height: 4 }, 1),
    ).toThrow();
  });
});
