import type { Quarter } from "../protocol";

/**
 * @file 「可见坐标 → 页面坐标」变换（spec 015 决策 3）。
 *
 * 阅读器把页面内容顺时针旋转 `/Rotate` 后显示。水印和页码要按用户**看到**的方向
 * 摆放，所以一律先在可见坐标系（原点左下、x 右、y 上、可见宽高）里算位置，再用
 * 这里的变换落回页面坐标。绘制时再逆时针旋转同样的角度，显示出来就是正的。
 */

export type Box = { x: number; y: number; width: number; height: number };
export type Size = { width: number; height: number };

/** pdf-lib `drawImage` / `drawText` 需要的放置点；`rotate` 为逆时针度数。 */
export type PagePlacement = { x: number; y: number; rotate: Quarter };

export function visibleSize(crop: Box, rotation: Quarter): Size {
  return rotation % 180 === 0
    ? { width: crop.width, height: crop.height }
    : { width: crop.height, height: crop.width };
}

/** 可见坐标中左下角为 `(u, v)` 的对象，在页面坐标中的放置点。 */
export function toPagePlacement(
  crop: Box,
  rotation: Quarter,
  u: number,
  v: number,
): PagePlacement {
  const { x, y, width, height } = crop;
  switch (rotation) {
    case 0:
      return { x: x + u, y: y + v, rotate: 0 };
    case 90:
      return { x: x + width - v, y: y + u, rotate: 90 };
    case 180:
      return { x: x + width - u, y: y + height - v, rotate: 180 };
    case 270:
      return { x: x + v, y: y + height - u, rotate: 270 };
  }
}
