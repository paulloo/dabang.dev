/**
 * @file 水印参数。
 *
 * 所有几何量都是**相对量**：字号与 Logo 宽度是图片短边的百分比，位置偏移是宽高的
 * 百分比。批量处理时同一套参数会落到尺寸悬殊的图上，存绝对像素会让 4000px 的图上
 * 水印小得像蚊子、800px 的图上盖满半张。
 */

export const ANCHORS = [
  "tl",
  "tc",
  "tr",
  "ml",
  "mc",
  "mr",
  "bl",
  "bc",
  "br",
] as const;
export type Anchor = (typeof ANCHORS)[number];

export type Placement =
  | { mode: "anchor"; anchor: Anchor; offsetX: number; offsetY: number }
  | { mode: "free"; x: number; y: number }
  | {
      mode: "tile";
      angle: number;
      gapX: number;
      gapY: number;
      stagger: boolean;
    };

export type Outline = "none" | "stroke" | "shadow";
const OUTLINES: readonly Outline[] = ["none", "stroke", "shadow"];

export type Source =
  | {
      kind: "text";
      text: string;
      /** 图片短边的百分比 */
      sizePct: number;
      color: string;
      weight: number;
      outline: Outline;
    }
  | {
      kind: "logo";
      /** 图片短边的百分比 */
      widthPct: number;
    };

export type WatermarkSettings = {
  source: Source;
  placement: Placement;
  opacity: number;
  /** 度。tile 模式下由 placement.angle 接管 */
  rotation: number;
};

// 本模块要能进 Worker，不能依赖界面语言，所以默认文字固定为英文；界面上需要
// 本地化的默认值请用 `@repo/watermark-core/controls` 的 `getDefaultSettings()`。
export const DEFAULT_WATERMARK_TEXT = "For verification only";

export const DEFAULT_SETTINGS: WatermarkSettings = {
  source: {
    kind: "text",
    text: DEFAULT_WATERMARK_TEXT,
    sizePct: 5,
    color: "#ffffff",
    weight: 600,
    // 默认开描边：白字落在白底上就是隐形的，而批量处理时用户无法逐张检查底色。
    outline: "stroke",
  },
  placement: { mode: "anchor", anchor: "br", offsetX: 3, offsetY: 3 },
  opacity: 0.6,
  rotation: 0,
};

const LIMITS = {
  sizePct: { min: 0.5, max: 40 },
  widthPct: { min: 1, max: 100 },
  offset: { min: -50, max: 50 },
  // 间距下限不是审美问题：0 会让平铺的循环步长为 0，直接死循环。
  gap: { min: 1, max: 200 },
  weight: { min: 100, max: 900 },
} as const;

function clampRange(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 把角度规约到 -180..180（含边界外的多圈值）。 */
function normalizeAngle(value: number): number {
  return ((((value + 180) % 360) + 360) % 360) - 180;
}

function clampSource(source: Source): Source {
  if (source.kind === "logo") {
    return {
      kind: "logo",
      widthPct: clampRange(
        source.widthPct,
        LIMITS.widthPct.min,
        LIMITS.widthPct.max,
      ),
    };
  }
  return {
    kind: "text",
    text: source.text,
    sizePct: clampRange(source.sizePct, LIMITS.sizePct.min, LIMITS.sizePct.max),
    color: source.color,
    weight: clampRange(source.weight, LIMITS.weight.min, LIMITS.weight.max),
    outline: source.outline,
  };
}

function clampPlacement(placement: Placement): Placement {
  if (placement.mode === "anchor") {
    return {
      mode: "anchor",
      anchor: placement.anchor,
      offsetX: clampRange(
        placement.offsetX,
        LIMITS.offset.min,
        LIMITS.offset.max,
      ),
      offsetY: clampRange(
        placement.offsetY,
        LIMITS.offset.min,
        LIMITS.offset.max,
      ),
    };
  }
  if (placement.mode === "free") {
    return {
      mode: "free",
      x: clampRange(placement.x, 0, 1),
      y: clampRange(placement.y, 0, 1),
    };
  }
  return {
    mode: "tile",
    angle: normalizeAngle(placement.angle),
    gapX: clampRange(placement.gapX, LIMITS.gap.min, LIMITS.gap.max),
    gapY: clampRange(placement.gapY, LIMITS.gap.min, LIMITS.gap.max),
    stagger: placement.stagger,
  };
}

/** 逐字段钳制到合法区间，返回新对象；不改动输入。 */
export function clampSettings(settings: WatermarkSettings): WatermarkSettings {
  return {
    source: clampSource(settings.source),
    placement: clampPlacement(settings.placement),
    opacity: clampRange(settings.opacity, 0, 1),
    rotation: normalizeAngle(settings.rotation),
  };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isValidOutline(value: unknown): value is Outline {
  return (
    typeof value === "string" && (OUTLINES as readonly string[]).includes(value)
  );
}

function isValidSource(value: unknown): value is Source {
  if (!isPlainObject(value)) return false;
  if (value.kind === "logo") {
    return isFiniteNumber(value.widthPct);
  }
  if (value.kind === "text") {
    return (
      typeof value.text === "string" &&
      isFiniteNumber(value.sizePct) &&
      typeof value.color === "string" &&
      isFiniteNumber(value.weight) &&
      isValidOutline(value.outline)
    );
  }
  return false;
}

function isValidAnchor(value: unknown): value is Anchor {
  return (
    typeof value === "string" && (ANCHORS as readonly string[]).includes(value)
  );
}

function isValidPlacement(value: unknown): value is Placement {
  if (!isPlainObject(value)) return false;
  if (value.mode === "anchor") {
    return (
      isValidAnchor(value.anchor) &&
      isFiniteNumber(value.offsetX) &&
      isFiniteNumber(value.offsetY)
    );
  }
  if (value.mode === "free") {
    return isFiniteNumber(value.x) && isFiniteNumber(value.y);
  }
  if (value.mode === "tile") {
    return (
      isFiniteNumber(value.angle) &&
      isFiniteNumber(value.gapX) &&
      isFiniteNumber(value.gapY) &&
      typeof value.stagger === "boolean"
    );
  }
  return false;
}

/** 手写结构校验（不引入 zod）：校验取值范围内的枚举、字段存在性与数值有限性。 */
export function isValidSettings(value: unknown): value is WatermarkSettings {
  if (!isPlainObject(value)) return false;
  return (
    isValidSource(value.source) &&
    isValidPlacement(value.placement) &&
    isFiniteNumber(value.opacity) &&
    isFiniteNumber(value.rotation)
  );
}
