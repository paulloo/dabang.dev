import { useMessages } from "@repo/i18n";
import { useEffect, useRef, useState } from "react";
import type {
  PageThumbnails,
  ThumbnailState,
} from "../hooks/use-page-thumbnails";
import { stampMessages } from "../modes/stamp-messages";

/** 预览画布的几何信息：像素尺寸，以及它对应的页面可见尺寸（pt）。 */
export type PreviewFrame = {
  width: number;
  height: number;
  pageWidth: number;
  pageHeight: number;
  pxPerPt: number;
};

export interface StampPreviewProps {
  page: number;
  thumbnail: ThumbnailState | undefined;
  observe: PageThumbnails["observe"];
  /** 在已画好缩略图的画布上叠加内容；参数变化时由调用方换一个新函数触发重绘。 */
  paint: (ctx: CanvasRenderingContext2D, frame: PreviewFrame) => void;
}

/**
 * 两个叠加模式（水印 / 页码）共用的预览：把缩略图画进 canvas，再交给 `paint`。
 * 同时把自己注册到缩略图观察器上，保证预览页即使在网格里滚出了视口也会被渲染。
 */
export function StampPreview({
  page,
  thumbnail,
  observe,
  paint,
}: StampPreviewProps) {
  const m = useMessages(stampMessages).preview;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const url = thumbnail?.status === "ready" ? thumbnail.url : null;

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    const next = new Image();
    next.onload = () => {
      if (!cancelled) setImage(next);
    };
    next.src = url;
    return () => {
      cancelled = true;
    };
  }, [url]);

  const ready = thumbnail?.status === "ready" && image?.src === url;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!ready || !canvas || !image || thumbnail?.status !== "ready") return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.width = thumbnail.width;
    canvas.height = thumbnail.height;
    ctx.drawImage(image, 0, 0);
    paint(ctx, {
      width: thumbnail.width,
      height: thumbnail.height,
      pageWidth: thumbnail.pageWidth,
      pageHeight: thumbnail.pageHeight,
      pxPerPt: thumbnail.width / thumbnail.pageWidth,
    });
  }, [ready, image, thumbnail, paint]);

  return (
    <figure className="pdf-stamp-preview" data-page={page} ref={observe}>
      {ready ? (
        <canvas ref={canvasRef} aria-label={m.aria(page)} />
      ) : (
        <span className="pdf-stamp-preview-empty">
          {thumbnail?.status === "error" ? m.failed : m.generating}
        </span>
      )}
      <figcaption>{m.caption(page)}</figcaption>
    </figure>
  );
}
