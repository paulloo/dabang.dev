import { describe, expect, it } from "vitest";
import {
  computeProxySize,
  scaleSigmaToProxy,
  settingsForProxy,
} from "./preview";
import { PREVIEW_MAX_SIDE } from "./adjust-options";

describe("computeProxySize", () => {
  it("leaves an image that already fits alone", () => {
    expect(computeProxySize(800, 600, 1600)).toEqual({
      width: 800,
      height: 600,
      ratio: 1,
    });
  });

  it("never upscales", () => {
    const proxy = computeProxySize(100, 100, 1600);
    expect(proxy.ratio).toBe(1);
    expect(proxy.width).toBe(100);
  });

  it("fits the longest side to the cap", () => {
    const proxy = computeProxySize(4000, 3000, 1600);
    expect(Math.max(proxy.width, proxy.height)).toBe(1600);
    expect(proxy.ratio).toBeCloseTo(0.4, 5);
  });

  it("fits by height when the image is portrait", () => {
    const proxy = computeProxySize(3000, 4000, 1600);
    expect(proxy.height).toBe(1600);
    expect(proxy.width).toBe(1200);
  });

  it("preserves aspect ratio", () => {
    const proxy = computeProxySize(4000, 2000, 1600);
    expect(proxy.width / proxy.height).toBeCloseTo(2, 2);
  });

  it("never returns a zero side for extreme aspect ratios", () => {
    const proxy = computeProxySize(20000, 3, 1600);
    expect(proxy.width).toBeGreaterThanOrEqual(1);
    expect(proxy.height).toBeGreaterThanOrEqual(1);
  });

  it("rejects nonsense dimensions", () => {
    expect(() => computeProxySize(0, 100, 1600)).toThrow();
    expect(() => computeProxySize(Number.NaN, 100, 1600)).toThrow();
  });
});

describe("scaleSigmaToProxy", () => {
  it("scales the radius by the same factor as the image", () => {
    expect(scaleSigmaToProxy(20, 0.4)).toBeCloseTo(8, 5);
  });

  it("leaves the radius alone at ratio 1", () => {
    expect(scaleSigmaToProxy(20, 1)).toBe(20);
  });

  it("keeps a heavily downscaled radius visible instead of snapping to zero", () => {
    // 1px radius on a 10x downscale would round away entirely, making the
    // preview show nothing while the export blurs.
    expect(scaleSigmaToProxy(1, 0.1)).toBeGreaterThan(0);
  });

  it("passes a zero radius straight through as off", () => {
    expect(scaleSigmaToProxy(0, 0.4)).toBe(0);
  });
});

describe("settingsForProxy", () => {
  it("scales blur radius to the proxy", () => {
    const scaled = settingsForProxy({ mode: "blur", radius: 20 }, 0.4);
    expect(scaled).toEqual({ mode: "blur", radius: 8 });
  });

  it("scales only the radius of a sharpen, not amount or threshold", () => {
    const scaled = settingsForProxy(
      { mode: "sharpen", radius: 4, amount: 1.5, threshold: 10 },
      0.5,
    );
    expect(scaled).toEqual({
      mode: "sharpen",
      radius: 2,
      amount: 1.5,
      threshold: 10,
    });
  });

  it("returns the settings untouched when no downscale happened", () => {
    const settings = { mode: "blur", radius: 20 } as const;
    expect(settingsForProxy(settings, 1)).toBe(settings);
  });

  it("does not mutate the input settings", () => {
    const settings = { mode: "blur", radius: 20 } as const;
    settingsForProxy(settings, 0.4);
    expect(settings.radius).toBe(20);
  });

  it("agrees with computeProxySize on a realistic 4000px photo", () => {
    const proxy = computeProxySize(4000, 3000, PREVIEW_MAX_SIDE);
    const scaled = settingsForProxy({ mode: "blur", radius: 25 }, proxy.ratio);
    // 25px on a 4000px image is the same fraction of the frame as 10px on 1600.
    expect(scaled.mode === "blur" && scaled.radius).toBeCloseTo(10, 5);
  });
});
