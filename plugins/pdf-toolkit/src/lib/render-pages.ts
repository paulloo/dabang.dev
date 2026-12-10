import { pdfError } from "./errors";
import { getDocument } from "pdfjs-dist";
import { PDFJS_ASSETS, type PdfjsAssetUrls } from "../config";
import { encodeCanvas, toRenderError, yieldToEventLoop } from "./pdfjs-shared";
import {
  clampRenderScale,
  dpiToScale,
  resolveBackground,
  resolveQuality,
  type ImageFormat,
} from "./render-options";
import {
  planStitchLayout,
  type PageSizePt,
  type StitchDirection,
} from "./stitch-layout";

/**
 * @file PDF 页面光栅化。
 *
 * 光栅化跑在主线程，解析/解码由 pdf.js 自己的 worker 承担——这是 pdf.js 唯一完整
 * 支持的组合。把显示层整体搬进自建 Worker 看似更干净，实际不可行：v6 的
 * `DOMCanvasFactory` 依赖 `document.createElement`，而无 DOM 时回退的
 * `BaseFilterFactory` 会让所有滤镜返回 "none"，用到 soft mask / transfer function
 * 的 PDF 会**静默渲染错误**。主线程渲染换来的是完整保真度。
 *
 * 卡顿风险有限：主线程上 pdf.js 会用 requestAnimationFrame 把绘制切片调度，
 * 且每页之间本模块会主动让出事件循环。
 */

export type RenderedPage = {
  page: number;
  bytes: Uint8Array;
  width: number;
  height: number;
  /** 该页触发了像素上限，实际分辨率低于所选 DPI。 */
  clamped: boolean;
};

export type RenderRequest = {
  fileBytes: ArrayBuffer;
  /** 1-based，调用方需保证已在文档页数范围内。 */
  pages: readonly number[];
  dpi: number;
  format: ImageFormat;
  /** 0-1，PNG 忽略。 */
  quality: number;
  /** 仅 PNG/WebP 生效；JPEG 无 alpha 通道，一律白底。 */
  transparent: boolean;
  assets?: PdfjsAssetUrls;
  onProgress?: (done: number, total: number) => void;
};

async function canvasToBytes(
  canvas: HTMLCanvasElement,
  mime: string,
  quality: number | undefined,
): Promise<Uint8Array> {
  const encoded = await encodeCanvas(canvas, mime, quality);
  if (!encoded.ok) {
    throw pdfError({
      code:
        encoded.reason === "failed"
          ? "imageEncodeFailed"
          : "imageFormatUnsupported",
    });
  }
  return new Uint8Array(await encoded.blob.arrayBuffer());
}

export async function renderPdfPages(
  request: RenderRequest,
): Promise<RenderedPage[]> {
  const { format, pages, onProgress } = request;
  const assets = request.assets ?? PDFJS_ASSETS;
  const mime = (
    {
      png: "image/png",
      jpeg: "image/jpeg",
      webp: "image/webp",
    } as const
  )[format];
  const quality = resolveQuality(format, request.quality);
  const background = resolveBackground(format, request.transparent);
  const requestedScale = dpiToScale(request.dpi);

  // pdf.js 会接管并转移这段 buffer，调用方不能在之后复用它。
  const task = getDocument({
    data: request.fileBytes,
    cMapPacked: true,
    ...assets,
  });
  const outputs: RenderedPage[] = [];

  try {
    const pdf = await task.promise;
    for (const [index, pageNumber] of pages.entries()) {
      const page = await pdf.getPage(pageNumber);
      try {
        const base = page.getViewport({ scale: 1 });
        const fitted = clampRenderScale(
          base.width,
          base.height,
          requestedScale,
        );
        const viewport = page.getViewport({ scale: fitted.scale });

        const canvas = document.createElement("canvas");
        canvas.width = fitted.width;
        canvas.height = fitted.height;
        try {
          await page.render({ canvas, viewport, background }).promise;
          outputs.push({
            page: pageNumber,
            bytes: await canvasToBytes(canvas, mime, quality),
            width: canvas.width,
            height: canvas.height,
            clamped: fitted.clamped,
          });
        } finally {
          // 高 DPI 下每张位图上百 MB，必须立刻退还而不是等 GC。
          canvas.width = 0;
          canvas.height = 0;
        }
      } finally {
        page.cleanup();
      }
      onProgress?.(index + 1, pages.length);
      await yieldToEventLoop();
    }
  } catch (error) {
    throw toRenderError(error);
  } finally {
    // 同时销毁文档与 pdf.js worker，不给高 DPI 渲染留下的缓存位图任何驻留机会。
    await task.destroy();
  }

  return outputs;
}

export type StitchRenderRequest = RenderRequest & {
  direction: StitchDirection;
  gapPx: number;
  columns?: number;
  rows?: number | null;
};

export type StitchedImageResult = {
  bytes: Uint8Array;
  width: number;
  height: number;
  clamped: boolean;
};

/**
 * Renders selected PDF pages one at a time directly onto a single stitched canvas
 * (no intermediate PNG/JPEG re-encode roundtrips, frees each page canvas immediately).
 */
export async function renderStitchedPdfPages(
  request: StitchRenderRequest,
): Promise<StitchedImageResult> {
  const { format, pages, onProgress } = request;
  const assets = request.assets ?? PDFJS_ASSETS;
  const mime = (
    {
      png: "image/png",
      jpeg: "image/jpeg",
      webp: "image/webp",
    } as const
  )[format];
  const quality = resolveQuality(format, request.quality);
  const background = resolveBackground(format, request.transparent);

  const task = getDocument({
    data: request.fileBytes,
    cMapPacked: true,
    ...assets,
  });

  const composite = document.createElement("canvas");
  try {
    const pdf = await task.promise;

    // Pass 1: measure every page's native size so we can compute a single browser-safe layout.
    // Do not call `page.cleanup()` here — `getViewport` allocates no operator list or bitmaps.
    const sizes: PageSizePt[] = [];
    for (const pageNumber of pages) {
      const page = await pdf.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      sizes.push({ widthPt: base.width, heightPt: base.height });
    }

    const plan = planStitchLayout(sizes, {
      dpi: request.dpi,
      direction: request.direction,
      gapPx: request.gapPx,
      columns: request.columns,
      rows: request.rows,
    });

    const allowAlpha = background === "rgba(0,0,0,0)";
    composite.width = plan.width;
    composite.height = plan.height;
    // Force a CPU-backed 2D canvas (`willReadFrequently: true`) so large multi-page grids
    // never suffer GPU VRAM eviction or deferred drawImage races when releasing pageCanvas.
    const ctx = composite.getContext("2d", {
      alpha: allowAlpha,
      willReadFrequently: true,
    });
    if (!ctx) {
      throw pdfError({ code: "noCanvas" });
    }
    if (!allowAlpha) {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, composite.width, composite.height);
    }

    // Pass 2: render each page at its exact final scale, blit synchronously onto composite, free immediately.
    for (const [index, pageNumber] of pages.entries()) {
      const slot = plan.slots[index]!;
      const page = await pdf.getPage(pageNumber);
      try {
        const viewport = page.getViewport({ scale: slot.scale });
        const pageCanvas = document.createElement("canvas");
        pageCanvas.width = slot.width;
        pageCanvas.height = slot.height;
        const pageCtx = pageCanvas.getContext("2d", {
          alpha: allowAlpha,
          willReadFrequently: true,
        });
        if (!pageCtx) {
          throw pdfError({ code: "noCanvas" });
        }
        try {
          await page.render({
            canvas: pageCanvas,
            canvasContext: pageCtx,
            viewport,
            background,
          }).promise;
          if (!allowAlpha) {
            // Raw RGBA pixel transfer guarantees synchronous completion before freeing pageCanvas.
            const pixels = pageCtx.getImageData(0, 0, slot.width, slot.height);
            ctx.putImageData(pixels, slot.x, slot.y);
          } else {
            ctx.drawImage(
              pageCanvas,
              0,
              0,
              pageCanvas.width,
              pageCanvas.height,
              slot.x,
              slot.y,
              slot.width,
              slot.height,
            );
            // Flush deferred canvas operations before releasing pageCanvas backing memory.
            ctx.getImageData(slot.x, slot.y, 1, 1);
          }
        } finally {
          pageCanvas.width = 0;
          pageCanvas.height = 0;
        }
      } finally {
        page.cleanup();
      }
      onProgress?.(index + 1, pages.length);
      await yieldToEventLoop();
    }

    const bytes = await canvasToBytes(composite, mime, quality);
    return {
      bytes,
      width: plan.width,
      height: plan.height,
      clamped: plan.clamped,
    };
  } catch (error) {
    throw toRenderError(error);
  } finally {
    composite.width = 0;
    composite.height = 0;
    await task.destroy();
  }
}
