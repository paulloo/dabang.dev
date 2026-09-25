import { IMAGE_CORE_ERRORS } from "@repo/image-core/io";
import { setLocale } from "@repo/i18n";
import { beforeEach, describe, expect, it } from "vitest";
import { imageAdjustMessages } from "../messages";
import { WORKER_ERRORS, settingsErrorCode } from "../protocol";
import { describeFieldError, describeWorkerError } from "./worker-errors";

const en = imageAdjustMessages.en;
const zh = imageAdjustMessages.zh;

describe("describeWorkerError", () => {
  beforeEach(() => setLocale("en"));

  it("translates protocol codes", () => {
    expect(describeWorkerError(WORKER_ERRORS.noImage, en)).toBe(
      "Choose an image first.",
    );
    expect(describeWorkerError(WORKER_ERRORS.failed, zh)).toBe(
      "图片处理失败，请换一张图片重试。",
    );
  });

  it("translates settings codes with the field's range", () => {
    expect(describeWorkerError(settingsErrorCode("blurRadius"), en)).toBe(
      "Blur radius must be between 0 and 100",
    );
    expect(describeWorkerError(settingsErrorCode("threshold"), zh)).toBe(
      "阈值需在 0 到 255 之间",
    );
  });

  it("delegates image-core errors to the shared localizer", () => {
    expect(describeWorkerError(IMAGE_CORE_ERRORS.invalidSize, en)).toBe(
      IMAGE_CORE_ERRORS.invalidSize,
    );
    setLocale("zh");
    expect(describeWorkerError(IMAGE_CORE_ERRORS.invalidSize, zh)).toBe(
      "图片尺寸无效。",
    );
  });

  it("passes unknown messages through", () => {
    expect(describeWorkerError("boom", en)).toBe("boom");
  });
});

describe("describeFieldError", () => {
  it("fills in the range", () => {
    expect(describeFieldError("sharpenAmount", en)).toBe(
      "Sharpen amount must be between 0 and 3",
    );
  });
});
