import { describe, expect, it } from "vitest";
import { composite, normalizeMask } from "./postprocess";

describe("normalizeMask", () => {
  it("returns zeros for constant output", () => {
    expect(Array.from(normalizeMask(new Float32Array(4), 2))).toEqual([
      0, 0, 0, 0,
    ]);
  });
  it("maps values to 0-255", () => {
    expect(
      Array.from(normalizeMask(new Float32Array([-1, 0, 1, 3]), 2)),
    ).toEqual([0, 64, 128, 255]);
  });
});

describe("composite", () => {
  const source = new Uint8ClampedArray([100, 50, 0, 255, 10, 20, 30, 255]);
  it("applies a transparent alpha mask without changing RGB", () => {
    expect(
      Array.from(
        composite(source, new Uint8ClampedArray([0, 255]), 2, 1, {
          kind: "transparent",
        }),
      ),
    ).toEqual([100, 50, 0, 0, 10, 20, 30, 255]);
  });
  it("fills a color behind removed and half-transparent pixels", () => {
    expect(
      Array.from(
        composite(source, new Uint8ClampedArray([0, 128]), 2, 1, {
          kind: "color",
          hex: "#ffffff",
        }),
      ),
    ).toEqual([255, 255, 255, 255, 132, 137, 142, 255]);
  });
});
