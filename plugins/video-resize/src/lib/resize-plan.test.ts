import { describe, expect, it } from "vitest";
import type { SourceInfo } from "@repo/video-core";
import {
  resizeSettingsError,
  resolveTarget,
  toConversionRequest,
  type ResizeSettings,
} from "./resize-plan";

const source: SourceInfo = {
  width: 1920,
  height: 1080,
  codec: "avc",
  canDecode: true,
};

describe("resolveTarget: ratio mode", () => {
  it("turns a ratio plus a short side into concrete even dimensions", () => {
    const settings: ResizeSettings = {
      mode: "ratio",
      ratio: "9:16",
      shortSide: 1080,
      fit: "cover",
    };
    expect(resolveTarget(settings, source)).toEqual({
      width: 1080,
      height: 1920,
      fit: "cover",
    });
  });

  it("carries the chosen fit through", () => {
    const settings: ResizeSettings = {
      mode: "ratio",
      ratio: "1:1",
      shortSide: 720,
      fit: "contain",
    };
    expect(resolveTarget(settings, source).fit).toBe("contain");
  });
});

describe("resolveTarget: exact mode", () => {
  it("uses the given width and height verbatim", () => {
    const settings: ResizeSettings = {
      mode: "exact",
      width: 800,
      height: 600,
      lockAspect: false,
      fit: "contain",
    };
    expect(resolveTarget(settings, source)).toEqual({
      width: 800,
      height: 600,
      fit: "contain",
    });
  });

  it("derives the height from the source aspect ratio when locked", () => {
    const settings: ResizeSettings = {
      mode: "exact",
      width: 960,
      height: 123, // ignored while locked
      lockAspect: true,
      fit: "fill",
    };
    expect(resolveTarget(settings, source)).toEqual({
      width: 960,
      height: 540,
      fit: "fill",
    });
  });
});

describe("resolveTarget: scale mode", () => {
  it("scales the source and always uses fill (equal ratio, no distortion)", () => {
    const settings: ResizeSettings = { mode: "scale", percent: 50 };
    expect(resolveTarget(settings, source)).toEqual({
      width: 960,
      height: 540,
      fit: "fill",
    });
  });

  it("upscales above 100% — resize is allowed to enlarge", () => {
    const settings: ResizeSettings = { mode: "scale", percent: 150 };
    expect(resolveTarget(settings, source)).toEqual({
      width: 2880,
      height: 1620,
      fit: "fill",
    });
  });
});

describe("resizeSettingsError", () => {
  it("accepts valid settings in all three modes", () => {
    expect(
      resizeSettingsError({
        mode: "ratio",
        ratio: "9:16",
        shortSide: 1080,
        fit: "cover",
      }),
    ).toBeNull();
    expect(
      resizeSettingsError({
        mode: "exact",
        width: 800,
        height: 600,
        lockAspect: false,
        fit: "contain",
      }),
    ).toBeNull();
    expect(resizeSettingsError({ mode: "scale", percent: 100 })).toBeNull();
  });

  it("rejects odd dimensions in exact mode", () => {
    expect(
      resizeSettingsError({
        mode: "exact",
        width: 801,
        height: 600,
        lockAspect: false,
        fit: "contain",
      }),
    ).toBe("宽高必须是 2 到 7680 之间的偶数。");
  });

  it("rejects out-of-range dimensions in exact mode", () => {
    expect(
      resizeSettingsError({
        mode: "exact",
        width: 8000,
        height: 600,
        lockAspect: false,
        fit: "contain",
      }),
    ).toBe("宽高必须是 2 到 7680 之间的偶数。");
  });

  it("ignores the height field in exact mode while aspect is locked", () => {
    expect(
      resizeSettingsError({
        mode: "exact",
        width: 800,
        height: 0,
        lockAspect: true,
        fit: "contain",
      }),
    ).toBeNull();
  });

  it("rejects an out-of-range percent in scale mode", () => {
    expect(resizeSettingsError({ mode: "scale", percent: 10 })).toBe(
      "缩放比例需在 25% 到 200% 之间。",
    );
    expect(resizeSettingsError({ mode: "scale", percent: 300 })).toBe(
      "缩放比例需在 25% 到 200% 之间。",
    );
  });
});

describe("toConversionRequest", () => {
  it("defaults to keeping the source container", () => {
    const request = toConversionRequest(
      { mode: "scale", percent: 50 },
      "source",
      "medium",
      source,
    );
    expect(request.container).toBe("source");
    expect(request.quality).toBe("medium");
    expect(request.target).toEqual({ width: 960, height: 540, fit: "fill" });
  });

  it("honours an explicit container choice", () => {
    expect(
      toConversionRequest(
        { mode: "scale", percent: 50 },
        "webm",
        "high",
        source,
      ).container,
    ).toBe("webm");
  });
});
