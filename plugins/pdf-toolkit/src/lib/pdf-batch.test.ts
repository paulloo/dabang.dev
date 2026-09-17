import { describe, expect, it } from "vitest";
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
    expect(validateFile(file("a.png", "image/png"))).toBe("仅支持 PDF 文件");
    expect(
      validateFile(file("a.pdf", "application/pdf", 101 * 1024 * 1024)),
    ).toBe("文件超过 100MB 上限");
  });
  it("builds output and collision-free names", () => {
    expect(buildOutputName("report.PDF", "页面")).toBe("report-页面.pdf");
    expect(buildOutputName("scan.pdf", "已编辑")).toBe("scan-已编辑.pdf");
    expect(
      uniqueName("report-1.pdf", new Set(["report-1.pdf", "report-1-2.pdf"])),
    ).toBe("report-1-3.pdf");
  });
});
