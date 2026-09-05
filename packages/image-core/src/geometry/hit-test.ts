import type { NormPoint, NormRect, Size } from "./rect";

export type Handle = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";

export const HANDLES: readonly Handle[] = [
  "nw", "ne", "se", "sw", // 角在前：角上两条边都满足容差，先匹配到的应当是角
  "n", "e", "s", "w",
];

/** 各手柄相对矩形的位置，0 = 左/上，0.5 = 中，1 = 右/下 */
const HANDLE_ANCHORS: Record<Handle, { fx: number; fy: number }> = {
  nw: { fx: 0, fy: 0 },
  n: { fx: 0.5, fy: 0 },
  ne: { fx: 1, fy: 0 },
  e: { fx: 1, fy: 0.5 },
  se: { fx: 1, fy: 1 },
  s: { fx: 0.5, fy: 1 },
  sw: { fx: 0, fy: 1 },
  w: { fx: 0, fy: 0.5 },
};

/**
 * 容差以**像素**为单位而不是归一化单位：同样的 0.01 在 4000px 的图上是 40px、
 * 在 300px 的图上只有 3px，用归一化容差会让小图上的手柄几乎点不中。
 */
export function hitTestHandle(
  point: NormPoint,
  rect: NormRect,
  size: Size,
  tolerancePx: number,
): Handle | null {
  for (const handle of HANDLES) {
    const { fx, fy } = HANDLE_ANCHORS[handle];
    const dx = (point.x - (rect.x + rect.width * fx)) * size.width;
    const dy = (point.y - (rect.y + rect.height * fy)) * size.height;
    if (Math.abs(dx) <= tolerancePx && Math.abs(dy) <= tolerancePx) return handle;
  }
  return null;
}

/** 后来居上：列表末尾的区域画在最上层，点击也应当先命中它。 */
export function hitTestRects(
  point: NormPoint,
  entries: readonly { id: string; rect: NormRect }[],
): string | null {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const { id, rect } = entries[index];
    if (
      point.x >= rect.x &&
      point.x <= rect.x + rect.width &&
      point.y >= rect.y &&
      point.y <= rect.y + rect.height
    ) {
      return id;
    }
  }
  return null;
}
