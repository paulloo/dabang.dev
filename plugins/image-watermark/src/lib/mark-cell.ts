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

/** Logo 单元格按短边宽度百分比缩放后的像素尺寸，保持 Logo 原始宽高比不变形。 */
export function logoCellSize(widthPct: number, canvas: Size, aspectRatio: number): Size {
  const width = resolveSizePx(widthPct, canvas);
  const height = Math.max(1, Math.round(width / aspectRatio));
  return { width, height };
}
