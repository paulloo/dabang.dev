import { describe, expect, it } from "vitest";
import {
  DEFAULT_PAGE_NUMBER_OPTIONS,
  formatPageNumber,
  numberPages,
  parseHexColor,
  validatePageNumberOptions,
} from "./page-number-options";

describe("DEFAULT_PAGE_NUMBER_OPTIONS", () => {
  it("matches the spec defaults and is valid", () => {
    expect(DEFAULT_PAGE_NUMBER_OPTIONS).toEqual({
      position: "bc",
      template: "{n} / {total}",
      startAt: 1,
      fontSize: 10,
      margin: 24,
      color: "#333333",
    });
    expect(validatePageNumberOptions(DEFAULT_PAGE_NUMBER_OPTIONS)).toBeNull();
  });
});

describe("validatePageNumberOptions", () => {
  const valid = DEFAULT_PAGE_NUMBER_OPTIONS;

  it("requires {n} in the template", () => {
    expect(validatePageNumberOptions({ ...valid, template: "第 页" })).toBe(
      "模板必须包含 {n}",
    );
  });

  it("limits the template to 40 characters", () => {
    expect(
      validatePageNumberOptions({ ...valid, template: `{n}${"x".repeat(38)}` }),
    ).toBe("模板不能超过 40 个字符");
    expect(
      validatePageNumberOptions({ ...valid, template: `{n}${"x".repeat(37)}` }),
    ).toBeNull();
  });

  it("rejects out-of-range numbers", () => {
    expect(validatePageNumberOptions({ ...valid, startAt: -1 })).toBe(
      "起始编号必须是 0–9999 的整数",
    );
    expect(validatePageNumberOptions({ ...valid, startAt: 1.5 })).toBe(
      "起始编号必须是 0–9999 的整数",
    );
    expect(validatePageNumberOptions({ ...valid, fontSize: 5 })).toBe(
      "字号必须在 6–48 pt 之间",
    );
    expect(validatePageNumberOptions({ ...valid, margin: 145 })).toBe(
      "边距必须在 0–144 pt 之间",
    );
  });

  it("rejects colors that are not #rrggbb", () => {
    expect(validatePageNumberOptions({ ...valid, color: "red" })).toBe(
      "颜色必须是 #rrggbb 格式",
    );
  });
});

describe("formatPageNumber", () => {
  it("replaces every {n} and {total}", () => {
    expect(formatPageNumber("第 {n} 页 / 共 {total} 页", 3, 10)).toBe(
      "第 3 页 / 共 10 页",
    );
    expect(formatPageNumber("{n}-{n}", 7, 9)).toBe("7-7");
    expect(formatPageNumber("{n}", 1, 1)).toBe("1");
  });
});

describe("numberPages", () => {
  it("numbers selected pages in ascending order from startAt", () => {
    expect(numberPages([2, 4, 5], 1)).toEqual({
      entries: [
        { page: 2, number: 1 },
        { page: 4, number: 2 },
        { page: 5, number: 3 },
      ],
      total: 3,
    });
  });

  it("uses the last number as the total, including startAt 0", () => {
    expect(numberPages([1, 2], 0)).toEqual({
      entries: [
        { page: 1, number: 0 },
        { page: 2, number: 1 },
      ],
      total: 1,
    });
    expect(numberPages([7], 5).total).toBe(5);
  });

  it("sorts and de-duplicates its input without mutating it", () => {
    const pages = [3, 1, 3];
    expect(numberPages(pages, 1).entries.map((entry) => entry.page)).toEqual([
      1, 3,
    ]);
    expect(pages).toEqual([3, 1, 3]);
  });
});

describe("parseHexColor", () => {
  it("converts #rrggbb to 0–1 channels", () => {
    expect(parseHexColor("#ff8000")).toEqual({ r: 1, g: 128 / 255, b: 0 });
  });
});
