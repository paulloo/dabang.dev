/**
 * @file Target format definitions, validation bounds, and helpers shared by
 * the UI, preset schema, and Web Worker.
 *
 * Kept free of React and DOM APIs so the worker can import it directly.
 */

export const TARGET_FORMATS = ["png", "jpeg", "webp", "bmp", "ico"] as const;
export type TargetFormat = (typeof TARGET_FORMATS)[number];

export type TargetFormatSpec = {
  mime: string;
  extension: string;
  label: string;
  badge: string;
  supportsQuality: boolean;
  supportsAlpha: boolean;
};

export const TARGET_FORMAT_SPECS: Readonly<
  Record<TargetFormat, TargetFormatSpec>
> = {
  png: {
    mime: "image/png",
    extension: "png",
    label: "PNG",
    badge: "PNG",
    supportsQuality: false,
    supportsAlpha: true,
  },
  jpeg: {
    mime: "image/jpeg",
    extension: "jpg",
    label: "JPEG",
    badge: "JPEG",
    supportsQuality: true,
    supportsAlpha: false,
  },
  webp: {
    mime: "image/webp",
    extension: "webp",
    label: "WebP",
    badge: "WEBP",
    supportsQuality: true,
    supportsAlpha: true,
  },
  bmp: {
    mime: "image/bmp",
    extension: "bmp",
    label: "BMP",
    badge: "BMP",
    supportsQuality: false,
    supportsAlpha: false,
  },
  ico: {
    mime: "image/x-icon",
    extension: "ico",
    label: "ICO",
    badge: "ICO",
    supportsQuality: false,
    supportsAlpha: true,
  },
};

export const QUALITY_RANGE = { min: 1, max: 100 } as const;

/** 0 means keep source aspect ratio and fit within 256×256. */
export const ICO_SIZES = [0, 256, 128, 64, 48, 32, 16] as const;
export type IcoSize = (typeof ICO_SIZES)[number];

export const MAX_ICO_SIDE = 256;

export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export const BACKGROUND_SWATCHES = ["#ffffff", "#000000", "#f4f0e8"] as const;

export type ConvertSettings = {
  format: TargetFormat;
  quality: number;
  background: string;
  icoSize: IcoSize;
};

export type ConvertSettingsIssue =
  | "format"
  | "quality"
  | "background"
  | "icoSize";

export function isTargetFormat(value: string): value is TargetFormat {
  return (TARGET_FORMATS as readonly string[]).includes(value);
}

export function isIcoSize(value: number): value is IcoSize {
  return (ICO_SIZES as readonly number[]).includes(value);
}

export function validateConvertSettings(
  settings: ConvertSettings,
): ConvertSettingsIssue | null {
  if (!isTargetFormat(settings.format)) return "format";
  if (
    !Number.isInteger(settings.quality) ||
    settings.quality < QUALITY_RANGE.min ||
    settings.quality > QUALITY_RANGE.max
  ) {
    return "quality";
  }
  if (!HEX_COLOR_PATTERN.test(settings.background)) return "background";
  if (!isIcoSize(settings.icoSize)) return "icoSize";
  return null;
}

export type RgbColor = { r: number; g: number; b: number };

export function parseHexColor(hex: string): RgbColor {
  if (!HEX_COLOR_PATTERN.test(hex)) {
    return { r: 255, g: 255, b: 255 };
  }
  return {
    r: Number.parseInt(hex.slice(1, 3), 16),
    g: Number.parseInt(hex.slice(3, 5), 16),
    b: Number.parseInt(hex.slice(5, 7), 16),
  };
}

const MIME_LABELS: Readonly<Record<string, string>> = {
  "image/jpeg": "JPG",
  "image/png": "PNG",
  "image/webp": "WEBP",
  "image/gif": "GIF",
  "image/bmp": "BMP",
  "image/avif": "AVIF",
  "image/x-icon": "ICO",
  "image/vnd.microsoft.icon": "ICO",
};

const EXT_LABELS: Readonly<Record<string, string>> = {
  jpg: "JPG",
  jpeg: "JPG",
  png: "PNG",
  webp: "WEBP",
  gif: "GIF",
  bmp: "BMP",
  avif: "AVIF",
  ico: "ICO",
};

export function detectSourceFormatLabel(
  file: Pick<File, "name" | "type">,
): string {
  const fromMime = MIME_LABELS[file.type.toLowerCase()];
  if (fromMime) return fromMime;
  const dot = file.name.lastIndexOf(".");
  if (dot > 0 && dot < file.name.length - 1) {
    const ext = file.name.slice(dot + 1).toLowerCase();
    return EXT_LABELS[ext] ?? ext.toUpperCase();
  }
  return "IMG";
}
