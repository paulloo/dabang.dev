import { IMAGE_CORE_ERRORS } from "@repo/image-core/io";
import type { AdjustSettings } from "./adjust-options";

/**
 * @file Preview proxy geometry.
 *
 * Live sliders cannot run against a 24-megapixel original, so the preview runs
 * on a downscaled proxy. That makes the scaling of the *filter parameters* a
 * correctness problem rather than a detail: a radius is measured in pixels, so
 * the same number means a different amount of blur at a different resolution.
 * Skip this and the preview lies about the export.
 */

export type ProxySize = {
  width: number;
  height: number;
  /** proxy / source. 1 when the image already fits. */
  ratio: number;
};

/** Fits an image inside `maxSide`, never upscaling. */
export function computeProxySize(
  width: number,
  height: number,
  maxSide: number,
): ProxySize {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new Error(IMAGE_CORE_ERRORS.invalidSize);
  }

  const longest = Math.max(width, height);
  if (longest <= maxSide) return { width, height, ratio: 1 };

  const ratio = maxSide / longest;
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
    ratio,
  };
}

/**
 * Converts a radius expressed in full-resolution pixels to the equivalent radius
 * on the proxy.
 *
 * Floored at a small positive value rather than zero: a heavy downscale can take
 * a modest radius below one pixel, and snapping that to zero would make the
 * preview show no blur at all while the export shows plenty.
 */
export function scaleSigmaToProxy(sigma: number, ratio: number): number {
  if (!(sigma > 0)) return 0;
  return Math.max(0.3, sigma * ratio);
}

/** Rewrites settings so they produce, on the proxy, what the user will get. */
export function settingsForProxy(
  settings: AdjustSettings,
  ratio: number,
): AdjustSettings {
  if (ratio >= 1) return settings;

  if (settings.mode === "blur") {
    return { ...settings, radius: scaleSigmaToProxy(settings.radius, ratio) };
  }
  return {
    ...settings,
    radius: scaleSigmaToProxy(settings.radius, ratio),
    // amount and threshold are resolution-independent: one is a multiplier, the
    // other a channel difference in 0-255. Only the radius is a length.
  };
}
