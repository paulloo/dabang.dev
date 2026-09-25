import { setLocale } from "@repo/i18n";
import { beforeEach, describe, expect, it } from "vitest";
import type { SourceInfo } from "@repo/video-core";
import {
  frameSettingsError,
  resolveFrame,
  toConversionRequest,
  type FrameSettings,
} from "./frame-settings";

const source: SourceInfo = {
  width: 1920,
  height: 1080,
  codec: "avc",
  canDecode: true,
};

describe("resolveFrame: ratio mode", () => {
  it("turns a ratio plus a short side into concrete even dimensions", () => {
    const settings: FrameSettings = {
      mode: "ratio",
      ratio: "9:16",
      shortSide: 1080,
    };
    expect(resolveFrame(settings, source)).toEqual({
      width: 1080,
      height: 1920,
    });
  });
});

describe("resolveFrame: exact mode", () => {
  it("uses the given width and height verbatim", () => {
    const settings: FrameSettings = {
      mode: "exact",
      width: 800,
      height: 600,
      lockAspect: false,
    };
    expect(resolveFrame(settings, source)).toEqual({
      width: 800,
      height: 600,
    });
  });

  it("derives the height from the source aspect ratio when locked", () => {
    const settings: FrameSettings = {
      mode: "exact",
      width: 960,
      height: 123, // ignored while locked
      lockAspect: true,
    };
    expect(resolveFrame(settings, source)).toEqual({
      width: 960,
      height: 540,
    });
  });
});

describe("resolveFrame: scale mode", () => {
  it("scales the source and always uses fill (equal ratio, no distortion)", () => {
    const settings: FrameSettings = { mode: "scale", percent: 50 };
    expect(resolveFrame(settings, source)).toEqual({
      width: 960,
      height: 540,
    });
  });

  it("upscales above 100% — resize is allowed to enlarge", () => {
    const settings: FrameSettings = { mode: "scale", percent: 150 };
    expect(resolveFrame(settings, source)).toEqual({
      width: 2880,
      height: 1620,
    });
  });
});

describe("frameSettingsError", () => {
  beforeEach(() => setLocale("en"));

  it("returns the Chinese message when the locale is zh", () => {
    setLocale("zh");
    expect(frameSettingsError({ mode: "scale", percent: 10 })).toBe(
      "缩放比例需在 25% 到 200% 之间。",
    );
  });

  it("accepts valid settings in all three modes", () => {
    expect(
      frameSettingsError({
        mode: "ratio",
        ratio: "9:16",
        shortSide: 1080,
      }),
    ).toBeNull();
    expect(
      frameSettingsError({
        mode: "exact",
        width: 800,
        height: 600,
        lockAspect: false,
      }),
    ).toBeNull();
    expect(frameSettingsError({ mode: "scale", percent: 100 })).toBeNull();
  });

  it("rejects odd dimensions in exact mode", () => {
    expect(
      frameSettingsError({
        mode: "exact",
        width: 801,
        height: 600,
        lockAspect: false,
      }),
    ).toBe("Width and height must be even numbers from 2 to 7680.");
  });

  it("rejects out-of-range dimensions in exact mode", () => {
    expect(
      frameSettingsError({
        mode: "exact",
        width: 8000,
        height: 600,
        lockAspect: false,
      }),
    ).toBe("Width and height must be even numbers from 2 to 7680.");
  });

  it("ignores the height field in exact mode while aspect is locked", () => {
    expect(
      frameSettingsError({
        mode: "exact",
        width: 800,
        height: 0,
        lockAspect: true,
      }),
    ).toBeNull();
  });

  it("rejects an out-of-range percent in scale mode", () => {
    expect(frameSettingsError({ mode: "scale", percent: 10 })).toBe(
      "Scale must be between 25% and 200%.",
    );
    expect(frameSettingsError({ mode: "scale", percent: 300 })).toBe(
      "Scale must be between 25% and 200%.",
    );
  });

  it("rejects a locked-aspect width whose derived height overflows NFR-003's bound, when a source is supplied", () => {
    // Portrait 1080×1920 source, width 5000 → derived height
    // toEven(round(5000 * 1920 / 1080)) = 8888, past the 7680 cap.
    const portraitSource: SourceInfo = {
      width: 1080,
      height: 1920,
      codec: "avc",
      canDecode: true,
    };
    expect(
      frameSettingsError(
        { mode: "exact", width: 5000, height: 0, lockAspect: true },
        portraitSource,
      ),
    ).toBe(
      "With the aspect ratio locked, this source works out to a height of 8888px, outside the 2–7680 range. Adjust the width.",
    );
  });

  it("accepts a locked-aspect width whose derived height stays in bounds, when a source is supplied", () => {
    expect(
      frameSettingsError(
        { mode: "exact", width: 960, height: 0, lockAspect: true },
        source,
      ),
    ).toBeNull();
  });

  it("without a source, still passes a locked-aspect width through unchecked (matches pre-existing behaviour)", () => {
    expect(
      frameSettingsError({
        mode: "exact",
        width: 5000,
        height: 0,
        lockAspect: true,
      }),
    ).toBeNull();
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

  it("passes a crop rectangle through when given one", () => {
    const crop = { left: 10, top: 20, width: 300, height: 400 };
    const request = toConversionRequest(
      { mode: "scale", percent: 50 },
      "source",
      "medium",
      source,
      crop,
    );
    expect(request.crop).toEqual(crop);
  });

  it("omits crop when none is given", () => {
    const request = toConversionRequest(
      { mode: "scale", percent: 50 },
      "source",
      "medium",
      source,
    );
    expect(request.crop).toBeUndefined();
  });
});
