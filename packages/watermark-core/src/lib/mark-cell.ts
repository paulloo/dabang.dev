/**
 * @file 水印单元格尺寸的纯计算部分。
 *
 * 单元格本身（文字排版度量、Logo 位图绘制）离不开真实 canvas，测不了；但
 * 「给定参数应该得到多大的单元格」这件事是纯算术，抽出来单独测。
 *
 * 不依赖 DOM / React：本模块最终会在 Web Worker 里被调用。
 */

import type { Size } from "@repo/image-core/geometry";
import { resolveSizePx } from "./layout";
import { shadowFor, strokeWidthFor } from "./text-layer";
import type { Outline } from "./watermark-settings";

/**
 * 描边 / 阴影会让墨迹溢出文字本身的度量框，绘制前必须预留这部分边距，
 * 否则描边或阴影的一侧会被单元格画布裁掉。
 */
export function outlinePadding(sizePx: number, outline: Outline): number {
  if (outline === "stroke") return Math.ceil(strokeWidthFor(sizePx));
  if (outline === "shadow") {
    const shadow = shadowFor(sizePx);
    return Math.ceil(shadow.blur + Math.max(shadow.offsetX, shadow.offsetY));
  }
  return 0;
}

/**
 * 文字单元格的高度。
 *
 * 优先用真实字形度量（`actualBoundingBoxAscent` + `actualBoundingBoxDescent`），
 * 但部分浏览器对某些输入（空字符串、纯 ASCII）会把这两个字段报成 0 或干脆不
 * 支持（`undefined`），那种情况必须退回按字号估算的行高，否则单元格会塌缩成
 * 一条线。用 `Math.max` 而不是「度量可用就整个替换」：度量可用时只会让格子
 * 更高，永远不会比字号估算更矮，因此不会在原本工作正常的浏览器上引入新的裁
 * 切——只会在度量比估算更高时（例如带下延部分的字符、高变音符号、emoji）
 * 补足原来会被裁掉的那部分。
 */
export function textCellHeight(
  sizePx: number,
  ascent: number,
  descent: number,
): number {
  const heuristic = sizePx * 1.2;
  const safeAscent = Number.isFinite(ascent) ? ascent : 0;
  const safeDescent = Number.isFinite(descent) ? descent : 0;
  return Math.max(1, Math.ceil(Math.max(heuristic, safeAscent + safeDescent)));
}

/** Logo 单元格按短边宽度百分比缩放后的像素尺寸，保持 Logo 原始宽高比不变形。 */
export function logoCellSize(
  widthPct: number,
  canvas: Size,
  aspectRatio: number,
): Size {
  const width = resolveSizePx(widthPct, canvas);
  const height = Math.max(1, Math.round(width / aspectRatio));
  return { width, height };
}
