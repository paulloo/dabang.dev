import { describe, expect, it } from "vitest";
import {
  IMAGE_FORMATS,
  MAX_IMAGE_PIXELS,
  MAX_IMAGE_SIDE,
  clampToPixelBudget,
  resolveBackground,
  resolveQuality,
} from "./formats";

describe("resolveQuality", () => {
  it("omits quality for PNG, which has none", () => {
    expect(resolveQuality("png", 0.5)).toBeUndefined();
  });

  it("passes quality through for lossy formats", () => {
    expect(resolveQuality("jpeg", 0.5)).toBe(0.5);
    expect(resolveQuality("webp", 0.5)).toBe(0.5);
  });

  it("clamps out-of-range quality into 0..1", () => {
    expect(resolveQuality("jpeg", -1)).toBe(0);
    expect(resolveQuality("jpeg", 2)).toBe(1);
  });
});

describe("resolveBackground", () => {
  it("forces white for JPEG even when transparency is requested", () => {
    expect(resolveBackground("jpeg", true)).toBe("#ffffff");
  });

  it("honours transparency for formats that have an alpha channel", () => {
    expect(resolveBackground("png", true)).toBe("rgba(0,0,0,0)");
    expect(resolveBackground("webp", true)).toBe("rgba(0,0,0,0)");
  });

  it("uses white when transparency is not requested", () => {
    expect(resolveBackground("png", false)).toBe("#ffffff");
  });
});

describe("IMAGE_FORMATS", () => {
  it("marks only the lossy formats as quality-bearing", () => {
    expect(IMAGE_FORMATS.png.supportsQuality).toBe(false);
    expect(IMAGE_FORMATS.jpeg.supportsQuality).toBe(true);
    expect(IMAGE_FORMATS.webp.supportsQuality).toBe(true);
  });

  it("marks only JPEG as alpha-less", () => {
    expect(IMAGE_FORMATS.jpeg.supportsAlpha).toBe(false);
    expect(IMAGE_FORMATS.png.supportsAlpha).toBe(true);
    expect(IMAGE_FORMATS.webp.supportsAlpha).toBe(true);
  });
});

describe("clampToPixelBudget", () => {
  it("leaves a small image untouched and reports no clamping", () => {
    expect(clampToPixelBudget(800, 600)).toEqual({
      width: 800,
      height: 600,
      clamped: false,
    });
  });

  it("never upscales", () => {
    const fitted = clampToPixelBudget(10, 10);
    expect(fitted.width).toBe(10);
    expect(fitted.height).toBe(10);
  });

  it("scales down to the pixel budget and keeps the result inside it", () => {
    const fitted = clampToPixelBudget(20_000, 20_000);
    expect(fitted.clamped).toBe(true);
    expect(fitted.width * fitted.height).toBeLessThanOrEqual(MAX_IMAGE_PIXELS);
  });

  it("respects the per-side cap for extreme aspect ratios", () => {
    // 60000x10 is only 600k pixels — well inside the area budget — but the long
    // side alone would return a blank canvas in several browsers.
    const fitted = clampToPixelBudget(60_000, 10);
    expect(fitted.clamped).toBe(true);
    expect(Math.max(fitted.width, fitted.height)).toBeLessThanOrEqual(
      MAX_IMAGE_SIDE,
    );
  });

  it("preserves aspect ratio when clamping", () => {
    const fitted = clampToPixelBudget(8000, 4000);
    expect(fitted.width / fitted.height).toBeCloseTo(2, 2);
  });

  it("never returns a zero-length side", () => {
    const fitted = clampToPixelBudget(100_000, 1);
    expect(fitted.width).toBeGreaterThanOrEqual(1);
    expect(fitted.height).toBeGreaterThanOrEqual(1);
  });

  it("rejects dimensions it cannot make sense of", () => {
    expect(() => clampToPixelBudget(0, 100)).toThrow();
    expect(() => clampToPixelBudget(Number.NaN, 100)).toThrow();
    expect(() => clampToPixelBudget(-5, 100)).toThrow();
  });
});
