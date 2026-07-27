import {
  ratioDimensions,
  scaleDimensions,
  toEven,
  type ConversionRequest,
  type FitMode,
  type QualityLevel,
  type SourceInfo,
} from "@repo/video-core";

export type Ratio = "9:16" | "1:1" | "16:9" | "4:3" | "3:4";
export type OutputChoice = "source" | "mp4" | "webm";

// Three mutually exclusive ways to express a target size. Modelled as a
// discriminated union so `scale` cannot carry a `fit` — equal-ratio scaling
// can never distort, and offering the choice would only confuse.
export type ResizeSettings =
  | { mode: "ratio"; ratio: Ratio; shortSide: number; fit: FitMode }
  | {
      mode: "exact";
      width: number;
      height: number;
      lockAspect: boolean;
      fit: FitMode;
    }
  | { mode: "scale"; percent: number };

export const RATIO_OPTIONS: ReadonlyArray<{ label: string; value: Ratio }> = [
  { label: "9:16 竖屏", value: "9:16" },
  { label: "1:1 方形", value: "1:1" },
  { label: "16:9 横屏", value: "16:9" },
  { label: "4:3 横屏", value: "4:3" },
  { label: "3:4 竖屏", value: "3:4" },
];

// The number is the SHORT side, so one option means the same visual class in
// both portrait and landscape.
export const SHORT_SIDE_OPTIONS: ReadonlyArray<{
  label: string;
  value: number;
}> = [
  { label: "2160（4K 级）", value: 2160 },
  { label: "1440", value: 1440 },
  { label: "1080", value: 1080 },
  { label: "720", value: 720 },
  { label: "480", value: 480 },
];

export const MIN_DIMENSION = 2;
export const MAX_DIMENSION = 7680;
export const MIN_PERCENT = 25;
export const MAX_PERCENT = 200;

const DIMENSION_ERROR = `宽高必须是 ${MIN_DIMENSION} 到 ${MAX_DIMENSION} 之间的偶数。`;
const PERCENT_ERROR = `缩放比例需在 ${MIN_PERCENT}% 到 ${MAX_PERCENT}% 之间。`;

function isValidDimension(value: number): boolean {
  return (
    Number.isInteger(value) &&
    value % 2 === 0 &&
    value >= MIN_DIMENSION &&
    value <= MAX_DIMENSION
  );
}

export function resizeSettingsError(settings: ResizeSettings): string | null {
  if (settings.mode === "scale") {
    if (
      !Number.isFinite(settings.percent) ||
      settings.percent < MIN_PERCENT ||
      settings.percent > MAX_PERCENT
    ) {
      return PERCENT_ERROR;
    }
    return null;
  }
  if (settings.mode === "exact") {
    if (!isValidDimension(settings.width)) return DIMENSION_ERROR;
    // While the aspect is locked the height field is derived, not entered.
    if (!settings.lockAspect && !isValidDimension(settings.height)) {
      return DIMENSION_ERROR;
    }
    return null;
  }
  if (!isValidDimension(settings.shortSide)) return DIMENSION_ERROR;
  return null;
}

export function resolveTarget(
  settings: ResizeSettings,
  source: SourceInfo,
): { width: number; height: number; fit: FitMode } {
  if (settings.mode === "scale") {
    // Equal-ratio scaling: the box already matches the source aspect, so `fill`
    // is exact and cheapest.
    return {
      ...scaleDimensions(source.width, source.height, settings.percent),
      fit: "fill",
    };
  }
  if (settings.mode === "ratio") {
    return {
      ...ratioDimensions(settings.ratio, settings.shortSide),
      fit: settings.fit,
    };
  }
  const height = settings.lockAspect
    ? toEven(Math.round((settings.width * source.height) / source.width))
    : settings.height;
  return { width: settings.width, height, fit: settings.fit };
}

export function toConversionRequest(
  settings: ResizeSettings,
  output: OutputChoice,
  quality: QualityLevel,
  source: SourceInfo,
): ConversionRequest {
  return {
    container: output,
    quality,
    target: resolveTarget(settings, source),
  };
}
