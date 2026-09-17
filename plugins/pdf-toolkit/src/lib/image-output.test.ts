import { describe, expect, it } from "vitest";
import {
  buildPageImageName,
  buildZipEntries,
  buildZipName,
} from "./image-output";

function page(number: number): { page: number; bytes: Uint8Array } {
  return { page: number, bytes: new Uint8Array([number]) };
}

describe("buildPageImageName", () => {
  it("以 PDF 基名加页码命名，并去掉原扩展名", () => {
    expect(buildPageImageName("报告.pdf", 3, "png")).toBe("报告-第3页.png");
    expect(buildPageImageName("report.PDF", 12, "jpg")).toBe(
      "report-第12页.jpg",
    );
  });
});

describe("buildZipName", () => {
  it("以 PDF 基名命名压缩包", () => {
    expect(buildZipName("报告.pdf")).toBe("报告-图片.zip");
  });
});

describe("buildZipEntries", () => {
  it("按页码生成条目并保留字节", () => {
    const entries = buildZipEntries("报告.pdf", [page(1), page(4)], "png");
    expect(Object.keys(entries)).toEqual(["报告-第1页.png", "报告-第4页.png"]);
    expect(entries["报告-第4页.png"]).toEqual(new Uint8Array([4]));
  });

  it("重名时自动去重，绝不静默丢页", () => {
    // 同一页出现两次是上游 bug，但 zip 的对象键会直接覆盖，必须防住。
    const entries = buildZipEntries("报告.pdf", [page(1), page(1)], "png");
    expect(Object.keys(entries)).toEqual([
      "报告-第1页.png",
      "报告-第1页-2.png",
    ]);
  });
});
