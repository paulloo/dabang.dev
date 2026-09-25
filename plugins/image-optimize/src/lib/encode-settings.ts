/**
 * @file Output settings shared by the UI, the worker protocol and libwebp.
 *
 * Encoding is done by libwebp (`@jsquash/webp`), whose knobs are the fields of
 * its C `WebPConfig` struct. This module owns the small subset we expose plus
 * the mapping onto those snake_case field names, so the UI never has to know
 * about them and the bounds live in exactly one place.
 */

export const TARGET_WIDTH_RANGE = { min: 1, max: 8192 } as const;
export const QUALITY_RANGE = { min: 1, max: 100 } as const;
/** libwebp's `method`: 0 is fastest/largest, 6 is slowest/smallest. */
export const METHOD_RANGE = { min: 0, max: 6 } as const;

export type WebpEncodeSettings = {
  quality: number;
  method: number;
  useSharpYuv: boolean;
};

export const DEFAULT_ENCODE_SETTINGS: WebpEncodeSettings = {
  quality: 82,
  // libwebp's own default. 4 is the knee of the size/time curve; 6 buys a few
  // percent at roughly double the encode time.
  method: 4,
  // Off by default to match libwebp. Worth turning on for saturated reds and
  // fine coloured edges, where plain 4:2:0 downsampling bleeds.
  useSharpYuv: false,
};

function isIntegerInRange(
  value: number,
  range: { min: number; max: number },
): boolean {
  return Number.isInteger(value) && value >= range.min && value <= range.max;
}

/**
 * Which setting is out of range. Returned as a code rather than text because
 * the worker validates too, and workers can't see the user's locale.
 */
export type SettingsIssue = "targetWidth" | "quality" | "method";

export const SETTINGS_RANGES: Readonly<
  Record<SettingsIssue, { min: number; max: number }>
> = {
  targetWidth: TARGET_WIDTH_RANGE,
  quality: QUALITY_RANGE,
  method: METHOD_RANGE,
};

export function validateTargetWidth(targetWidth: number): SettingsIssue | null {
  return isIntegerInRange(targetWidth, TARGET_WIDTH_RANGE)
    ? null
    : "targetWidth";
}

export function validateEncodeSettings(
  settings: WebpEncodeSettings,
): SettingsIssue | null {
  if (!isIntegerInRange(settings.quality, QUALITY_RANGE)) return "quality";
  if (!isIntegerInRange(settings.method, METHOD_RANGE)) return "method";
  return null;
}

/** Partial `WebPConfig` overlay; unset fields keep libwebp's defaults. */
export type WebpEncodeOptions = {
  quality: number;
  method: number;
  use_sharp_yuv: number;
};

export function toWebpOptions(settings: WebpEncodeSettings): WebpEncodeOptions {
  return {
    quality: settings.quality,
    method: settings.method,
    use_sharp_yuv: settings.useSharpYuv ? 1 : 0,
  };
}
