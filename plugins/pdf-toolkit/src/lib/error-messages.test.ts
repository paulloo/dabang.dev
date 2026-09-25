import { getMessages, setLocale } from "@repo/i18n";
import { afterEach, describe, expect, it } from "vitest";
import { describeError, errorMessages, formatPdfError } from "./error-messages";
import { decodePdfError, pdfError } from "./errors";

const en = getMessages(errorMessages, "en");
const zh = getMessages(errorMessages, "zh");

describe("formatPdfError", () => {
  it("formats parameters in both languages", () => {
    const detail = { code: "pageOutOfRange", page: 9, pageCount: 5 } as const;
    expect(formatPdfError(detail, en)).toBe(
      "Page 9 is out of range (the document has 5 pages).",
    );
    expect(formatPdfError({ ...detail, pageCount: 1 }, en)).toBe(
      "Page 9 is out of range (the document has 1 page).",
    );
    expect(formatPdfError(detail, zh)).toBe("第 9 页超出范围（共 5 页）");
  });
});

describe("describeError", () => {
  afterEach(() => setLocale("en"));

  it("translates errors re-created from a worker message", () => {
    // usePluginWorker rejects with `new Error(message)`, losing the class.
    const crossed = new Error(pdfError({ code: "encrypted" }).message);
    expect(describeError(crossed, en)).toBe(
      "This PDF is password-protected. Remove the password and try again.",
    );
    expect(describeError(crossed, zh)).toBe(
      "该 PDF 已加密，请先解除密码保护后再试。",
    );
  });

  it("follows the current locale by default", () => {
    const error = pdfError({ code: "selectOnePage" });
    setLocale("zh");
    expect(describeError(error)).toBe("请至少选择一页");
    setLocale("en");
    expect(describeError(error)).toBe("Select at least one page.");
  });

  it("passes through foreign errors and falls back for the rest", () => {
    expect(describeError(new Error("disk full"), en)).toBe("disk full");
    expect(describeError(42, en)).toBe(
      "PDF processing failed. Please try again.",
    );
    const unknownCode = new Error('pdf-toolkit-error:{"code":"nope"}');
    expect(describeError(unknownCode, en)).toBe(
      "PDF processing failed. Please try again.",
    );
  });
});

describe("decodePdfError", () => {
  it("ignores malformed payloads", () => {
    expect(decodePdfError(new Error("pdf-toolkit-error:{oops"))).toBeNull();
    expect(decodePdfError(new Error("pdf-toolkit-error:[1]"))).toBeNull();
    expect(decodePdfError(null)).toBeNull();
  });
});
