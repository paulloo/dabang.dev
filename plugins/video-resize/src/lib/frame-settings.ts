import { getMessages } from "@repo/i18n";
import {
  ratioDimensions,
  scaleDimensions,
  toEven,
  type ConversionRequest,
  type CropRectangle,
  type QualityLevel,
  type SourceInfo,
} from "@repo/video-core";
import { resizeMessages } from "../messages";

export type Ratio = "9:16" | "1:1" | "16:9" | "4:3" | "3:4";
export type OutputChoice = "source" | "mp4" | "webm";

// Three mutually exclusive ways to express the size of the output frame.
// Framing (what part of the source ends up inside that frame) is decided by
// the canvas crop, not here — this module only ever sizes the box.
export type FrameSettings =
  | { mode: "ratio"; ratio: Ratio; shortSide: number }
  | {
      mode: "exact";
      width: number;
      height: number;
      lockAspect: boolean;
    }
  | { mode: "scale"; percent: number };

// Labels live in the plugin's message catalog, keyed by value.
export const RATIOS: readonly Ratio[] = ["9:16", "1:1", "16:9", "4:3", "3:4"];

// The number is the SHORT side, so one option means the same visual class in
// both portrait and landscape.
export const SHORT_SIDES: readonly number[] = [2160, 1440, 1080, 720, 480];

export const MIN_DIMENSION = 2;
export const MAX_DIMENSION = 7680;
export const MIN_PERCENT = 25;
export const MAX_PERCENT = 200;

// Resolved at call time (never at module load) so they follow the locale toggle.
function dimensionError(): string {
  return getMessages(resizeMessages).errors.dimension(
    MIN_DIMENSION,
    MAX_DIMENSION,
  );
}

function percentError(): string {
  return getMessages(resizeMessages).errors.percent(MIN_PERCENT, MAX_PERCENT);
}

function isValidDimension(value: number): boolean {
  return (
    Number.isInteger(value) &&
    value % 2 === 0 &&
    value >= MIN_DIMENSION &&
    value <= MAX_DIMENSION
  );
}

// The height `resolveFrame` would derive for `exact` mode with a locked
// aspect ratio — same formula, kept in one place so the validator and the
// resolver can never disagree about what "the derived height" is.
function deriveLockedHeight(width: number, source: SourceInfo): number {
  return toEven(Math.round((width * source.height) / source.width));
}

function lockedAspectHeightError(
  width: number,
  source: SourceInfo,
): string | null {
  const derivedHeight = deriveLockedHeight(width, source);
  if (isValidDimension(derivedHeight)) return null;
  return getMessages(resizeMessages).errors.lockedHeight(
    derivedHeight,
    MIN_DIMENSION,
    MAX_DIMENSION,
  );
}

// `source` is optional: callers that only need the format-independent checks
// (parity, percent range, shortSide range) can omit it. It is required to
// catch the one source-dependent case — `exact` mode with a locked aspect
// ratio, where the height is derived from the source's own dimensions and can
// land outside NFR-003's 2–7680 bound even though the entered width is valid.
export function frameSettingsError(
  settings: FrameSettings,
  source?: SourceInfo,
): string | null {
  if (settings.mode === "scale") {
    if (
      !Number.isFinite(settings.percent) ||
      settings.percent < MIN_PERCENT ||
      settings.percent > MAX_PERCENT
    ) {
      return percentError();
    }
    return null;
  }
  if (settings.mode === "exact") {
    if (!isValidDimension(settings.width)) return dimensionError();
    // While the aspect is locked the height field is derived, not entered —
    // but the derived value still needs to be validated, against the source
    // it's derived from.
    if (settings.lockAspect) {
      return source ? lockedAspectHeightError(settings.width, source) : null;
    }
    if (!isValidDimension(settings.height)) return dimensionError();
    return null;
  }
  if (!isValidDimension(settings.shortSide)) return dimensionError();
  return null;
}

export function resolveFrame(
  settings: FrameSettings,
  source: SourceInfo,
): { width: number; height: number } {
  if (settings.mode === "scale") {
    return scaleDimensions(source.width, source.height, settings.percent);
  }
  if (settings.mode === "ratio") {
    return ratioDimensions(settings.ratio, settings.shortSide);
  }
  const height = settings.lockAspect
    ? deriveLockedHeight(settings.width, source)
    : settings.height;
  return { width: settings.width, height };
}

export function toConversionRequest(
  settings: FrameSettings,
  output: OutputChoice,
  quality: QualityLevel,
  source: SourceInfo,
  crop?: CropRectangle,
): ConversionRequest {
  return {
    container: output,
    quality,
    // The crop already matches the frame's aspect ratio, so `fill` is exact.
    target: { ...resolveFrame(settings, source), fit: "fill" },
    ...(crop ? { crop } : {}),
  };
}
