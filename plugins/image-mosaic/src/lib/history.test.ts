import { describe, expect, it } from "vitest";
import {
  HISTORY_LIMIT,
  canRedo,
  canUndo,
  initHistory,
  pushHistory,
  redo,
  undo,
} from "./history";

describe("history", () => {
  it("初始状态不能撤销也不能重做", () => {
    const history = initHistory(["a"]);
    expect(canUndo(history)).toBe(false);
    expect(canRedo(history)).toBe(false);
  });

  it("push 后可撤销，撤销回到上一个状态", () => {
    const history = pushHistory(initHistory("a"), "b");
    expect(canUndo(history)).toBe(true);
    expect(undo(history).present).toBe("a");
  });

  it("撤销后可重做，重做回到撤销前", () => {
    const undone = undo(pushHistory(initHistory("a"), "b"));
    expect(canRedo(undone)).toBe(true);
    expect(redo(undone).present).toBe("b");
  });

  it("撤销后再 push 会清空重做栈——分叉的未来不该还留着", () => {
    const undone = undo(pushHistory(initHistory("a"), "b"));
    const forked = pushHistory(undone, "c");
    expect(canRedo(forked)).toBe(false);
    expect(forked.present).toBe("c");
  });

  it("超出上限时丢弃最旧的一步", () => {
    let history = initHistory(0);
    for (let step = 1; step <= HISTORY_LIMIT + 10; step += 1) {
      history = pushHistory(history, step);
    }
    expect(history.past.length).toBe(HISTORY_LIMIT);
  });

  it("在无可撤销时 undo 是空操作", () => {
    const history = initHistory("a");
    expect(undo(history)).toEqual(history);
  });

  it("在无可重做时 redo 是空操作", () => {
    const history = initHistory("a");
    expect(redo(history)).toEqual(history);
  });

  it("push 相同的引用不产生新的一步——拖拽结束时的重复提交很常见", () => {
    const value = ["a"];
    const history = pushHistory(initHistory(value), value);
    expect(canUndo(history)).toBe(false);
  });
});
