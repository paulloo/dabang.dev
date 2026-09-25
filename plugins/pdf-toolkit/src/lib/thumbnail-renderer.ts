import { pdfError } from "./errors";
import { getDocument, type PDFDocumentProxy } from "pdfjs-dist";
import { PDFJS_ASSETS } from "../config";
import { encodeCanvas, toRenderError } from "./pdfjs-shared";
import { thumbnailScale } from "./thumbnail-size";

/**
 * @file 页面缩略图光栅化。与 `render-pages.ts` 相同，必须在主线程运行（理由见其文件头）。
 * 区别：缩略图需要对同一文件反复取页，所以文档由调用方长期持有，而不是每次渲染后销毁。
 */

const THUMBNAIL_QUALITY = 0.7;
const THUMBNAIL_MIMES = ["image/webp", "image/jpeg"] as const;

export type ThumbnailResult = {
  blob: Blob;
  /** 位图像素 */
  width: number;
  height: number;
  /** 页面可见尺寸（pt，已应用 /Rotate），供按真实比例预览水印与页码 */
  pageWidth: number;
  pageHeight: number;
};
export type OpenedPdf = {
  document: PDFDocumentProxy;
  destroy: () => Promise<void>;
};

export async function openPdfForThumbnails(file: File): Promise<OpenedPdf> {
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapPacked: true,
    ...PDFJS_ASSETS,
  });
  try {
    const document = await task.promise;
    return { document, destroy: () => task.destroy() };
  } catch (error) {
    await task.destroy();
    throw toRenderError(error);
  }
}

export async function renderThumbnail(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  signal: AbortSignal,
): Promise<ThumbnailResult> {
  const page = await pdf.getPage(pageNumber);
  const canvas = document.createElement("canvas");
  try {
    signal.throwIfAborted();
    const base = page.getViewport({ scale: 1 });
    // 不传 rotation：pdf.js 默认应用页面自身 /Rotate，编辑中的额外旋转由 CSS 叠加。
    const viewport = page.getViewport({
      scale: thumbnailScale(base.width, base.height, window.devicePixelRatio),
    });
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));

    const task = page.render({ canvas, viewport, background: "#ffffff" });
    const cancel = () => task.cancel();
    signal.addEventListener("abort", cancel, { once: true });
    try {
      await task.promise;
    } finally {
      signal.removeEventListener("abort", cancel);
    }
    signal.throwIfAborted();

    for (const mime of THUMBNAIL_MIMES) {
      const encoded = await encodeCanvas(canvas, mime, THUMBNAIL_QUALITY);
      if (encoded.ok)
        return {
          blob: encoded.blob,
          width: canvas.width,
          height: canvas.height,
          pageWidth: base.width,
          pageHeight: base.height,
        };
    }
    throw pdfError({ code: "thumbnailEncode" });
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    page.cleanup();
  }
}
