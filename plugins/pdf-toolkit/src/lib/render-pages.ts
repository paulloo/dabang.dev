import {
  GlobalWorkerOptions,
  InvalidPDFException,
  PasswordException,
  getDocument,
} from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { PDFJS_ASSETS, type PdfjsAssetUrls } from "../config";
import { ENCRYPTED_ERROR, INVALID_ERROR } from "./pdf-load";
import {
  clampRenderScale,
  dpiToScale,
  resolveBackground,
  resolveQuality,
  type ImageFormat,
} from "./render-options";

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

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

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

function toRenderError(error: unknown): Error {
  if (error instanceof PasswordException) {
    return new Error(ENCRYPTED_ERROR, { cause: error });
  }
  if (error instanceof InvalidPDFException) {
    return new Error(INVALID_ERROR, { cause: error });
  }
  if (error instanceof Error) return error;
  return new Error("PDF 渲染失败，请重试。");
}

async function canvasToBytes(
  canvas: HTMLCanvasElement,
  mime: string,
  quality: number | undefined,
): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, mime, quality);
  });
  if (!blob) throw new Error("图片编码失败，请换一种输出格式重试。");
  // 编码器不认识 mime 时浏览器会静默回落到 PNG，导致扩展名与内容不符。
  if (blob.type && blob.type !== mime) {
    throw new Error("当前浏览器不支持该输出格式，请改用 PNG 或 JPEG。");
  }
  return new Uint8Array(await blob.arrayBuffer());
}

/** 让出一帧，避免连续多页把主线程占满导致界面无响应。 */
function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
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
        const fitted = clampRenderScale(base.width, base.height, requestedScale);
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
