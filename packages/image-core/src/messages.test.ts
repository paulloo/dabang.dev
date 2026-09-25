import { setLocale } from "@repo/i18n";
import { beforeEach, describe, expect, it } from "vitest";
import { IMAGE_CORE_ERRORS } from "./io/errors";
import { imageCoreMessages, localizeImageCoreError } from "./messages";

describe("localizeImageCoreError", () => {
  beforeEach(() => setLocale("en"));

  it("passes the English worker message through in English", () => {
    expect(localizeImageCoreError(IMAGE_CORE_ERRORS.unreadableSize)).toBe(
      IMAGE_CORE_ERRORS.unreadableSize,
    );
  });

  it("translates a known worker message into Chinese", () => {
    setLocale("zh");
    expect(localizeImageCoreError(IMAGE_CORE_ERRORS.noCanvas)).toBe(
      "当前浏览器不支持图片处理画布",
    );
  });

  it("honours an explicit locale over the current one", () => {
    expect(localizeImageCoreError(IMAGE_CORE_ERRORS.invalidSize, "zh")).toBe(
      "图片尺寸无效。",
    );
  });

  it("leaves unknown messages untouched", () => {
    setLocale("zh");
    expect(localizeImageCoreError("something else")).toBe("something else");
  });
});

describe("imageCoreMessages", () => {
  it("pluralises the English failure note", () => {
    const { failedNote } = imageCoreMessages.en.summary;
    expect(failedNote(1, "image")).toBe(
      "1 image failed — retry it individually.",
    );
    expect(failedNote(3, "file")).toBe(
      "3 files failed — retry them individually.",
    );
  });

  it("uses the right measure word in Chinese", () => {
    const { failedNote } = imageCoreMessages.zh.summary;
    expect(failedNote(2, "image")).toBe("2 张处理失败，可单独重试。");
    expect(failedNote(2, "file")).toBe("2 个处理失败，可单独重试。");
  });

  it("pluralises the selected-count line", () => {
    const { selected } = imageCoreMessages.en.dropZone;
    expect(selected(1, false)).toBe("1 image selected");
    expect(selected(4, true)).toBe(
      "4 images selected · multi-select supported",
    );
  });
});
