import { setLocale } from "@repo/i18n";
import { beforeEach, describe, expect, it } from "vitest";
import type { SourceInfo } from "@repo/video-core";
import {
  settingsError,
  toConversionRequest,
  type CompressSettings,
} from "./compress-plan";

const settings: CompressSettings = { quality: "medium", maxWidth: 1280 };

const source = (width: number, height: number): SourceInfo => ({
  width,
  height,
  codec: "avc",
  canDecode: true,
});

describe("settingsError", () => {
  beforeEach(() => setLocale("en"));

  it("accepts a valid resolution cap", () => {
    expect(settingsError(settings)).toBeNull();
  });

  it("rejects a negative maxWidth", () => {
    expect(settingsError({ ...settings, maxWidth: -1 })).toBe(
      "Invalid resolution setting.",
    );
  });

  it("rejects a non-integer maxWidth", () => {
    expect(settingsError({ ...settings, maxWidth: 1.5 })).toBe(
      "Invalid resolution setting.",
    );
  });

  it("returns the Chinese message when the locale is zh", () => {
    setLocale("zh");
    expect(settingsError({ ...settings, maxWidth: -1 })).toBe(
      "分辨率设置无效。",
    );
  });
});

describe("toConversionRequest", () => {
  it("always targets webm regardless of the source container", () => {
    expect(toConversionRequest(settings, source(1920, 1080)).container).toBe(
      "webm",
    );
  });

  it("passes the quality level straight through", () => {
    expect(
      toConversionRequest({ ...settings, quality: "high" }, source(1920, 1080))
        .quality,
    ).toBe("high");
  });

  it("downscales the longest side and uses contain (never distorts)", () => {
    expect(toConversionRequest(settings, source(3840, 2160)).target).toEqual({
      width: 1280,
      height: 720,
      fit: "contain",
    });
  });

  it("leaves target null when the source already fits — never upscales", () => {
    expect(toConversionRequest(settings, source(852, 480)).target).toBeNull();
  });

  it("leaves target null when the cap is 0 (原始分辨率)", () => {
    expect(
      toConversionRequest({ ...settings, maxWidth: 0 }, source(3840, 2160))
        .target,
    ).toBeNull();
  });
});
