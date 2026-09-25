import { describe, expect, it } from "vitest";
import { resolveSelection, toggleRangeInput } from "./selection";

describe("resolveSelection", () => {
  it("returns ascending unique pages for split and image", () => {
    expect(resolveSelection("split", "3,1-2,2", 5).selected).toEqual([1, 2, 3]);
    expect(resolveSelection("image", "4-", 5).selected).toEqual([4, 5]);
  });
  it("keeps written order for reorder", () => {
    const state = resolveSelection("reorder", "3,1,2", 3);
    expect(state.selected).toEqual([3, 1, 2]);
    expect(state.rangeError).toBeNull();
  });
  it("reports parse errors", () => {
    const state = resolveSelection("split", "9", 3);
    expect(state.rangeError).toEqual({
      code: "pageOutOfRange",
      page: 9,
      pageCount: 3,
    });
    expect(state.selected).toEqual([]);
  });
  it("reports duplicate pages only in reorder", () => {
    expect(resolveSelection("reorder", "1,1", 3).rangeError).toEqual({
      code: "rangeDuplicate",
      page: 1,
    });
    expect(resolveSelection("split", "1,1", 3).rangeError).toBeNull();
  });
});

describe("toggleRangeInput", () => {
  it("starts over from the clicked page when the input is invalid", () => {
    expect(toggleRangeInput("split", [], 4, true)).toBe("4");
  });
  it("removes a selected page", () => {
    expect(toggleRangeInput("split", [1, 2, 3], 2, false)).toBe("1,3");
  });
  it("inserts in ascending order for split", () => {
    expect(toggleRangeInput("split", [1, 3], 2, false)).toBe("1-3");
  });
  it("appends to the end for reorder", () => {
    expect(toggleRangeInput("reorder", [3, 1], 2, false)).toBe("3,1-2");
  });
});
