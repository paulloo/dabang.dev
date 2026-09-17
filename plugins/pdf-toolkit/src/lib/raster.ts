import {
  drawWatermark,
  fontString,
  setLogoBitmap,
  type WatermarkSettings,
} from "@repo/watermark-core/render";
import type { RasterizedText, RasterizeText } from "./stamp-page-numbers";
import type { RasterizeOverlay } from "./stamp-watermark";
import { overlayPixelSize } from "./watermark-options";

/**
 * @file `OffscreenCanvas` 栅格化（spec 015 决策 1、2）。只在 Worker / 浏览器里运行，
 * 无法在 happy-dom 下测试；尺寸与编码之外的决策都在可测的纯函数里。
 */

const NO_CANVAS = "当前浏览器不支持离屏画布，无法添加水印。";
/** 页码文字栅格化倍率：打印放大后仍清晰。 */
const TEXT_SCALE = 4;
const PAGE_NUMBER_WEIGHT = 400;

function context2d(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(NO_CANVAS);
  return ctx;
}

async function toPng(canvas: OffscreenCanvas): Promise<Uint8Array> {
  const blob = await canvas.convertToBlob({ type: "image/png" });
  return new Uint8Array(await blob.arrayBuffer());
}

export function assertOffscreenCanvas(): void {
  if (typeof OffscreenCanvas === "undefined") throw new Error(NO_CANVAS);
}

/** 解码 Logo 并交给 watermark-core；`null` 释放上一张。 */
export async function prepareLogo(
  logo: { bytes: ArrayBuffer; type: string } | null,
): Promise<void> {
  if (!logo) {
    setLogoBitmap(null);
    return;
  }
  try {
    setLogoBitmap(
      await createImageBitmap(new Blob([logo.bytes], { type: logo.type })),
    );
  } catch (error) {
    throw new Error("无法读取 Logo 图片，请换一张 PNG 或 JPEG。", {
      cause: error,
    });
  }
}

export function createOverlayRasterizer(
  settings: WatermarkSettings,
): RasterizeOverlay {
  return async (visible) => {
    const { width, height } = overlayPixelSize(visible);
    const canvas = new OffscreenCanvas(width, height);
    // 画布保持透明，只画水印本身；drawWatermark 的几何量相对画布短边解析，
    // 所以与图片工具在同比例画布上的结果一致。
    drawWatermark(canvas, settings);
    return toPng(canvas);
  };
}

export const rasterizePageNumberText: RasterizeText = async (
  text,
  fontSize,
  color,
): Promise<RasterizedText> => {
  const font = fontString(fontSize * TEXT_SCALE, PAGE_NUMBER_WEIGHT);
  const measure = context2d(new OffscreenCanvas(1, 1));
  measure.font = font;
  const metrics = measure.measureText(text);
  const width = Math.max(1, Math.ceil(metrics.width));
  const height = Math.ceil(fontSize * TEXT_SCALE * 1.25);

  const canvas = new OffscreenCanvas(width, height);
  const ctx = context2d(canvas);
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.fillText(text, 0, height / 2);

  return {
    png: await toPng(canvas),
    width: width / TEXT_SCALE,
    height: height / TEXT_SCALE,
  };
};
