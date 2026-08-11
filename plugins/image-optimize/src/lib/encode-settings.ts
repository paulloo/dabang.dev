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

export function validateTargetWidth(targetWidth: number): string | null {
  if (!isIntegerInRange(targetWidth, TARGET_WIDTH_RANGE)) {
    return `目标宽度必须是 ${TARGET_WIDTH_RANGE.min} 到 ${TARGET_WIDTH_RANGE.max} 之间的整数。`;
  }
  return null;
}

export function validateEncodeSettings(
  settings: WebpEncodeSettings,
): string | null {
  if (!isIntegerInRange(settings.quality, QUALITY_RANGE)) {
    return `图片质量必须是 ${QUALITY_RANGE.min} 到 ${QUALITY_RANGE.max} 之间的整数。`;
  }
  if (!isIntegerInRange(settings.method, METHOD_RANGE)) {
    return `压缩强度必须是 ${METHOD_RANGE.min} 到 ${METHOD_RANGE.max} 之间的整数。`;
  }
  return null;
}

/** Partial `WebPConfig` overlay; unset fields keep libwebp's defaults. */
export type WebpEncodeOptions = {
  quality: number;
  method: number;
  use_sharp_yuv: number;
};

export function toWebpOptions(
  settings: WebpEncodeSettings,
): WebpEncodeOptions {
  return {
    quality: settings.quality,
    method: settings.method,
    use_sharp_yuv: settings.useSharpYuv ? 1 : 0,
  };
}

export const METHOD_LABELS: Record<number, string> = {
  0: "最快",
  1: "很快",
  2: "较快",
  3: "偏快",
  4: "均衡",
  5: "偏小",
  6: "最小",
};
