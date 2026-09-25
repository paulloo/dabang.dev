import { useCallback, useEffect, useRef, useState } from "react";
import {
  createThumbnailQueue,
  type ThumbnailQueue,
} from "../lib/thumbnail-queue";
import type { OpenedPdf, ThumbnailResult } from "../lib/thumbnail-renderer";

export type ThumbnailState =
  | {
      status: "ready";
      url: string;
      /** 位图像素 */
      width: number;
      height: number;
      /** 页面可见尺寸（pt） */
      pageWidth: number;
      pageHeight: number;
    }
  | { status: "error" };

export type PageThumbnails = {
  thumbnails: ReadonlyMap<number, ThumbnailState>;
  /** pdf.js 无法打开该文档（pdf-lib 却能探测）时为 true，网格回退为纯页码。 */
  unavailable: boolean;
  /** 作为 ref 挂到带 `data-page` 的元素上。 */
  observe: (element: HTMLElement | null) => void | (() => void);
};

const NO_THUMBNAILS: ReadonlyMap<number, ThumbnailState> = new Map();

export const EMPTY_THUMBNAILS: PageThumbnails = {
  thumbnails: NO_THUMBNAILS,
  unavailable: false,
  observe: () => undefined,
};

/** 视口上下各预取一屏。 */
const ROOT_MARGIN = "100% 0px";

// 结果与产生它的 File 绑定：文件一换，旧结果自然失效，无需在 effect 里同步清空 state。
type Slot = {
  file: File;
  thumbnails: ReadonlyMap<number, ThumbnailState>;
  unavailable: boolean;
};

function pageOf(element: Element): number {
  return Number((element as HTMLElement).dataset.page);
}

export function usePageThumbnails(file: File | null): PageThumbnails {
  const [slot, setSlot] = useState<Slot | null>(null);
  const queueRef = useRef<ThumbnailQueue | null>(null);
  const pageCountRef = useRef(0);
  // 当前处于视口内的页。文件切换时元素不会重新触发 IntersectionObserver，必须靠它补发请求。
  const visibleRef = useRef(new Set<number>());
  const observerRef = useRef<IntersectionObserver | null>(null);

  useEffect(() => () => observerRef.current?.disconnect(), []);

  useEffect(() => {
    if (!file) return;
    // 在闭包里使用已收窄的本地常量，避免 TS 丢失对参数 file 的非空收窄。
    const target = file;

    let disposed = false;
    let opened: OpenedPdf | null = null;
    const urls: string[] = [];

    function update(
      change: (current: Slot) => Partial<Omit<Slot, "file">>,
    ): void {
      setSlot((previous) => {
        const base: Slot =
          previous?.file === target
            ? previous
            : { file: target, thumbnails: NO_THUMBNAILS, unavailable: false };
        return { ...base, ...change(base) };
      });
    }

    void (async () => {
      try {
        // pdf.js 只在真正需要缩略图时加载（spec PERF-005）。
        const { openPdfForThumbnails, renderThumbnail } =
          await import("../lib/thumbnail-renderer");
        const pdf = await openPdfForThumbnails(target);
        if (disposed) {
          await pdf.destroy();
          return;
        }
        opened = pdf;
        const pageCount = pdf.document.numPages;
        pageCountRef.current = pageCount;
        const queue = createThumbnailQueue<ThumbnailResult>({
          render: (page, signal) => renderThumbnail(pdf.document, page, signal),
          onDone: (page, result) => {
            const url = URL.createObjectURL(result.blob);
            urls.push(url);
            update((current) => ({
              thumbnails: new Map(current.thumbnails).set(page, {
                status: "ready",
                url,
                width: result.width,
                height: result.height,
                pageWidth: result.pageWidth,
                pageHeight: result.pageHeight,
              }),
            }));
          },
          onError: (page) =>
            update((current) => ({
              thumbnails: new Map(current.thumbnails).set(page, {
                status: "error",
              }),
            })),
        });
        queueRef.current = queue;
        for (const page of visibleRef.current) {
          if (page <= pageCount) queue.request(page, "visible");
        }
      } catch {
        // 打开失败不是致命错误：网格退回纯页码，导出走 pdf-lib 不受影响。
        if (!disposed) update(() => ({ unavailable: true }));
      }
    })();

    return () => {
      disposed = true;
      queueRef.current?.cancelAll();
      queueRef.current = null;
      pageCountRef.current = 0;
      for (const url of urls) URL.revokeObjectURL(url);
      void opened?.destroy();
    };
  }, [file]);

  // 只读 ref，身份恒定——PageCell / OrganizeCard 的 memo 依赖这一点。
  const observe = useCallback((element: HTMLElement | null) => {
    // ref 回调先于 effect 执行，observer 只能在这里惰性创建。
    if (!observerRef.current && typeof IntersectionObserver !== "undefined") {
      observerRef.current = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const page = pageOf(entry.target);
            if (!Number.isInteger(page)) continue;
            if (entry.isIntersecting) {
              visibleRef.current.add(page);
              if (page >= 1 && page <= pageCountRef.current) {
                queueRef.current?.request(page, "visible");
              }
            } else {
              visibleRef.current.delete(page);
              queueRef.current?.demote(page);
            }
          }
        },
        { rootMargin: ROOT_MARGIN },
      );
    }
    const observer = observerRef.current;
    if (!element || !observer) return;
    observer.observe(element);
    return () => {
      observer.unobserve(element);
      visibleRef.current.delete(pageOf(element));
    };
  }, []);

  const current = file && slot?.file === file ? slot : null;
  return {
    thumbnails: current?.thumbnails ?? NO_THUMBNAILS,
    unavailable: current?.unavailable ?? false,
    observe,
  };
}
