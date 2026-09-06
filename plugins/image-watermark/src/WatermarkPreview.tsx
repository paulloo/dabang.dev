/**
 * @file 水印预览画布。
 *
 * 只负责显示 worker 渲染好的位图，不做任何绘制——绘制逻辑属于
 * `./lib/render.ts`，这里只 `putImageData`。free 模式下额外把指针拖拽换算成
 * 归一化坐标上报给父组件；anchor / tile 两种模式下位置分别由锚点、平铺规则
 * 决定，不存在单一坐标可拖，因此拖拽在这两种模式下完全不生效。
 */

import {
  useCallback,
  useEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from "react";
import type { Placement } from "./lib/watermark-settings";

export type WatermarkPreviewProps = {
  bitmap: ImageData | null;
  source: { width: number; height: number } | null;
  placement: Placement;
  statusMessage: string | null;
  onFreeMove: (x: number, y: number) => void;
};

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

// 指针坐标先减去容器左上角，再按容器**自身**渲染尺寸（而不是画布内部像素
// 分辨率）归一化——CSS 把画布缩小/放大显示时，坐标依然对得上。
function toNormPoint(
  clientX: number,
  clientY: number,
  container: HTMLElement,
): { x: number; y: number } {
  const rect = container.getBoundingClientRect();
  const width = rect.width || 1;
  const height = rect.height || 1;
  return {
    x: clamp01((clientX - rect.left) / width),
    y: clamp01((clientY - rect.top) / height),
  };
}

export function WatermarkPreview(props: WatermarkPreviewProps): ReactElement {
  const { bitmap, source, placement, statusMessage, onFreeMove } = props;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);
  const isFree = placement.mode === "free";

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !bitmap) return;
    if (canvas.width !== bitmap.width) canvas.width = bitmap.width;
    if (canvas.height !== bitmap.height) canvas.height = bitmap.height;
    canvas.getContext("2d")?.putImageData(bitmap, 0, 0);
  }, [bitmap]);

  const reportFreeMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!isFree) return;
      const { x, y } = toNormPoint(
        event.clientX,
        event.clientY,
        event.currentTarget,
      );
      onFreeMove(x, y);
    },
    [isFree, onFreeMove],
  );

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!isFree) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      draggingRef.current = true;
      reportFreeMove(event);
    },
    [isFree, reportFreeMove],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!draggingRef.current) return;
      reportFreeMove(event);
    },
    [reportFreeMove],
  );

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      reportFreeMove(event);
    },
    [reportFreeMove],
  );

  if (!source) {
    return (
      <div className="watermark-preview watermark-preview-empty">
        选择一张图片开始预览水印效果
      </div>
    );
  }

  return (
    <div
      className="watermark-preview"
      role="application"
      aria-label={isFree ? "水印预览，可拖拽调整位置" : "水印预览"}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <canvas
        ref={canvasRef}
        className="watermark-preview-canvas"
        width={source.width}
        height={source.height}
      />
      {statusMessage && (
        <div className="watermark-preview-status">{statusMessage}</div>
      )}
      {!statusMessage && isFree && (
        <span className="watermark-preview-hint">拖拽水印可调整位置</span>
      )}
    </div>
  );
}
