export type { Quarter } from "../protocol";

export const THUMBNAIL_LONG_SIDE = 240;
const MAX_THUMBNAIL_DPR = 2;
/** 未渲染前骨架框使用的宽高比（A4 竖版，宽 / 高）。 */
export const PLACEHOLDER_ASPECT = 1 / Math.SQRT2;

export function thumbnailScale(
  width: number,
  height: number,
  devicePixelRatio: number,
): number {
  const dpr = Math.min(Math.max(devicePixelRatio, 1), MAX_THUMBNAIL_DPR);
  return (THUMBNAIL_LONG_SIDE * dpr) / Math.max(width, height);
}
