import { pdfError, type PdfError } from "./errors";
export type ImageFormat = "png" | "jpeg" | "webp";

/** PDF 用户空间固定 72pt/inch，pdf.js 的 scale=1 即 72 DPI。 */
const PDF_POINTS_PER_INCH = 72;

const MIN_DPI = 36;
const MAX_DPI = 600;

/**
 * 单页光栅化上限。RGBA 每像素 4 字节，3000 万像素已是 120MB 的位图，再往上很容易
 * 在移动端触发 OffscreenCanvas 分配失败——那是无法捕获的崩溃，只能提前压回。
 */
export const MAX_PAGE_PIXELS = 30_000_000;
/** 部分浏览器对单边超过 16384px 的 canvas 直接返回空白，留足余量。 */
export const MAX_PAGE_SIDE = 10_000;

export const DPI_PRESETS = [72, 150, 300] as const;
export const DEFAULT_DPI = 150;
export const DEFAULT_QUALITY = 0.9;

type FormatSpec = {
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

export function dpiToScale(dpi: number): number {
  return dpi / PDF_POINTS_PER_INCH;
}

export type DpiParse =
  | { ok: true; dpi: number }
  | { ok: false; error: PdfError };

export function validateDpi(input: string): DpiParse {
  const compact = input.trim();
  if (!compact) return { ok: false, error: { code: "dpiRequired" } };
  if (!/^\d+$/.test(compact))
    return { ok: false, error: { code: "dpiInteger" } };

  const dpi = Number(compact);
  if (dpi < MIN_DPI || dpi > MAX_DPI) {
    return {
      ok: false,
      error: { code: "dpiRange", min: MIN_DPI, max: MAX_DPI },
    };
  }
  return { ok: true, dpi };
}

export type RenderScale = {
  scale: number;
  width: number;
  height: number;
  /** 触发了上限，实际分辨率低于所选 DPI，需要告知用户。 */
  clamped: boolean;
};

/**
 * 把请求的缩放压回单页像素预算内。等比压缩，绝不改变宽高比。
 *
 * @param widthPt  页面宽（PDF 点）
 * @param heightPt 页面高（PDF 点）
 */
export function clampRenderScale(
  widthPt: number,
  heightPt: number,
  scale: number,
): RenderScale {
  if (
    !Number.isFinite(widthPt) ||
    !Number.isFinite(heightPt) ||
    widthPt <= 0 ||
    heightPt <= 0
  ) {
    throw pdfError({ code: "pageSizeUnreadable" });
  }

  const bySide = MAX_PAGE_SIDE / Math.max(widthPt, heightPt);
  const byArea = Math.sqrt(MAX_PAGE_PIXELS / (widthPt * heightPt));
  const allowed = Math.min(bySide, byArea);
  const clamped = scale > allowed;
  const effective = clamped ? allowed : scale;

  return {
    scale: effective,
    // 必须向下取整：两条边各自四舍五入会把乘积顶出 MAX_PAGE_PIXELS，那样预算就不是
    // 硬上限了。极端页面尺寸下 effective 可能小到取整为 0，canvas 不接受 0 边长。
    width: Math.max(1, Math.floor(widthPt * effective)),
    height: Math.max(1, Math.floor(heightPt * effective)),
    clamped,
  };
}

/** PNG 传 quality 会被部分浏览器当作有损参数，必须省略。 */
export function resolveQuality(
  format: ImageFormat,
  quality: number,
): number | undefined {
  if (!IMAGE_FORMATS[format].supportsQuality) return undefined;
  return Math.min(1, Math.max(0, quality));
}

/**
 * 交给 pdf.js 的画布底色。JPEG 没有 alpha 通道，透明区域会被编码成黑块，
 * 所以无论用户怎么选都强制白底。
 */
export function resolveBackground(
  format: ImageFormat,
  transparent: boolean,
): string {
  const allowAlpha = IMAGE_FORMATS[format].supportsAlpha && transparent;
  return allowAlpha ? "rgba(0,0,0,0)" : "#ffffff";
}
