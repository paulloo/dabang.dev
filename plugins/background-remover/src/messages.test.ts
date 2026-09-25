import { describe, expect, it } from "vitest";
import { getMessages } from "@repo/i18n";
import { modelCoreMessages } from "@repo/model-core";
import { BG_ERRORS, bgErrorKeyOf } from "./errors";
import { bgMessages, describeError, describeSkipped } from "./messages";

const en = getMessages(bgMessages, "en");
const zh = getMessages(bgMessages, "zh");

describe("background remover messages", () => {
  it("maps every error code back to its key", () => {
    for (const [key, code] of Object.entries(BG_ERRORS))
      expect(bgErrorKeyOf(code)).toBe(key);
    expect(bgErrorKeyOf("anything else")).toBeNull();
  });

  it("describes known codes in the requested locale", () => {
    expect(describeError(BG_ERRORS.outOfMemory, en, "en")).toContain(
      "Out of GPU memory",
    );
    expect(describeError(BG_ERRORS.outOfMemory, zh, "zh")).toBe(
      "显存不足，请尝试关闭其他标签页，或改用较小的图片。",
    );
  });

  it("translates model download failures and passes raw engine errors through", () => {
    const raw = `${modelCoreMessages.en.downloadFailed} (https://a.test → HTTP 503)`;
    expect(describeError(raw, zh, "zh")).toContain("模型下载失败");
    expect(describeError("engine exploded", zh, "zh")).toBe("engine exploded");
    expect(describeError("", en, "en")).toBe(en.errors.processingFailed);
  });

  it("lists skipped files with locale-appropriate punctuation", () => {
    const files = [
      { name: "a.gif", reason: "bad type" },
      { name: "b.bmp", reason: "bad type" },
    ];
    expect(describeSkipped(files, en, "en")).toBe(
      "Skipped: a.gif (bad type), b.bmp (bad type)",
    );
    expect(describeSkipped(files, zh, "zh")).toBe(
      "已跳过：a.gif（bad type）、b.bmp（bad type）",
    );
  });
});
