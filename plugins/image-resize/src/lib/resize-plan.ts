/**
 * @file Pure resize planning, format resolution, and validation shared by
 * the UI, preset schema, and Web Worker.
 *
 * Kept free of React and DOM APIs so the worker can import it directly.
 */
import {
  IMAGE_FORMATS,
  MAX_IMAGE_SIDE,
  clampToPixelBudget,
  type ImageFormat,
} from "@repo/image-core/io";

export const RESIZE_MODES = ["exact", "side", "percent"] as const;
export type ResizeMode = (typeof RESIZE_MODES)[number];

export const FIT_MODES = ["inside", "cover", "pad", "stretch"] as const;
export type FitMode = (typeof FIT_MODES)[number];

export const SIDE_AXES = ["longest", "width", "height"] as const;
export type SideAxis = (typeof SIDE_AXES)[number];

export const SOURCE_FORMAT = "source" as const;
export const OUTPUT_FORMAT_CHOICES = [
  SOURCE_FORMAT,
  "png",
  "jpeg",
  "webp",
] as const;
export type OutputFormatChoice = (typeof OUTPUT_FORMAT_CHOICES)[number];

export const DIMENSION_RANGE = { min: 1, max: MAX_IMAGE_SIDE } as const;
export const PERCENT_RANGE = { min: 1, max: 400 } as const;
export const QUALITY_RANGE = { min: 1, max: 100 } as const;
export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export const BACKGROUND_SWATCHES = ["#ffffff", "#000000", "#f4f0e8"] as const;

export const PERCENT_PRESETS = [25, 50, 75, 150, 200] as const;

export type SizePreset = {
  id: string;
  width: number;
  height: number;
};

export const SIZE_PRESETS: readonly SizePreset[] = [
  { id: "square-1080", width: 1080, height: 1080 },
  { id: "portrait-3-4", width: 1080, height: 1440 },
  { id: "hd-16-9", width: 1920, height: 1080 },
  { id: "vertical-9-16", width: 1080, height: 1920 },
  { id: "og-1200", width: 1200, height: 630 },
  { id: "ecom-800", width: 800, height: 800 },
] as const;

export type ResizeSettings = {
  mode: ResizeMode;
  width: number;
  height: number;
  lockAspect: boolean;
  fit: FitMode;
  sideAxis: SideAxis;
  sideLength: number;
  percent: number;
  noUpscale: boolean;
  format: OutputFormatChoice;
  quality: number;
  background: string;
  transparentPad: boolean;
};

export type ResizeSettingsIssue =
  | "mode"
  | "width"
  | "height"
  | "fit"
  | "sideAxis"
  | "sideLength"
  | "percent"
  | "format"
  | "quality"
  | "background";

function isIntInRange(
  value: number,
  range: { min: number; max: number },
): boolean {
  return Number.isInteger(value) && value >= range.min && value <= range.max;
}

export function validateResizeSettings(
  settings: ResizeSettings,
): ResizeSettingsIssue | null {
  if (!(RESIZE_MODES as readonly string[]).includes(settings.mode)) {
    return "mode";
  }
  if (!isIntInRange(settings.width, DIMENSION_RANGE)) return "width";
  if (!isIntInRange(settings.height, DIMENSION_RANGE)) return "height";
  if (!(FIT_MODES as readonly string[]).includes(settings.fit)) return "fit";
  if (!(SIDE_AXES as readonly string[]).includes(settings.sideAxis)) {
    return "sideAxis";
  }
  if (!isIntInRange(settings.sideLength, DIMENSION_RANGE)) return "sideLength";
  if (!isIntInRange(settings.percent, PERCENT_RANGE)) return "percent";
  if (!(OUTPUT_FORMAT_CHOICES as readonly string[]).includes(settings.format)) {
    return "format";
  }
  if (!isIntInRange(settings.quality, QUALITY_RANGE)) return "quality";
  if (!HEX_COLOR_PATTERN.test(settings.background)) return "background";
  return null;
}

const MIME_TO_FORMAT: Readonly<Record<string, ImageFormat>> = {
  "image/png": "png",
  "image/jpeg": "jpeg",
  "image/webp": "webp",
};

const EXT_TO_FORMAT: Readonly<Record<string, ImageFormat>> = {
  png: "png",
  jpg: "jpeg",
  jpeg: "jpeg",
  webp: "webp",
};

/**
 * Resolves the actual encoded format for a specific input file.
 * When `choice` is `"source"`, matches JPEG/PNG/WebP by MIME or filename
 * extension and falls back to PNG (lossless + alpha) for other inputs.
 */
export function resolveOutputFormat(
  choice: OutputFormatChoice,
  mime: string,
  filename: string = "",
): ImageFormat {
  if (choice !== SOURCE_FORMAT) return choice;
  const byMime = MIME_TO_FORMAT[mime.toLowerCase()];
  if (byMime) return byMime;
  const dot = filename.lastIndexOf(".");
  if (dot > 0 && dot < filename.length - 1) {
    const ext = filename.slice(dot + 1).toLowerCase();
    const byExt = EXT_TO_FORMAT[ext];
    if (byExt) return byExt;
  }
  return "png";
}

export function formatSupportsQuality(format: ImageFormat): boolean {
  return IMAGE_FORMATS[format].supportsQuality;
}

export function formatSupportsAlpha(format: ImageFormat): boolean {
  return IMAGE_FORMATS[format].supportsAlpha;
}

/**
 * Computes the matching height (or width) when aspect ratio lock is active,
 * clamped into valid dimension bounds.
 */
export function scaleLinkedDimension(
  changedValue: number,
  referencePrimary: number,
  referenceSecondary: number,
): number {
  if (
    !Number.isFinite(changedValue) ||
    changedValue <= 0 ||
    referencePrimary <= 0 ||
    referenceSecondary <= 0
  ) {
    return Math.max(
      DIMENSION_RANGE.min,
      Math.min(DIMENSION_RANGE.max, Math.round(referenceSecondary || 1)),
    );
  }
  const computed = Math.round(
    (changedValue * referenceSecondary) / referencePrimary,
  );
  return Math.max(DIMENSION_RANGE.min, Math.min(DIMENSION_RANGE.max, computed));
}

export type ResizePlan = {
  canvasWidth: number;
  canvasHeight: number;
  srcX: number;
  srcY: number;
  srcWidth: number;
  srcHeight: number;
  dstX: number;
  dstY: number;
  dstWidth: number;
  dstHeight: number;
  clamped: boolean;
  hasPadding: boolean;
};

/**
 * Calculates exact source crop and destination draw coordinates for any
 * source image dimensions and resize settings.
 */
export function computeResizePlan(
  sourceWidth: number,
  sourceHeight: number,
  settings: ResizeSettings,
): ResizePlan {
  if (
    !Number.isFinite(sourceWidth) ||
    !Number.isFinite(sourceHeight) ||
    sourceWidth <= 0 ||
    sourceHeight <= 0
  ) {
    throw new Error("Invalid source dimensions for resize.");
  }

  if (settings.mode === "percent") {
    const rawWidth = Math.max(
      1,
      Math.round((sourceWidth * settings.percent) / 100),
    );
    const rawHeight = Math.max(
      1,
      Math.round((sourceHeight * settings.percent) / 100),
    );
    const fitted = clampToPixelBudget(rawWidth, rawHeight);
    return {
      canvasWidth: fitted.width,
      canvasHeight: fitted.height,
      srcX: 0,
      srcY: 0,
      srcWidth: sourceWidth,
      srcHeight: sourceHeight,
      dstX: 0,
      dstY: 0,
      dstWidth: fitted.width,
      dstHeight: fitted.height,
      clamped: fitted.clamped,
      hasPadding: false,
    };
  }

  if (settings.mode === "side") {
    const reference =
      settings.sideAxis === "width"
        ? sourceWidth
        : settings.sideAxis === "height"
          ? sourceHeight
          : Math.max(sourceWidth, sourceHeight);
    const rawScale = settings.sideLength / reference;
    const scale = settings.noUpscale && rawScale > 1 ? 1 : rawScale;
    const rawWidth = Math.max(1, Math.round(sourceWidth * scale));
    const rawHeight = Math.max(1, Math.round(sourceHeight * scale));
    const fitted = clampToPixelBudget(rawWidth, rawHeight);
    return {
      canvasWidth: fitted.width,
      canvasHeight: fitted.height,
      srcX: 0,
      srcY: 0,
      srcWidth: sourceWidth,
      srcHeight: sourceHeight,
      dstX: 0,
      dstY: 0,
      dstWidth: fitted.width,
      dstHeight: fitted.height,
      clamped: fitted.clamped,
      hasPadding: false,
    };
  }

  // Exact W×H mode
  if (settings.fit === "inside") {
    const rawScale = Math.min(
      settings.width / sourceWidth,
      settings.height / sourceHeight,
    );
    const scale = settings.noUpscale && rawScale > 1 ? 1 : rawScale;
    const rawWidth = Math.max(1, Math.round(sourceWidth * scale));
    const rawHeight = Math.max(1, Math.round(sourceHeight * scale));
    const fitted = clampToPixelBudget(rawWidth, rawHeight);
    return {
      canvasWidth: fitted.width,
      canvasHeight: fitted.height,
      srcX: 0,
      srcY: 0,
      srcWidth: sourceWidth,
      srcHeight: sourceHeight,
      dstX: 0,
      dstY: 0,
      dstWidth: fitted.width,
      dstHeight: fitted.height,
      clamped: fitted.clamped,
      hasPadding: false,
    };
  }

  const fitted = clampToPixelBudget(settings.width, settings.height);

  if (settings.fit === "stretch") {
    return {
      canvasWidth: fitted.width,
      canvasHeight: fitted.height,
      srcX: 0,
      srcY: 0,
      srcWidth: sourceWidth,
      srcHeight: sourceHeight,
      dstX: 0,
      dstY: 0,
      dstWidth: fitted.width,
      dstHeight: fitted.height,
      clamped: fitted.clamped,
      hasPadding: false,
    };
  }

  if (settings.fit === "cover") {
    const srcAspect = sourceWidth / sourceHeight;
    const dstAspect = fitted.width / fitted.height;
    let srcWidth = sourceWidth;
    let srcHeight = sourceHeight;
    let srcX = 0;
    let srcY = 0;

    if (srcAspect > dstAspect) {
      srcWidth = sourceHeight * dstAspect;
      srcX = (sourceWidth - srcWidth) / 2;
    } else if (srcAspect < dstAspect) {
      srcHeight = sourceWidth / dstAspect;
      srcY = (sourceHeight - srcHeight) / 2;
    }

    return {
      canvasWidth: fitted.width,
      canvasHeight: fitted.height,
      srcX,
      srcY,
      srcWidth,
      srcHeight,
      dstX: 0,
      dstY: 0,
      dstWidth: fitted.width,
      dstHeight: fitted.height,
      clamped: fitted.clamped,
      hasPadding: false,
    };
  }

  // Pad mode: exact target canvas with centered proportionally fitted image.
  const rawScale = Math.min(
    fitted.width / sourceWidth,
    fitted.height / sourceHeight,
  );
  const scale = settings.noUpscale && rawScale > 1 ? 1 : rawScale;
  const dstWidth = Math.max(
    1,
    Math.min(fitted.width, Math.round(sourceWidth * scale)),
  );
  const dstHeight = Math.max(
    1,
    Math.min(fitted.height, Math.round(sourceHeight * scale)),
  );
  const dstX = Math.floor((fitted.width - dstWidth) / 2);
  const dstY = Math.floor((fitted.height - dstHeight) / 2);

  return {
    canvasWidth: fitted.width,
    canvasHeight: fitted.height,
    srcX: 0,
    srcY: 0,
    srcWidth: sourceWidth,
    srcHeight: sourceHeight,
    dstX,
    dstY,
    dstWidth,
    dstHeight,
    clamped: fitted.clamped,
    hasPadding: dstWidth < fitted.width || dstHeight < fitted.height,
  };
}
