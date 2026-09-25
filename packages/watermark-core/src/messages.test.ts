import { describe, expect, it } from "vitest";
import { RENDER_ERRORS } from "./lib/render-errors";
import { DEFAULT_SETTINGS } from "./lib/watermark-settings";
import { getDefaultSettings, localizeRenderError } from "./messages";

describe("localizeRenderError", () => {
  it("maps a known render error to Chinese", () => {
    expect(localizeRenderError(RENDER_ERRORS.noLogo, "zh")).toBe(
      "请先上传水印 Logo 图片。",
    );
  });

  it("keeps the English text for en", () => {
    expect(localizeRenderError(RENDER_ERRORS.tileFailed, "en")).toBe(
      RENDER_ERRORS.tileFailed,
    );
  });

  it("passes unknown messages through unchanged", () => {
    expect(localizeRenderError("boom", "zh")).toBe("boom");
  });
});

describe("getDefaultSettings", () => {
  it("uses the English default text for en", () => {
    expect(getDefaultSettings("en")).toEqual(DEFAULT_SETTINGS);
  });

  it("swaps in the Chinese default text for zh without touching the rest", () => {
    const zh = getDefaultSettings("zh");
    expect(zh.source).toMatchObject({ kind: "text", text: "仅供验证使用" });
    expect(zh.placement).toEqual(DEFAULT_SETTINGS.placement);
    expect(DEFAULT_SETTINGS.source).toMatchObject({
      text: "For verification only",
    });
  });
});
