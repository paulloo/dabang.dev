/**
 * @file 相对量 → 像素几何。
 *
 * Task 2 里，水印的字号、Logo 宽度、位置偏移都存成**相对量**（百分比 / 归一化坐标），
 * 因为批量处理会把同一套参数用到尺寸悬殊的图片上：4000px 大图与 800px 截图共用一套
 * 绝对像素参数，视觉效果必然一大一小。本模块负责把这些相对量按每张图各自的尺寸
 * 解析成像素坐标，是插件验收标准第一条——「同一套参数在不同尺寸的图上视觉比例一致」
 * ——落地的地方。
 *
 * 保持不依赖 DOM / React：本模块最终会在 Web Worker 里被调用。
 */

import type { Size } from "@repo/image-core/geometry";
import type { Anchor } from "./watermark-settings";

export type Point = { x: number; y: number };

/**
 * 尺寸一律按**短边**解析。
 *
 * 按长边会让竖构图的水印偏小、横构图偏大；按面积开方在极端长条图上会失控。
 * 短边是「画面里最紧的那个方向」，按它解析的视觉比例最稳定。
 */
export function shortSide(size: Size): number {
  return Math.min(size.width, size.height);
}

/** 把短边百分比解析成像素，向下限制到至少 1 像素（0 像素的水印没有意义）。 */
export function resolveSizePx(pct: number, canvas: Size): number {
  return Math.max(1, Math.round((pct / 100) * shortSide(canvas)));
}

/** 各锚点在两个方向上的位置系数：0 贴起始边，0.5 居中，1 贴末端边。 */
const ANCHOR_AXES: Record<Anchor, { fx: 0 | 0.5 | 1; fy: 0 | 0.5 | 1 }> = {
  tl: { fx: 0, fy: 0 },
  tc: { fx: 0.5, fy: 0 },
  tr: { fx: 1, fy: 0 },
  ml: { fx: 0, fy: 0.5 },
  mc: { fx: 0.5, fy: 0.5 },
  mr: { fx: 1, fy: 0.5 },
  bl: { fx: 0, fy: 1 },
  bc: { fx: 0.5, fy: 1 },
  br: { fx: 1, fy: 1 },
};

/**
 * 正偏移**一律向图片内部收**，无论锚点在哪条边上。
 *
 * 贴右边的锚点如果正偏移往外跑，会直接把水印推出画布——和用户拖动
 * 「边距」滑块时的直觉完全相反。居中锚点没有「内部方向」，偏移不生效。
 */
function axisPosition(
  factor: number,
  span: number,
  markSpan: number,
  offsetPx: number,
): number {
  const base = (span - markSpan) * factor;
  const inward = factor === 1 ? -offsetPx : factor === 0 ? offsetPx : 0;
  return base + inward;
}

export function anchorPosition(
  anchor: Anchor,
  offsetXPct: number,
  offsetYPct: number,
  canvas: Size,
  mark: Size,
): Point {
  const { fx, fy } = ANCHOR_AXES[anchor];
  return {
    x: axisPosition(
      fx,
      canvas.width,
      mark.width,
      (offsetXPct / 100) * canvas.width,
    ),
    y: axisPosition(
      fy,
      canvas.height,
      mark.height,
      (offsetYPct / 100) * canvas.height,
    ),
  };
}

function clamp(value: number, max: number): number {
  return Math.min(Math.max(0, value), Math.max(0, max));
}

/**
 * 归一化坐标对准的是水印**中心**——拖拽水印时，手指按住的是水印本身，
 * 而不是它的左上角。贴边时把水印钳制回画布内，避免拖到边缘时被裁掉一半。
 */
export function freePosition(
  x: number,
  y: number,
  canvas: Size,
  mark: Size,
): Point {
  return {
    x: clamp(x * canvas.width - mark.width / 2, canvas.width - mark.width),
    y: clamp(y * canvas.height - mark.height / 2, canvas.height - mark.height),
  };
}
