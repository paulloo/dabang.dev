import { describe, expect, it } from "vitest";
import {
  formatPageRange,
  parsePageRange,
  toReorderSequence,
  toSplitSelection,
} from "./page-range";

function parsed(input: string, count = 10) {
  const result = parsePageRange(input, count);
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe("page ranges", () => {
  it("parses pages, ranges, open ranges, spaces and Chinese commas", () => {
    expect(parsed("1 - 3，5,8-").pages).toEqual([1, 2, 3, 5, 8, 9, 10]);
  });
  it.each([
    ["", "请输入页码范围"],
    ["abc", "无法识别的页码：abc"],
    ["1-a", "无法识别的页码：1-a"],
    ["0", "页码必须从 1 开始"],
    ["-1", "页码必须从 1 开始"],
    ["11", "第 11 页超出范围（共 10 页）"],
    ["5-2", "范围 5-2 的起始页大于结束页"],
  ])("rejects %s", (input, error) => {
    expect(parsePageRange(input, 10)).toEqual({ ok: false, error });
  });
  it("builds split and reorder selections", () => {
    expect(toSplitSelection(parsed("3,1,1-2"))).toEqual({
      merged: [1, 2, 3],
      groups: [[3], [1], [1, 2]],
    });
    expect(toSplitSelection(parsed("1-5,3-8")).groups).toEqual([
      [1, 2, 3, 4, 5],
      [3, 4, 5, 6, 7, 8],
    ]);
    expect(toReorderSequence(parsed("3,1,2"))).toEqual({
      ok: true,
      order: [3, 1, 2],
    });
    expect(toReorderSequence(parsed("1,1"))).toEqual({
      ok: false,
      error: "页码 1 重复出现",
    });
  });
  it("formats without sorting and round trips", () => {
    expect(formatPageRange([1, 2, 3, 5, 8, 9, 10])).toBe("1-3,5,8-10");
    expect(formatPageRange([])).toBe("");
    expect(formatPageRange([5])).toBe("5");
    expect(formatPageRange([3, 1, 2])).toBe("3,1-2");
    const pages = [7, 3, 4, 1, 9, 10];
    expect(parsed(formatPageRange(pages)).pages).toEqual(pages);
  });
});
