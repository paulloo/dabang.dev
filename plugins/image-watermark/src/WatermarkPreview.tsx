/**
 * @file 水印预览画布。
 *
 * 只负责显示 worker 渲染好的位图，不做任何绘制——绘制逻辑属于
 * `@repo/watermark-core` 的 `src/lib/render.ts`，这里只 `putImageData`。free 模式下额外把指针拖拽换算成
 * 归一化坐标上报给父组件；anchor / tile 两种模式下位置分别由锚点、平铺规则
 * 决定，不存在单一坐标可拖，因此拖拽在这两种模式下完全不生效。
 */

import {
  useCallback,
  useEffect,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from "react";
import { useMessages } from "@repo/i18n";
import type { Placement } from "@repo/watermark-core/render";
import { imageWatermarkMessages } from "./messages";

export type WatermarkPreviewProps = {
  bitmap: ImageData | null;
  source: { width: number; height: number } | null;
  placement: Placement;
  statusMessage: string | null;
  onFreeMove: (x: number, y: number) => void;
};

// 与 CropCanvas 的 KEYBOARD_PAN_STEP 同思路：每次方向键移动画布的一小截，
// 数值大到看得见效果、小到不会一下子把水印甩出画面。
const KEYBOARD_NUDGE_STEP = 0.02;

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
  const m = useMessages(imageWatermarkMessages).preview;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!bitmap) {
      // 没有新位图了（比如切到下一张还没渲染完）——清空画布,不然用户看到的
      // 是上一张图的水印残影,却以为那就是当前效果。
      canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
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

  // role="application" 把全部键盘语义都交给了这个组件,所以拖拽的等价键盘
  // 操作必须真的存在——否则辅助技术用户拿到的是一个自称能响应键盘、实际
  // 什么都不做的黑箱。方向键按 free 模式当前坐标微调,anchor / tile 模式
  // 下位置不是单点、没有「微调」的意义,原样忽略。
  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (placement.mode !== "free") return;
      let dx = 0;
      let dy = 0;
      if (event.key === "ArrowLeft") dx = -KEYBOARD_NUDGE_STEP;
      else if (event.key === "ArrowRight") dx = KEYBOARD_NUDGE_STEP;
      else if (event.key === "ArrowUp") dy = -KEYBOARD_NUDGE_STEP;
      else if (event.key === "ArrowDown") dy = KEYBOARD_NUDGE_STEP;
      else return;
      event.preventDefault();
      onFreeMove(clamp01(placement.x + dx), clamp01(placement.y + dy));
    },
    [placement, onFreeMove],
  );

  if (!source) {
    return (
      <div className="watermark-preview watermark-preview-empty">{m.empty}</div>
    );
  }

  return (
    <div
      className="watermark-preview"
      role="application"
      aria-label={isFree ? m.freeAria : m.aria}
      tabIndex={isFree ? 0 : -1}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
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
        <span className="watermark-preview-hint">{m.freeHint}</span>
      )}
    </div>
  );
}
