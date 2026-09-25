import type { WatermarkSettings } from "@repo/watermark-core/render";
import type { PdfError } from "./errors";
import type { Size } from "./visible-space";

/** 水印层分辨率：每 pt 2 px（144 DPI），最长边封顶（spec 015 PERF-002）。 */
export const OVERLAY_PX_PER_PT = 2;
export const OVERLAY_MAX_SIDE = 4096;

/**
 * PDF 没有可拖拽的预览，不提供自由定位；从图片工具存下的预设若是自由定位，
 * 落到居中锚点（spec 015 Non-Goals）。
 */
export function toPdfWatermarkSettings(
  settings: WatermarkSettings,
): WatermarkSettings {
  if (settings.placement.mode !== "free") return settings;
  return {
    ...settings,
    placement: { mode: "anchor", anchor: "mc", offsetX: 0, offsetY: 0 },
  };
}

export function validateWatermark(
  settings: WatermarkSettings,
  hasLogo: boolean,
): PdfError | null {
  const { source } = settings;
  if (source.kind === "text" && source.text.trim() === "")
    return { code: "watermarkTextRequired" };
  if (source.kind === "logo" && !hasLogo)
    return { code: "watermarkLogoRequired" };
  return null;
}

export function overlayPixelSize(visible: Size): Size {
  const scale = Math.min(
    OVERLAY_PX_PER_PT,
    OVERLAY_MAX_SIDE / Math.max(visible.width, visible.height),
  );
  return {
    width: Math.max(1, Math.round(visible.width * scale)),
    height: Math.max(1, Math.round(visible.height * scale)),
  };
}
