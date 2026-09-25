import { describe, expect, it } from "vitest";
import { getMessages } from "@repo/i18n";
import { fileNameMessages } from "../messages";
import { buildOutputName, uniqueName, validateFile } from "./pdf-batch";

function file(name: string, type: string, size = 1): File {
  const value = new File([new Uint8Array(1)], name, { type });
  Object.defineProperty(value, "size", { value: size });
  return value;
}

describe("pdf batch", () => {
  it("validates file type and size", () => {
    expect(validateFile(file("a.pdf", "application/pdf"))).toBeNull();
    expect(validateFile(file("a.PDF", ""))).toBeNull();
    expect(validateFile(file("a.png", "image/png"))).toEqual({
      code: "notPdf",
    });
    expect(
      validateFile(file("a.pdf", "application/pdf", 101 * 1024 * 1024)),
    ).toEqual({ code: "fileTooLarge", maxMb: 100 });
  });
  it("builds output and collision-free names", () => {
    const en = getMessages(fileNameMessages, "en");
    const zh = getMessages(fileNameMessages, "zh");
    expect(buildOutputName("report.PDF", "pages", en)).toBe("report-pages.pdf");
    expect(buildOutputName("scan.pdf", "edited", en)).toBe("scan-edited.pdf");
    expect(buildOutputName("scan.pdf", "edited", zh)).toBe("scan-已编辑.pdf");
    expect(
      uniqueName("report-1.pdf", new Set(["report-1.pdf", "report-1-2.pdf"])),
    ).toBe("report-1-3.pdf");
  });
});
