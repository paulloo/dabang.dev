/**
 * @file 快照式撤销栈。
 *
 * 区域列表是不可变结构，所以「一步」就是一个数组引用——不需要记录反向操作，
 * 也就不可能出现反向操作写错导致撤销后状态对不上的那类 bug。
 */

export type History<T> = {
  past: readonly T[];
  present: T;
  future: readonly T[];
};

export const HISTORY_LIMIT = 50;

export function initHistory<T>(present: T): History<T> {
  return { past: [], present, future: [] };
}

export function pushHistory<T>(history: History<T>, present: T): History<T> {
  // 引用相同说明什么都没变。拖拽结束时组件常会再提交一次当前值。
  if (history.present === present) return history;

  const past = [...history.past, history.present];
  return {
    past: past.length > HISTORY_LIMIT ? past.slice(past.length - HISTORY_LIMIT) : past,
    present,
    // 一旦在撤销之后产生新操作，原来的「未来」就不再可达。
    future: [],
  };
}

export function canUndo<T>(history: History<T>): boolean {
  return history.past.length > 0;
}

export function canRedo<T>(history: History<T>): boolean {
  return history.future.length > 0;
}

export function undo<T>(history: History<T>): History<T> {
  if (!canUndo(history)) return history;
  const present = history.past[history.past.length - 1];
  return {
    past: history.past.slice(0, -1),
    present,
    future: [history.present, ...history.future],
  };
}

export function redo<T>(history: History<T>): History<T> {
  if (!canRedo(history)) return history;
  return {
    past: [...history.past, history.present],
    present: history.future[0],
    future: history.future.slice(1),
  };
}
