import { IMAGE_CORE_ERRORS } from "./errors";

export type ImageFormat = "png" | "jpeg" | "webp";

export type FormatSpec = {
  mime: string;
  extension: string;
  label: string;
  supportsQuality: boolean;
  supportsAlpha: boolean;
};

export const IMAGE_FORMATS: Record<ImageFormat, FormatSpec> = {
  png: {
    mime: "image/png",
    extension: "png",
    label: "PNG",
    supportsQuality: false,
    supportsAlpha: true,
  },
  jpeg: {
    mime: "image/jpeg",
    extension: "jpg",
    label: "JPEG",
    supportsQuality: true,
    supportsAlpha: false,
  },
  webp: {
    mime: "image/webp",
    extension: "webp",
    label: "WebP",
    supportsQuality: true,
    supportsAlpha: true,
  },
};

export const DEFAULT_QUALITY = 0.9;

/**
 * RGBA is 4 bytes per pixel, so 30M pixels is already a 120MB bitmap. Past that
 * mobile Safari fails the OffscreenCanvas allocation outright — an uncatchable
 * crash, so the only defence is refusing to ask for it.
 */
export const MAX_IMAGE_PIXELS = 30_000_000;

/** Several browsers return a blank canvas past 16384px on a side. Leave margin. */
export const MAX_IMAGE_SIDE = 10_000;

/** PNG treats a quality argument as a lossy hint in some browsers — omit it. */
export function resolveQuality(
  format: ImageFormat,
  quality: number,
): number | undefined {
  if (!IMAGE_FORMATS[format].supportsQuality) return undefined;
  return Math.min(1, Math.max(0, quality));
}

/**
 * Backdrop to flatten onto. JPEG has no alpha channel, so transparent regions
 * would encode as black blocks — force white regardless of what was asked.
 */
export function resolveBackground(
  format: ImageFormat,
  transparent: boolean,
): string {
  const allowAlpha = IMAGE_FORMATS[format].supportsAlpha && transparent;
  return allowAlpha ? "rgba(0,0,0,0)" : "#ffffff";
}

export type FittedSize = {
  width: number;
  height: number;
  /** The budget bit, so callers can tell the user the output is smaller than asked. */
  clamped: boolean;
};

/**
 * Scales dimensions down until they fit both the pixel and the side budget.
 * Aspect ratio is never altered.
 */
export function clampToPixelBudget(
  width: number,
  height: number,
  maxPixels: number = MAX_IMAGE_PIXELS,
  maxSide: number = MAX_IMAGE_SIDE,
): FittedSize {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new Error(IMAGE_CORE_ERRORS.unreadableSize);
  }

  const bySide = maxSide / Math.max(width, height);
  const byArea = Math.sqrt(maxPixels / (width * height));
  const allowed = Math.min(bySide, byArea, 1);

  return {
    // Floor, not round: rounding each side independently can push the product
    // back over the budget, which would make it a suggestion rather than a cap.
    width: Math.max(1, Math.floor(width * allowed)),
    height: Math.max(1, Math.floor(height * allowed)),
    clamped: allowed < 1,
  };
}
