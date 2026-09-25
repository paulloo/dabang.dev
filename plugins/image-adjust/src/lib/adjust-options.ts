import type { SharpenParams } from "./sharpen";

export type Mode = "blur" | "sharpen";

/** Display order of the mode switch; labels live in the message catalog. */
export const MODES: readonly Mode[] = ["blur", "sharpen"];

export type Range = {
  min: number;
  max: number;
  step: number;
};

/**
 * Sigma in output pixels. Past ~100 the image is unrecognisable mush, so the
 * ceiling costs nothing and keeps the slider usable at the low end where people
 * actually work.
 */
export const BLUR_RADIUS: Range = { min: 0, max: 100, step: 0.5 };

/** Sharpen radii are small by nature: this mask is about local detail. */
export const SHARPEN_RADIUS: Range = { min: 0.5, max: 10, step: 0.1 };
export const SHARPEN_AMOUNT: Range = { min: 0, max: 3, step: 0.05 };
export const SHARPEN_THRESHOLD: Range = { min: 0, max: 255, step: 1 };

export const DEFAULT_BLUR_RADIUS = 8;

export const DEFAULT_SHARPEN: SharpenParams = {
  radius: 2,
  amount: 1,
  threshold: 4,
};

/**
 * Longest side of the preview proxy. Big enough to judge a blur honestly, small
 * enough that a slider drag re-renders well inside a frame budget.
 */
export const PREVIEW_MAX_SIDE = 1600;

export type AdjustSettings =
  | { mode: "blur"; radius: number }
  | ({ mode: "sharpen" } & SharpenParams);

export const DEFAULT_SETTINGS: AdjustSettings = {
  mode: "blur",
  radius: DEFAULT_BLUR_RADIUS,
};

/**
 * Which setting is out of range. A code rather than text: validation also runs
 * in the worker, which can't see the user's locale.
 */
export type SettingsField =
  | "blurRadius"
  | "sharpenRadius"
  | "sharpenAmount"
  | "threshold";

export const FIELD_RANGES: Readonly<Record<SettingsField, Range>> = {
  blurRadius: BLUR_RADIUS,
  sharpenRadius: SHARPEN_RADIUS,
  sharpenAmount: SHARPEN_AMOUNT,
  threshold: SHARPEN_THRESHOLD,
};

export type Validation = { ok: true } | { ok: false; field: SettingsField };

function within(value: number, range: Range): boolean {
  return Number.isFinite(value) && value >= range.min && value <= range.max;
}

export function clampToRange(value: number, range: Range): number {
  if (!Number.isFinite(value)) return range.min;
  return Math.min(range.max, Math.max(range.min, value));
}

/**
 * Guards the worker boundary. The sliders cannot produce out-of-range values,
 * but the worker is a separate context receiving structured-cloned data and
 * should not trust its input.
 */
export function validateSettings(settings: AdjustSettings): Validation {
  if (settings.mode === "blur") {
    if (!within(settings.radius, BLUR_RADIUS)) {
      return { ok: false, field: "blurRadius" };
    }
    return { ok: true };
  }

  if (!within(settings.radius, SHARPEN_RADIUS)) {
    return { ok: false, field: "sharpenRadius" };
  }
  if (!within(settings.amount, SHARPEN_AMOUNT)) {
    return { ok: false, field: "sharpenAmount" };
  }
  if (!within(settings.threshold, SHARPEN_THRESHOLD)) {
    return { ok: false, field: "threshold" };
  }
  return { ok: true };
}

/** True when the settings would leave the image untouched. */
export function isNoOp(settings: AdjustSettings): boolean {
  if (settings.mode === "blur") return settings.radius <= 0;
  return settings.amount <= 0 || settings.radius <= 0;
}
