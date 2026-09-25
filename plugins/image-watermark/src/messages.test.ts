import { describe, expect, it } from "vitest";
import { IMAGE_CORE_ERRORS } from "@repo/image-core";
import { RENDER_ERRORS } from "@repo/watermark-core/render";
import { imageWatermarkMessages, localizeError } from "./messages";
import { WORKER_ERRORS } from "./worker-errors";

describe("localizeError", () => {
  it("translates the plugin's own worker fallback", () => {
    expect(localizeError(WORKER_ERRORS.renderFailed, "zh")).toBe(
      "水印渲染失败，请重试。",
    );
    expect(localizeError(WORKER_ERRORS.renderFailed, "en")).toBe(
      WORKER_ERRORS.renderFailed,
    );
  });

  it("delegates watermark-core render errors", () => {
    expect(localizeError(RENDER_ERRORS.noLogo, "zh")).toBe(
      "请先上传水印 Logo 图片。",
    );
  });

  it("delegates image-core errors", () => {
    expect(localizeError(IMAGE_CORE_ERRORS.invalidSize, "zh")).not.toBe(
      IMAGE_CORE_ERRORS.invalidSize,
    );
  });

  it("passes unknown text through", () => {
    expect(localizeError("boom", "zh")).toBe("boom");
  });
});

describe("imageWatermarkMessages", () => {
  it("pluralises the English ZIP name and keeps the Chinese one", () => {
    expect(imageWatermarkMessages.en.zipName(1)).toBe("watermark-1-image.zip");
    expect(imageWatermarkMessages.en.zipName(3)).toBe("watermark-3-images.zip");
    expect(imageWatermarkMessages.zh.zipName(3)).toBe("watermark-3张.zip");
  });
});
