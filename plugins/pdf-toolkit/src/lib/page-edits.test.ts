import { describe, expect, it } from "vitest";
import {
  HISTORY_LIMIT,
  createEditState,
  editReducer,
  isDirty,
  normalizeQuarter,
  pageLabel,
  summarizeEdits,
  toOrganizeOps,
  type EditAction,
  type EditState,
} from "./page-edits";

function apply(state: EditState, ...actions: EditAction[]): EditState {
  return actions.reduce(editReducer, state);
}

describe("normalizeQuarter", () => {
  it("maps any multiple of 90 into 0..270", () => {
    expect(normalizeQuarter(-90)).toBe(270);
    expect(normalizeQuarter(450)).toBe(90);
    expect(normalizeQuarter(360)).toBe(0);
    expect(normalizeQuarter(-0)).toBe(0);
  });
});

describe("createEditState", () => {
  it("lists source pages with deterministic ids and no history", () => {
    const state = createEditState(3);
    expect(state.pages.map((page) => page.id)).toEqual(["p1", "p2", "p3"]);
    expect(
      state.pages.every(
        (page) => page.kind === "source" && page.rotationDelta === 0,
      ),
    ).toBe(true);
    expect(state.past).toEqual([]);
    expect(isDirty(state)).toBe(false);
  });
});

describe("editReducer", () => {
  it("rotates a page and wraps around", () => {
    const once = apply(createEditState(2), {
      type: "rotate",
      id: "p1",
      delta: -90,
    });
    expect(once.pages[0].rotationDelta).toBe(270);
    const full = apply(
      createEditState(2),
      ...Array(4).fill({ type: "rotate", id: "p1", delta: 90 }),
    );
    expect(full.pages[0].rotationDelta).toBe(0);
  });

  it("returns the same reference for no-op actions without touching history", () => {
    const state = createEditState(2);
    expect(editReducer(state, { type: "rotate", id: "nope", delta: 90 })).toBe(
      state,
    );
    expect(editReducer(state, { type: "remove", id: "nope" })).toBe(state);
    expect(editReducer(state, { type: "undo" })).toBe(state);
    expect(editReducer(state, { type: "redo" })).toBe(state);
    expect(editReducer(state, { type: "reset" })).toBe(state);
    expect(editReducer(state, { type: "move", id: "p1", toIndex: 0 })).toBe(
      state,
    );
  });

  it("removes, undoes and redoes", () => {
    const removed = apply(createEditState(3), { type: "remove", id: "p2" });
    expect(removed.pages.map((page) => page.id)).toEqual(["p1", "p3"]);
    const undone = editReducer(removed, { type: "undo" });
    expect(undone.pages.map((page) => page.id)).toEqual(["p1", "p2", "p3"]);
    const redone = editReducer(undone, { type: "redo" });
    expect(redone.pages.map((page) => page.id)).toEqual(["p1", "p3"]);
  });

  it("clears redo history on a new edit", () => {
    const state = apply(
      createEditState(3),
      { type: "remove", id: "p2" },
      { type: "undo" },
      {
        type: "rotate",
        id: "p1",
        delta: 90,
      },
    );
    expect(state.future).toEqual([]);
  });

  it("inserts a blank page sized from the target, inheriting through blanks", () => {
    const state = apply(
      createEditState(3),
      { type: "insertBlankAfter", id: "p2", newId: "b1" },
      { type: "insertBlankAfter", id: "b1", newId: "b2" },
    );
    expect(state.pages.map((page) => page.id)).toEqual([
      "p1",
      "p2",
      "b1",
      "b2",
      "p3",
    ]);
    expect(state.pages[2]).toEqual({
      id: "b1",
      kind: "blank",
      sizeFrom: 2,
      rotationDelta: 0,
    });
    expect(state.pages[3]).toMatchObject({ kind: "blank", sizeFrom: 2 });
  });

  it("ignores an insert whose new id already exists", () => {
    const state = createEditState(2);
    expect(
      editReducer(state, { type: "insertBlankAfter", id: "p1", newId: "p2" }),
    ).toBe(state);
  });

  it("moves with remove-then-insert semantics and clamps the index", () => {
    const ids = (state: EditState) => state.pages.map((page) => page.id);
    expect(
      ids(apply(createEditState(4), { type: "move", id: "p4", toIndex: 0 })),
    ).toEqual(["p4", "p1", "p2", "p3"]);
    expect(
      ids(apply(createEditState(4), { type: "move", id: "p1", toIndex: 3 })),
    ).toEqual(["p2", "p3", "p4", "p1"]);
    expect(
      ids(apply(createEditState(4), { type: "move", id: "p1", toIndex: 99 })),
    ).toEqual(["p2", "p3", "p4", "p1"]);
    expect(
      ids(apply(createEditState(4), { type: "move", id: "p3", toIndex: -5 })),
    ).toEqual(["p3", "p1", "p2", "p4"]);
  });

  it("treats rotateAll as a single undo step", () => {
    const rotated = apply(createEditState(3), { type: "rotateAll", delta: 90 });
    expect(rotated.pages.every((page) => page.rotationDelta === 90)).toBe(true);
    expect(
      editReducer(rotated, { type: "undo" }).pages.every(
        (page) => page.rotationDelta === 0,
      ),
    ).toBe(true);
  });

  it("caps the undo history", () => {
    let state = createEditState(1);
    for (let i = 0; i < HISTORY_LIMIT + 10; i += 1) {
      state = editReducer(state, { type: "rotate", id: "p1", delta: 90 });
    }
    expect(state.past).toHaveLength(HISTORY_LIMIT);
  });

  it("resets to the original pages and the reset is undoable", () => {
    const edited = apply(createEditState(3), { type: "remove", id: "p1" });
    const reset = editReducer(edited, { type: "reset" });
    expect(isDirty(reset)).toBe(false);
    expect(editReducer(reset, { type: "undo" }).pages).toHaveLength(2);
  });

  it("allows removing every page (export validates later)", () => {
    const state = apply(
      createEditState(2),
      { type: "remove", id: "p1" },
      { type: "remove", id: "p2" },
    );
    expect(state.pages).toEqual([]);
  });

  it("never mutates the previous state", () => {
    const state = apply(createEditState(3), {
      type: "insertBlankAfter",
      id: "p1",
      newId: "b1",
    });
    const snapshot = structuredClone(state);
    apply(
      state,
      { type: "rotate", id: "b1", delta: 90 },
      { type: "move", id: "p3", toIndex: 0 },
      { type: "remove", id: "p2" },
      { type: "rotateAll", delta: -90 },
      { type: "undo" },
      { type: "reset" },
    );
    expect(state).toEqual(snapshot);
  });
});

describe("isDirty / summarizeEdits / toOrganizeOps / pageLabel", () => {
  it("detects rotation and order changes", () => {
    expect(
      isDirty(
        apply(createEditState(2), { type: "rotate", id: "p1", delta: 90 }),
      ),
    ).toBe(true);
    expect(
      isDirty(
        apply(createEditState(2), { type: "move", id: "p2", toIndex: 0 }),
      ),
    ).toBe(true);
    expect(
      isDirty(
        apply(
          createEditState(2),
          { type: "rotate", id: "p1", delta: 90 },
          { type: "rotate", id: "p1", delta: -90 },
        ),
      ),
    ).toBe(false);
  });

  it("summarizes totals, rotations and deletions", () => {
    const state = apply(
      createEditState(5),
      { type: "remove", id: "p2" },
      { type: "remove", id: "p4" },
      { type: "rotate", id: "p1", delta: 90 },
      { type: "insertBlankAfter", id: "p5", newId: "b1" },
    );
    expect(summarizeEdits(state)).toEqual({
      total: 4,
      original: 5,
      rotated: 1,
      deleted: 2,
    });
  });

  it("strips ids for the worker", () => {
    const state = apply(createEditState(2), {
      type: "insertBlankAfter",
      id: "p1",
      newId: "b1",
    });
    expect(toOrganizeOps(state.pages)).toEqual([
      { kind: "source", sourcePage: 1, rotationDelta: 0 },
      { kind: "blank", sizeFrom: 1, rotationDelta: 0 },
      { kind: "source", sourcePage: 2, rotationDelta: 0 },
    ]);
  });

  it("labels source and blank pages", () => {
    const state = apply(createEditState(2), {
      type: "insertBlankAfter",
      id: "p1",
      newId: "b1",
    });
    expect(pageLabel(state.pages[0], 0)).toBe("第 1 页");
    expect(pageLabel(state.pages[1], 1)).toBe("第 2 位的空白页");
  });
});
