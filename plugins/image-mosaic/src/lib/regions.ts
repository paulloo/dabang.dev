/**
 * @file Region 数据模型：用户在预览图上画出的遮挡区域。
 *
 * 坐标存归一化值（0..1），理由同 `image-core/geometry`：预览跑在下采样的代理图上、
 * 导出跑全分辨率，存像素坐标会在导出时错位。
 *
 * `strength`（mosaic 的格子边长、blur 的 sigma）反而存全分辨率像素——它是一个长度，
 * 与 `image-watermark`、`image-adjust` 的 `settingsForProxy` 用同一套约定：全分辨率
 * 存值，代理图渲染时按 ratio 缩小。两种量纲不同，不能套用同一种归一化方式。
 */
import type { NormPoint, NormRect } from "@repo/image-core/geometry";

export type Effect = "mosaic" | "blur" | "solid";

export type Shape =
  | { kind: "rect"; rect: NormRect }
  | { kind: "stroke"; points: readonly NormPoint[]; radius: number };

export type Region = {
  id: string;
  shape: Shape;
  effect: Effect;
  /**
   * 全分辨率像素：mosaic 是格子边长，blur 是 sigma，solid 忽略。
   */
  strength: number;
  /** 仅 solid 使用，#rrggbb */
  color: string;
};

export const DEFAULT_COLOR = "#000000";

export const DEFAULT_STRENGTH: Readonly<Record<Effect, number>> = {
  mosaic: 16,
  blur: 12,
  solid: 0,
};

export const STRENGTH_RANGE: Readonly<Record<Effect, { min: number; max: number }>> = {
  mosaic: { min: 2, max: 120 },
  blur: { min: 1, max: 100 },
  solid: { min: 0, max: 0 },
};

export function createRegion(
  shape: Shape,
  effect: Effect = "mosaic",
  id: string = crypto.randomUUID(),
): Region {
  return { id, shape, effect, strength: DEFAULT_STRENGTH[effect], color: DEFAULT_COLOR };
}

export function addRegion(regions: readonly Region[], region: Region): Region[] {
  return [...regions, region];
}

export function updateRegion(
  regions: readonly Region[],
  id: string,
  patch: Partial<Omit<Region, "id">>,
): Region[] {
  return regions.map((region) => {
    if (region.id !== id) return region;
    // 换效果时强度单位也换了（格子边长 vs sigma），沿用旧值会得到荒谬的结果；
    // 但显式给出的 strength 必须优先于重置。
    const strength =
      patch.strength ??
      (patch.effect && patch.effect !== region.effect
        ? DEFAULT_STRENGTH[patch.effect]
        : region.strength);
    return { ...region, ...patch, strength };
  });
}

export function removeRegion(regions: readonly Region[], id: string): Region[] {
  return regions.filter((region) => region.id !== id);
}

/** 供 `hitTestRects` 使用。笔画（stroke）不参与画布命中，只能在列表里选中与删除。 */
export function rectEntries(
  regions: readonly Region[],
): { id: string; rect: NormRect }[] {
  return regions.flatMap((region) =>
    region.shape.kind === "rect" ? [{ id: region.id, rect: region.shape.rect }] : [],
  );
}
