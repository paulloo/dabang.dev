import { describe, expect, it } from "vitest";
import { imagePrivacyMessages } from "../messages";
import { STRIP_FAILED } from "../protocol";
import { describeStripError } from "./strip-errors";
import { stripMetadata } from "./strip";

const en = imagePrivacyMessages.en;
const zh = imagePrivacyMessages.zh;

function thrownBy(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected a throw");
}

describe("describeStripError", () => {
  it("translates what stripMetadata actually throws", () => {
    const unsupported = thrownBy(() =>
      stripMetadata(new Uint8Array([1, 2, 3]), "application/pdf"),
    );
    expect(describeStripError(unsupported, en)).toBe(
      "This format isn't supported.",
    );
    expect(describeStripError(unsupported, zh)).toBe("不支持该格式。");

    const notJpeg = thrownBy(() =>
      stripMetadata(new Uint8Array([1, 2, 3]), "image/jpeg"),
    );
    expect(describeStripError(notJpeg, zh)).toBe("该文件不是有效的 JPEG。");
  });

  it("translates the worker's generic failure code", () => {
    expect(describeStripError(new Error(STRIP_FAILED), zh)).toBe(
      "无法清除该文件的元数据，请重试。",
    );
  });

  it("falls back for non-Error values and passes unknown messages through", () => {
    expect(describeStripError(42, en)).toBe(en.stripErrors.failed);
    expect(describeStripError(new Error("boom"), en)).toBe("boom");
  });
});
