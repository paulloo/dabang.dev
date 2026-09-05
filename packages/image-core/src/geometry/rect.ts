/**
 * @file 归一化矩形几何。无 DOM、无 React，可在 worker 内直接使用。
 *
 * 区域坐标一律存 0..1 而非像素：预览跑在下采样的代理图上、导出跑全分辨率，
 * 存像素坐标的话预览里框住的位置在导出时必然错位。两端各自乘自己的尺寸才不会漂。
 */

export type Size = { width: number; height: number };
export type NormPoint = { x: number; y: number };
/** 归一化矩形，四个分量均在 0..1 */
export type NormRect = { x: number; y: number; width: number; height: number };
/** 像素矩形，四个分量均为整数 */
export type PixelRect = { x: number; y: number; width: number; height: number };

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function cleanFloat(value: number): number {
  // Round to 15 decimal places to eliminate floating-point errors
  return Math.round(value * 1e15) / 1e15;
}

/** 把拖拽产生的负宽高翻正。 */
export function normalizeRect(rect: NormRect): NormRect {
  const x = rect.width < 0 ? rect.x + rect.width : rect.x;
  const y = rect.height < 0 ? rect.y + rect.height : rect.y;
  return {
    x: cleanFloat(x),
    y: cleanFloat(y),
    width: Math.abs(rect.width),
    height: Math.abs(rect.height),
  };
}

/** 把矩形收进 0..1，必要时缩小宽高而不是平移。 */
export function clampRect(rect: NormRect): NormRect {
  const normalized = normalizeRect(rect);
  const x = clamp01(normalized.x);
  const y = clamp01(normalized.y);
  return {
    x,
    y,
    width: cleanFloat(Math.max(0, Math.min(normalized.width - (x - normalized.x), 1 - x))),
    height: cleanFloat(Math.max(0, Math.min(normalized.height - (y - normalized.y), 1 - y))),
  };
}

export function toPixelRect(rect: NormRect, size: Size): PixelRect {
  const safe = clampRect(rect);
  let x = Math.round(safe.x * size.width);
  let y = Math.round(safe.y * size.height);
  let width = Math.max(1, Math.round(safe.width * size.width));
  let height = Math.max(1, Math.round(safe.height * size.height));

  // 至少 1 像素，但不超出画布边界：调整位置而非宽高
  if (x + width > size.width) {
    x = Math.max(0, size.width - width);
  }
  if (y + height > size.height) {
    y = Math.max(0, size.height - height);
  }

  // 最终再次验证宽高在边界内
  width = Math.min(width, size.width - x);
  height = Math.min(height, size.height - y);

  return { x, y, width, height };
}

export function toNormRect(rect: PixelRect, size: Size): NormRect {
  return {
    x: rect.x / size.width,
    y: rect.y / size.height,
    width: rect.width / size.width,
    height: rect.height / size.height,
  };
}

/** 与画布求交，用于遮罩包围盒。 */
export function clipToCanvas(rect: PixelRect, size: Size): PixelRect {
  const x = Math.max(0, rect.x);
  const y = Math.max(0, rect.y);
  return {
    x,
    y,
    width: Math.max(0, Math.min(rect.x + rect.width, size.width) - x),
    height: Math.max(0, Math.min(rect.y + rect.height, size.height) - y),
  };
}

/** 由拖拽的起止点构造矩形，方向任意。 */
export function rectFromDrag(start: NormPoint, end: NormPoint): NormRect {
  return clampRect({
    x: start.x,
    y: start.y,
    width: cleanFloat(end.x - start.x),
    height: cleanFloat(end.y - start.y),
  });
}
