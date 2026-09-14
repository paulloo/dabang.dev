import type { Effect, Region } from "./regions";

/**
 * @file 代理图几何。
 *
 * 预览跑在下采样的代理图上，导出跑全分辨率。**归一化的坐标不需要换算**（它与分辨率无关），
 * 但所有以像素为单位的量——马赛克格子边长、模糊 sigma、笔画半径——都必须按同一比例缩小，
 * 否则预览与导出会不一致。这是 `image-adjust/src/lib/preview.ts` 的 `scaleSigmaToProxy` /
 * `settingsForProxy` 的同构版本，下限约定（模糊 sigma 0.3）与其保持一致。
 */

/** 与 image-adjust 的 `scaleSigmaToProxy` 保持一致的下限。 */
const MIN_SIGMA = 0.3;

/** 笔画半径的下限，避免重度缩放后笔画细到不可见。 */
const MIN_STROKE_RADIUS = 0.5;

/**
 * 把一个全分辨率像素强度换算成代理图上等效的强度。
 *
 * - `solid` 与强度无关，原样返回。
 * - `mosaic` 是整数格子边长，四舍五入后下限 1px——0px 的格子等于完全没打码。
 * - `blur` 是 sigma，下限 0.3，与 `image-adjust` 的约定一致。
 */
export function scaleStrengthToProxy(
  strength: number,
  ratio: number,
  effect: Effect,
): number {
  if (effect === "solid") return strength;
  if (ratio >= 1) return strength;

  if (effect === "mosaic") {
    return Math.max(1, Math.round(strength * ratio));
  }
  return Math.max(MIN_SIGMA, strength * ratio);
}

/**
 * 把一个全分辨率的笔画半径换算成代理图上等效的半径。
 *
 * 独立导出是因为画布上的实时笔画预览也要用它：预览画在代理图尺寸的 canvas 上，
 * 若直接用全分辨率半径描边，画出来的带宽会是真正落地的 1/ratio 倍——用户涂一条，
 * 提交后只遮住其中一小条。这是隐私工具里最不能出的那种偏差，所以两处必须同源。
 */
export function scaleStrokeRadiusToProxy(radius: number, ratio: number): number {
  if (ratio >= 1) return radius;
  return Math.max(MIN_STROKE_RADIUS, radius * ratio);
}

/**
 * 把一组区域换算成代理图坐标系下的等效区域：`strength` 与笔画 `radius` 按 ratio 缩小，
 * 归一化坐标（`rect`、`points`）保持不变。
 */
export function regionsForProxy(regions: readonly Region[], ratio: number): Region[] {
  // 引用相等能让调用方省掉一次无谓的重渲染。
  if (ratio >= 1) return regions as Region[];

  return regions.map((region) => ({
    ...region,
    strength: scaleStrengthToProxy(region.strength, ratio, region.effect),
    shape:
      region.shape.kind === "stroke"
        ? { ...region.shape, radius: scaleStrokeRadiusToProxy(region.shape.radius, ratio) }
        : region.shape,
  }));
}
