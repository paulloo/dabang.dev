import { getMessages } from "@repo/i18n";
import { describe, expect, it } from "vitest";
import { organizeMessages } from "../modes/organize-messages";
import { describeEdit, pageLabel } from "./edit-announcements";
import { createEditState, editReducer } from "./page-edits";

const pages = createEditState(3).pages;
const en = getMessages(organizeMessages, "en");
const zh = getMessages(organizeMessages, "zh");

describe("describeEdit", () => {
  it("describes page-level edits", () => {
    expect(
      describeEdit(pages, { type: "rotate", id: "p3", delta: 90 }, en),
    ).toBe("Page 3 rotated right, now at 90°");
    expect(
      describeEdit(pages, { type: "rotate", id: "p1", delta: -90 }, en),
    ).toBe("Page 1 rotated left, now at 270°");
    expect(describeEdit(pages, { type: "remove", id: "p2" }, en)).toBe(
      "Deleted page 2. You can undo this.",
    );
    expect(
      describeEdit(
        pages,
        { type: "insertBlankAfter", id: "p1", newId: "b1" },
        en,
      ),
    ).toBe("Inserted a blank page after page 1");
    expect(
      describeEdit(pages, { type: "move", id: "p3", toIndex: 0 }, en),
    ).toBe("Page 3 moved to position 1");
  });
  it("describes document-level edits", () => {
    expect(describeEdit(pages, { type: "rotateAll", delta: 90 }, en)).toBe(
      "All pages rotated right",
    );
    expect(describeEdit(pages, { type: "undo" }, en)).toBe("Undone");
    expect(describeEdit(pages, { type: "redo" }, en)).toBe("Redone");
    expect(describeEdit(pages, { type: "reset" }, en)).toBe(
      "Reset to the original pages",
    );
  });
  it("keeps the Chinese wording", () => {
    expect(
      describeEdit(pages, { type: "rotate", id: "p3", delta: 90 }, zh),
    ).toBe("第 3 页已右转，现为 90 度");
    expect(describeEdit(pages, { type: "remove", id: "p2" }, zh)).toBe(
      "已删除第 2 页，可撤销",
    );
    expect(
      describeEdit(pages, { type: "move", id: "p3", toIndex: 0 }, zh),
    ).toBe("第 3 页已移到第 1 位");
    expect(describeEdit(pages, { type: "rotateAll", delta: -90 }, zh)).toBe(
      "全部页面已左转",
    );
  });
  it("returns an empty string for unknown ids", () => {
    expect(describeEdit(pages, { type: "remove", id: "nope" })).toBe("");
  });
});

describe("pageLabel", () => {
  it("labels source and blank pages", () => {
    const state = editReducer(createEditState(2), {
      type: "insertBlankAfter",
      id: "p1",
      newId: "b1",
    });
    expect(pageLabel(state.pages[0], 0, en)).toBe("page 1");
    expect(pageLabel(state.pages[1], 1, en)).toBe(
      "the blank page at position 2",
    );
    expect(pageLabel(state.pages[0], 0, zh)).toBe("第 1 页");
    expect(pageLabel(state.pages[1], 1, zh)).toBe("第 2 位的空白页");
  });
});
