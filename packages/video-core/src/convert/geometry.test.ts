import { describe, expect, it } from "vitest";
import {
  fitWithin,
  ratioDimensions,
  scaleDimensions,
  toEven,
} from "./geometry";

describe("fitWithin", () => {
  it("returns null when the source already fits (never upscales)", () => {
    expect(fitWithin(852, 480, 1280)).toBeNull();
    expect(fitWithin(1280, 720, 1280)).toBeNull();
  });

  it("returns null when no cap is set", () => {
    expect(fitWithin(3840, 2160, 0)).toBeNull();
  });

  it("bounds the LONGEST side for landscape sources", () => {
    expect(fitWithin(3840, 2160, 1280)).toEqual({ width: 1280, height: 720 });
  });

  it("bounds the LONGEST side for portrait sources", () => {
    expect(fitWithin(2160, 3840, 1280)).toEqual({ width: 720, height: 1280 });
  });

  it("always produces even dimensions", () => {
    const fitted = fitWithin(1001, 1999, 500);
    expect(fitted).not.toBeNull();
    expect(fitted!.width % 2).toBe(0);
    expect(fitted!.height % 2).toBe(0);
  });
});

describe("toEven", () => {
  it("rounds down to even and never below 2", () => {
    expect(toEven(7)).toBe(6);
    expect(toEven(8)).toBe(8);
    expect(toEven(1)).toBe(2);
    expect(toEven(0)).toBe(2);
  });
});

describe("scaleDimensions", () => {
  it("scales down by percent", () => {
    expect(scaleDimensions(1920, 1080, 50)).toEqual({
      width: 960,
      height: 540,
    });
  });

  it("scales UP by percent (resize may upscale, unlike compress)", () => {
    expect(scaleDimensions(640, 360, 150)).toEqual({
      width: 960,
      height: 540,
    });
  });

  it("keeps results even", () => {
    const scaled = scaleDimensions(1001, 1999, 33);
    expect(scaled.width % 2).toBe(0);
    expect(scaled.height % 2).toBe(0);
  });
});

describe("ratioDimensions", () => {
  it("treats the given number as the SHORT side so a ratio means the same thing in portrait and landscape", () => {
    expect(ratioDimensions("9:16", 1080)).toEqual({
      width: 1080,
      height: 1920,
    });
    expect(ratioDimensions("16:9", 1080)).toEqual({
      width: 1920,
      height: 1080,
    });
    expect(ratioDimensions("1:1", 1080)).toEqual({
      width: 1080,
      height: 1080,
    });
    expect(ratioDimensions("4:3", 1080)).toEqual({
      width: 1440,
      height: 1080,
    });
    expect(ratioDimensions("3:4", 1080)).toEqual({
      width: 1080,
      height: 1440,
    });
  });

  it("keeps results even", () => {
    const dims = ratioDimensions("9:16", 361);
    expect(dims.width % 2).toBe(0);
    expect(dims.height % 2).toBe(0);
  });
});
