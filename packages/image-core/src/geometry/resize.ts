import type { Handle } from "./hit-test";
import { cleanFloat, clampRect, normalizeRect, type NormRect } from "./rect";

/** 归一化下的最小边长。低于此值下游的按块遍历会除零。 */
const MIN_SIDE = 0.002;

/** 各手柄影响哪几条边：1 表示该边跟随指针移动。 */
const EDGES: Record<Handle, { left: number; top: number; right: number; bottom: number }> = {
  nw: { left: 1, top: 1, right: 0, bottom: 0 },
  n:  { left: 0, top: 1, right: 0, bottom: 0 },
  ne: { left: 0, top: 1, right: 1, bottom: 0 },
  e:  { left: 0, top: 0, right: 1, bottom: 0 },
  se: { left: 0, top: 0, right: 1, bottom: 1 },
  s:  { left: 0, top: 0, right: 0, bottom: 1 },
  sw: { left: 1, top: 0, right: 0, bottom: 1 },
  w:  { left: 1, top: 0, right: 0, bottom: 0 },
};

/**
 * 按边而不是按角计算：把矩形拆成四条边，手柄决定哪几条边跟随指针。
 * 拖过对边时宽高变负，交给 `normalizeRect` 翻正——这正是「拖过头会翻转」的直觉行为。
 */
export function resizeRect(
  rect: NormRect,
  handle: Handle,
  dx: number,
  dy: number,
): NormRect {
  const edges = EDGES[handle];
  const left = rect.x + dx * edges.left;
  const top = rect.y + dy * edges.top;
  const right = rect.x + rect.width + dx * edges.right;
  const bottom = rect.y + rect.height + dy * edges.bottom;

  const flipped = normalizeRect({
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  });

  const clamped = clampRect(flipped);
  return {
    ...clamped,
    width: Math.max(MIN_SIDE, clamped.width),
    height: Math.max(MIN_SIDE, clamped.height),
  };
}

/** 平移：撞到边界时贴边，宽高不变——被裁小是缩放的语义，不是拖动的。 */
export function moveRect(rect: NormRect, dx: number, dy: number): NormRect {
  return {
    ...rect,
    x: cleanFloat(Math.min(Math.max(0, rect.x + dx), 1 - rect.width)),
    y: cleanFloat(Math.min(Math.max(0, rect.y + dy), 1 - rect.height)),
  };
}
