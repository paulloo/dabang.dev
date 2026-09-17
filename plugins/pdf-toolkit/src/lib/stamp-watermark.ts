import { degrees, type PDFImage } from "pdf-lib";
import { normalizeQuarter } from "./page-edits";
import { assertPageSelection } from "./page-guard";
import { loadPdf } from "./pdf-load";
import { toPagePlacement, visibleSize, type Size } from "./visible-space";

/**
 * @file 把水印层叠加到选中页上（spec 015 决策 1、3）。
 *
 * 水印层由调用方栅格化成透明 PNG（Worker 里是 `OffscreenCanvas` + watermark-core 的
 * `drawWatermark`）。这里只负责 pdf-lib 部分，因此可以注入假的栅格化函数，在
 * happy-dom 下用真实 pdf-lib 测试复用与旋转。
 */

/** 按页面可见尺寸（pt）绘制整页水印层，返回 PNG 字节。 */
export type RasterizeOverlay = (visible: Size) => Promise<Uint8Array>;

function sizeKey({ width, height }: Size): string {
  return `${Math.round(width * 100)}x${Math.round(height * 100)}`;
}

export async function stampWatermark(
  bytes: Uint8Array,
  pages: readonly number[],
  rasterize: RasterizeOverlay,
): Promise<Uint8Array> {
  const document = await loadPdf(bytes);
  assertPageSelection(pages, document.getPageCount());

  // 同一可见尺寸的页复用同一个嵌入图像：百页 A4 只多一张图的体积（PERF-001）。
  const images = new Map<string, Promise<PDFImage>>();
  const imageFor = (visible: Size): Promise<PDFImage> => {
    const key = sizeKey(visible);
    const cached = images.get(key);
    if (cached) return cached;
    const created = rasterize(visible).then((png) => document.embedPng(png));
    images.set(key, created);
    return created;
  };

  for (const pageNumber of [...new Set(pages)].sort((a, b) => a - b)) {
    const page = document.getPage(pageNumber - 1);
    const crop = page.getCropBox();
    const rotation = normalizeQuarter(page.getRotation().angle);
    const visible = visibleSize(crop, rotation);
    const image = await imageFor(visible);
    const placement = toPagePlacement(crop, rotation, 0, 0);
    page.drawImage(image, {
      x: placement.x,
      y: placement.y,
      width: visible.width,
      height: visible.height,
      rotate: degrees(placement.rotate),
    });
  }
  return document.save();
}
