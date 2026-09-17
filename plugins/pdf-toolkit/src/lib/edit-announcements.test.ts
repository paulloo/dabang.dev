import { describe, expect, it } from "vitest";
import { describeEdit } from "./edit-announcements";
import { createEditState } from "./page-edits";

const pages = createEditState(3).pages;

describe("describeEdit", () => {
  it("describes page-level edits", () => {
    expect(describeEdit(pages, { type: "rotate", id: "p3", delta: 90 })).toBe(
      "第 3 页已右转，现为 90 度",
    );
    expect(describeEdit(pages, { type: "rotate", id: "p1", delta: -90 })).toBe(
      "第 1 页已左转，现为 270 度",
    );
    expect(describeEdit(pages, { type: "remove", id: "p2" })).toBe(
      "已删除第 2 页，可撤销",
    );
    expect(
      describeEdit(pages, { type: "insertBlankAfter", id: "p1", newId: "b1" }),
    ).toBe("已在第 1 页后插入空白页");
    expect(describeEdit(pages, { type: "move", id: "p3", toIndex: 0 })).toBe(
      "第 3 页已移到第 1 位",
    );
  });
  it("describes document-level edits", () => {
    expect(describeEdit(pages, { type: "rotateAll", delta: 90 })).toBe(
      "全部页面已右转",
    );
    expect(describeEdit(pages, { type: "undo" })).toBe("已撤销");
    expect(describeEdit(pages, { type: "redo" })).toBe("已重做");
    expect(describeEdit(pages, { type: "reset" })).toBe("已重置为原始页面");
  });
  it("returns an empty string for unknown ids", () => {
    expect(describeEdit(pages, { type: "remove", id: "nope" })).toBe("");
  });
});
