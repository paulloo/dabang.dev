import type { NumberPosition } from "./page-number-options";
import type { Size } from "./visible-space";

/**
 * 页码文本框在可见坐标系中的左下角。`text` 为文本框尺寸（pt），`margin` 为
 * 文本框到最近两条可见边的距离。
 */
export function pageNumberOrigin(
  position: NumberPosition,
  visible: Size,
  text: Size,
  margin: number,
): { u: number; v: number } {
  const column = position[1];
  const u =
    column === "l"
      ? margin
      : column === "r"
        ? visible.width - margin - text.width
        : (visible.width - text.width) / 2;
  const v =
    position[0] === "t" ? visible.height - margin - text.height : margin;
  return { u, v };
}
