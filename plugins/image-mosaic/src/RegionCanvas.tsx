/**
 * @file 区域交互画布。
 *
 * 矩形用绝对定位的 DOM 元素渲染——天然可聚焦、可用键盘操作、可加 aria；
 * 笔画画在覆盖的 `<canvas>` 上。因此笔画不参与画布上的选中与拖动，只能在
 * 区域列表里选中、改效果、删除——这是刻意的简化，见下方 `.mosaic-brush-hint`。
 *
 * 坐标换算、命中测试、缩放全部来自 `@repo/image-core/geometry`（Task 16-17
 * 已建好并评审过）；本组件只留事件绑定与渲染，不重新实现任何几何逻辑。
 */
import {
  useCallback,
  useEffect,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from "react";
import {
  HANDLES,
  hitTestHandle,
  hitTestRects,
  moveRect,
  rectFromDrag,
  resizeRect,
  type Handle,
  type NormPoint,
  type NormRect,
} from "@repo/image-core/geometry";
import { useMessages } from "@repo/i18n";
import { rectEntries, type Region, type Shape } from "./lib/regions";
import { imageMosaicMessages } from "./messages";
import { scaleStrokeRadiusToProxy } from "./lib/regions-proxy";

export type MosaicTool = "select" | "rect" | "brush";

export type RegionCanvasProps = {
  previewBitmap: ImageData | null;
  /** 代理图尺寸——所有 canvas 都按它开，画布里的一切像素量都在这个空间里。 */
  source: { width: number; height: number } | null;
  regions: readonly Region[];
  selectedId: string | null;
  tool: MosaicTool;
  /** 全分辨率像素。落到 canvas 上描边前必须先乘 `ratio` 换算到代理图空间。 */
  brushRadius: number;
  /** 代理图 / 原图，见 protocol.ts 的 `LoadResult.ratio`。 */
  ratio: number;
  compareOriginal: boolean;
  originalBitmap: ImageData | null;
  onSelect: (id: string | null) => void;
  onCreate: (shape: Shape) => void;
  onChangeShape: (id: string, shape: Shape) => void;
  onDelete: (id: string) => void;
  /**
   * 一次「移动/缩放」变更彻底结束时触发一次——拖拽的抬指针，或键盘微调
   * 的单次按键。`onChangeShape` 在拖拽过程中每次 pointermove 都会调用，
   * 单独由它来判断"这算一步"会让调用方（外壳的撤销栈）没法把一次连续拖拽
   * 合并成一步。可选：不传时（如既有测试的桩）不影响创建/删除等其他手势。
   */
  onGestureEnd?: () => void;
};

type Gesture =
  | { kind: "create-rect"; start: NormPoint; current: NormPoint }
  | { kind: "move"; id: string; rect: NormRect; last: NormPoint }
  | {
      kind: "resize";
      id: string;
      rect: NormRect;
      handle: Handle;
      last: NormPoint;
    }
  | { kind: "brush"; points: NormPoint[] };

// 手柄命中容差：与 crop-resize-handle 的可视尺寸相当，太小在触屏上点不中。
const HANDLE_TOLERANCE_PX = 12;

function toNormPoint(
  event: { clientX: number; clientY: number },
  element: HTMLElement,
): NormPoint {
  const bounds = element.getBoundingClientRect();
  const width = bounds.width || 1;
  const height = bounds.height || 1;
  return {
    x: (event.clientX - bounds.left) / width,
    y: (event.clientY - bounds.top) / height,
  };
}

function findRegion(regions: readonly Region[], id: string): Region | null {
  return regions.find((region) => region.id === id) ?? null;
}

/** 只把当前该显示的位图 put 进底层 canvas；不做任何绘制决策。 */
function useBaseCanvas(
  canvasRef: React.RefObject<HTMLCanvasElement | null>,
  bitmap: ImageData | null,
): void {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!bitmap) {
      canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    if (canvas.width !== bitmap.width) canvas.width = bitmap.width;
    if (canvas.height !== bitmap.height) canvas.height = bitmap.height;
    canvas.getContext("2d")?.putImageData(bitmap, 0, 0);
  }, [canvasRef, bitmap]);
}

export function RegionCanvas(props: RegionCanvasProps): ReactElement {
  const m = useMessages(imageMosaicMessages).canvas;
  const {
    previewBitmap,
    source,
    regions,
    selectedId,
    tool,
    brushRadius,
    ratio,
    compareOriginal,
    originalBitmap,
    onSelect,
    onCreate,
    onChangeShape,
    onDelete,
    onGestureEnd,
  } = props;

  const canvasRef = useRef<HTMLDivElement>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement>(null);
  const brushCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewRectRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<Gesture | null>(null);

  // create-rect 手势只存在于 gestureRef(不触发重渲染),预览框改走直接写 DOM——
  // 与 CropCanvas 的 applyElementLayout 同一个理由:拖拽期间每次 pointermove
  // 都 setState 会把每一帧的渲染成本都摊给 React,直接写 style 更省。
  const applyPreviewRect = useCallback((rect: NormRect | null) => {
    const el = previewRectRef.current;
    if (!el) return;
    if (!rect) {
      el.style.display = "none";
      return;
    }
    el.style.display = "block";
    el.style.left = `${rect.x * 100}%`;
    el.style.top = `${rect.y * 100}%`;
    el.style.width = `${rect.width * 100}%`;
    el.style.height = `${rect.height * 100}%`;
  }, []);

  const displayedBitmap = compareOriginal ? originalBitmap : previewBitmap;
  useBaseCanvas(baseCanvasRef, displayedBitmap);

  // 笔画只需要实时预览手势中的那一条,手势结束(pointerup)后交回 onCreate,
  // 真正落地的描边由父组件重新渲染 regions 后走 previewBitmap——这里不保留
  // 历史笔画,只画当前手势。
  const drawBrushPreview = useCallback(
    (points: readonly NormPoint[]) => {
      const canvas = brushCanvasRef.current;
      if (!canvas || !source) return;
      if (canvas.width !== source.width) canvas.width = source.width;
      if (canvas.height !== source.height) canvas.height = source.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (points.length === 0) return;
      ctx.strokeStyle = "rgba(37, 99, 235, 0.6)";
      // canvas 是代理图尺寸，brushRadius 是全分辨率像素——不换算就会画出一条比真正
      // 落地的遮盖宽 1/ratio 倍的带子。用与提交路径同一个函数，两者不可能再分叉。
      ctx.lineWidth = scaleStrokeRadiusToProxy(brushRadius, ratio) * 2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      const first = points[0];
      ctx.moveTo(first.x * canvas.width, first.y * canvas.height);
      for (const point of points.slice(1)) {
        ctx.lineTo(point.x * canvas.width, point.y * canvas.height);
      }
      ctx.stroke();
    },
    [source, brushRadius, ratio],
  );

  const clearBrushPreview = useCallback(() => {
    const canvas = brushCanvasRef.current;
    canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
  }, []);

  const beginGesture = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const element = canvasRef.current;
      if (!element || !source) return;
      const point = toNormPoint(event, element);

      if (tool === "rect") {
        gestureRef.current = {
          kind: "create-rect",
          start: point,
          current: point,
        };
        applyPreviewRect(rectFromDrag(point, point));
      } else if (tool === "brush") {
        gestureRef.current = { kind: "brush", points: [point] };
        drawBrushPreview([point]);
      } else {
        const selected = selectedId ? findRegion(regions, selectedId) : null;
        const selectedRect =
          selected && selected.shape.kind === "rect"
            ? selected.shape.rect
            : null;
        const handle =
          selectedRect && selectedId
            ? hitTestHandle(point, selectedRect, source, HANDLE_TOLERANCE_PX)
            : null;
        if (handle && selectedRect && selectedId) {
          gestureRef.current = {
            kind: "resize",
            id: selectedId,
            rect: selectedRect,
            handle,
            last: point,
          };
        } else {
          const hitId = hitTestRects(point, rectEntries(regions));
          if (hitId) {
            const hitRegion = findRegion(regions, hitId);
            const hitRect =
              hitRegion && hitRegion.shape.kind === "rect"
                ? hitRegion.shape.rect
                : null;
            onSelect(hitId);
            if (hitRect) {
              gestureRef.current = {
                kind: "move",
                id: hitId,
                rect: hitRect,
                last: point,
              };
            }
          } else {
            onSelect(null);
            gestureRef.current = null;
            return;
          }
        }
      }
      element.setPointerCapture(event.pointerId);
    },
    [
      tool,
      source,
      selectedId,
      regions,
      onSelect,
      drawBrushPreview,
      applyPreviewRect,
    ],
  );

  const continueGesture = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const element = canvasRef.current;
      const gesture = gestureRef.current;
      if (!element || !gesture || !source) return;
      const point = toNormPoint(event, element);

      if (gesture.kind === "create-rect") {
        gestureRef.current = { ...gesture, current: point };
        applyPreviewRect(rectFromDrag(gesture.start, point));
      } else if (gesture.kind === "brush") {
        const points = [...gesture.points, point];
        gestureRef.current = { ...gesture, points };
        drawBrushPreview(points);
      } else if (gesture.kind === "move") {
        const dx = point.x - gesture.last.x;
        const dy = point.y - gesture.last.y;
        const rect = moveRect(gesture.rect, dx, dy);
        gestureRef.current = { ...gesture, rect, last: point };
        onChangeShape(gesture.id, { kind: "rect", rect });
      } else if (gesture.kind === "resize") {
        const dx = point.x - gesture.last.x;
        const dy = point.y - gesture.last.y;
        const rect = resizeRect(gesture.rect, gesture.handle, dx, dy);
        gestureRef.current = { ...gesture, rect, last: point };
        onChangeShape(gesture.id, { kind: "rect", rect });
      }
    },
    [source, drawBrushPreview, onChangeShape, applyPreviewRect],
  );

  const endGesture = useCallback(() => {
    const gesture = gestureRef.current;
    gestureRef.current = null;
    if (!gesture) return;

    if (gesture.kind === "create-rect") {
      applyPreviewRect(null);
      onCreate({
        kind: "rect",
        rect: rectFromDrag(gesture.start, gesture.current),
      });
    } else if (gesture.kind === "brush") {
      clearBrushPreview();
      onCreate({ kind: "stroke", points: gesture.points, radius: brushRadius });
    } else if (gesture.kind === "move" || gesture.kind === "resize") {
      // move/resize 期间 onChangeShape 已经调过很多次；这里只负责告诉外壳
      // "手势结束了,把这些中间帧合并成一步"。
      onGestureEnd?.();
    }
  }, [
    onCreate,
    brushRadius,
    clearBrushPreview,
    applyPreviewRect,
    onGestureEnd,
  ]);

  const handleKeyDown = useCallback(
    (id: string, event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (!source) return;
      const region = findRegion(regions, id);
      if (!region || region.shape.kind !== "rect") return;

      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        onDelete(id);
        return;
      }

      // 每次移动一个源像素——数值太大会让微调形同虚设。
      const step = 1 / source.width;
      let dx = 0;
      let dy = 0;
      if (event.key === "ArrowLeft") dx = -step;
      else if (event.key === "ArrowRight") dx = step;
      else if (event.key === "ArrowUp") dy = -step;
      else if (event.key === "ArrowDown") dy = step;
      else return;

      event.preventDefault();
      const rect = moveRect(region.shape.rect, dx, dy);
      onChangeShape(id, { kind: "rect", rect });
      // 键盘微调不经过 beginGesture/endGesture,每次按键都是独立、完整的一步——
      // 立刻结束这一步,而不是等一个永远不会来的指针事件。
      onGestureEnd?.();
    },
    [source, regions, onDelete, onChangeShape, onGestureEnd],
  );

  const handleHandlePointerDown = useCallback(
    (id: string, handle: Handle, event: ReactPointerEvent<HTMLSpanElement>) => {
      event.stopPropagation();
      const element = canvasRef.current;
      const region = findRegion(regions, id);
      if (!element || !source || !region || region.shape.kind !== "rect")
        return;
      const point = toNormPoint(event, element);
      gestureRef.current = {
        kind: "resize",
        id,
        rect: region.shape.rect,
        handle,
        last: point,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    [regions, source],
  );

  if (!source) {
    return <div className="mosaic-canvas mosaic-canvas-empty">{m.empty}</div>;
  }

  return (
    <div
      ref={canvasRef}
      className="mosaic-canvas"
      style={{ aspectRatio: `${source.width} / ${source.height}` }}
      onPointerDown={beginGesture}
      onPointerMove={continueGesture}
      onPointerUp={endGesture}
      onPointerCancel={endGesture}
    >
      <canvas
        ref={baseCanvasRef}
        className="mosaic-canvas-base"
        width={source.width}
        height={source.height}
      />
      <canvas
        ref={brushCanvasRef}
        className="mosaic-canvas-brush"
        width={source.width}
        height={source.height}
      />

      {regions.map((region) => {
        if (region.shape.kind !== "rect") return null;
        const rect = region.shape.rect;
        const isSelected = region.id === selectedId;
        return (
          <div
            key={region.id}
            className={`mosaic-rect${isSelected ? " is-selected" : ""}`}
            style={{
              left: `${rect.x * 100}%`,
              top: `${rect.y * 100}%`,
              width: `${rect.width * 100}%`,
              height: `${rect.height * 100}%`,
            }}
            tabIndex={0}
            role="button"
            aria-label={m.regionAria(m.effects[region.effect])}
            aria-pressed={isSelected}
            onKeyDown={(event) => handleKeyDown(region.id, event)}
          >
            {isSelected &&
              HANDLES.map((handle) => (
                // pointermove/up 故意不在这里再绑一次:指针捕获只改变事件的
                // target,不改变冒泡路径——这两个事件仍会冒泡到 .mosaic-canvas
                // 上已经绑定的 continueGesture / endGesture。重复绑同一个函数
                // 会让它们对同一个物理事件触发两次(实测已验证)。
                <span
                  key={handle}
                  className={`mosaic-handle is-${handle}`}
                  data-resize-handle={handle}
                  aria-hidden="true"
                  onPointerDown={(event) =>
                    handleHandlePointerDown(region.id, handle, event)
                  }
                />
              ))}
          </div>
        );
      })}

      <div
        ref={previewRectRef}
        className="mosaic-create-preview"
        aria-hidden="true"
        style={{ display: "none" }}
      />

      <span className="mosaic-brush-hint">{m.brushHint}</span>
    </div>
  );
}
