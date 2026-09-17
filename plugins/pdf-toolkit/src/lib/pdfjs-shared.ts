import {
  GlobalWorkerOptions,
  InvalidPDFException,
  PasswordException,
} from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { ENCRYPTED_ERROR, INVALID_ERROR } from "./pdf-load";

/**
 * @file pdf.js 主线程侧的共享设施：worker 地址、错误归一、canvas 编码。
 * `render-pages.ts`（导出图片）与 `thumbnail-renderer.ts`（缩略图）共用。
 * 依赖 DOM canvas，只能在主线程使用——原因见 `render-pages.ts` 文件头。
 */

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export function toRenderError(error: unknown): Error {
  if (error instanceof PasswordException)
    return new Error(ENCRYPTED_ERROR, { cause: error });
  if (error instanceof InvalidPDFException)
    return new Error(INVALID_ERROR, { cause: error });
  if (error instanceof Error) return error;
  return new Error("PDF 渲染失败，请重试。");
}

export type CanvasEncoding =
  | { ok: true; blob: Blob }
  | { ok: false; reason: "failed" | "unsupported" };

export async function encodeCanvas(
  canvas: HTMLCanvasElement,
  mime: string,
  quality: number | undefined,
): Promise<CanvasEncoding> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, mime, quality);
  });
  if (!blob) return { ok: false, reason: "failed" };
  // 编码器不认识 mime 时浏览器会静默回落到 PNG，导致扩展名与内容不符。
  if (blob.type && blob.type !== mime)
    return { ok: false, reason: "unsupported" };
  return { ok: true, blob };
}

/** 让出一帧，避免连续多页把主线程占满导致界面无响应。 */
export function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
