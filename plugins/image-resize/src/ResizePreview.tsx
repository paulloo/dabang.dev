import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useMessages } from "@repo/i18n";
import {
  PREVIEW_HANDLES,
  applyKeyboardResizeNudge,
  applyPreviewDrag,
  computeDisplayScale,
  type DragStartSnapshot,
  type PreviewHandle,
} from "./lib/preview-drag";
import {
  SOURCE_FORMAT,
  computeResizePlan,
  formatSupportsAlpha,
  resolveOutputFormat,
  validateResizeSettings,
  type ResizeSettings,
} from "./lib/resize-plan";
import type { QueueItem } from "./lib/resize-batch";
import { imageResizeMessages } from "./messages";

export type ResizePreviewProps = {
  item: QueueItem;
  settings: ResizeSettings;
  onChangeSettings: (next: ResizeSettings) => void;
  onResetToSource: () => void;
};

type ActiveDrag = {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  snapshot: DragStartSnapshot;
};

const STAGE_PADDING = 56;
const DEFAULT_STAGE_SIZE = { width: 560, height: 340 };

export function ResizePreview({
  item,
  settings,
  onChangeSettings,
  onResetToSource,
}: ResizePreviewProps) {
  const m = useMessages(imageResizeMessages).preview;
  const stageRef = useRef<HTMLDivElement>(null);
  const activeDragRef = useRef<ActiveDrag | null>(null);
  const [stageSize, setStageSize] = useState(DEFAULT_STAGE_SIZE);
  const [draggingHandle, setDraggingHandle] = useState<PreviewHandle | null>(
    null,
  );
  const [lockedScale, setLockedScale] = useState<number | null>(null);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box && box.width > 0 && box.height > 0) {
        setStageSize({ width: box.width, height: box.height });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const dims = item.sourceDimensions;
  if (!dims) return null;

  const isSettingsValid = validateResizeSettings(settings) === null;
  const plan = isSettingsValid
    ? computeResizePlan(dims.width, dims.height, settings)
    : {
        canvasWidth: dims.width,
        canvasHeight: dims.height,
        srcX: 0,
        srcY: 0,
        srcWidth: dims.width,
        srcHeight: dims.height,
        dstX: 0,
        dstY: 0,
        dstWidth: dims.width,
        dstHeight: dims.height,
        clamped: false,
        hasPadding: false,
      };

  const innerW = Math.max(stageSize.width - STAGE_PADDING * 2, 120);
  const innerH = Math.max(stageSize.height - STAGE_PADDING * 2, 120);

  const naturalScale = computeDisplayScale(
    dims.width,
    dims.height,
    plan.canvasWidth,
    plan.canvasHeight,
    innerW,
    innerH,
  );
  const displayScale = lockedScale ?? naturalScale;

  const ghostW = Math.max(1, dims.width * displayScale);
  const ghostH = Math.max(1, dims.height * displayScale);
  const frameW = Math.max(12, plan.canvasWidth * displayScale);
  const frameH = Math.max(12, plan.canvasHeight * displayScale);

  const scalePercent = Math.round(
    ((plan.canvasWidth / dims.width + plan.canvasHeight / dims.height) / 2) *
      100,
  );

  const effectiveFormat = resolveOutputFormat(
    settings.format === SOURCE_FORMAT ? SOURCE_FORMAT : settings.format,
    item.file.type,
    item.file.name,
  );
  const supportsAlpha = formatSupportsAlpha(effectiveFormat);
  const showSolidBackdrop =
    !supportsAlpha || (plan.hasPadding && !settings.transparentPad);

  const isPad = settings.mode === "exact" && settings.fit === "pad";
  const isCover = settings.mode === "exact" && settings.fit === "cover";
  const isAlreadyOriginal =
    plan.canvasWidth === dims.width && plan.canvasHeight === dims.height;

  function handlePointerDown(
    handle: PreviewHandle,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) {
    event.preventDefault();
    event.stopPropagation();
    if (!dims) return;

    const currentScale = naturalScale;
    setLockedScale(currentScale);
    setDraggingHandle(handle);

    activeDragRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      snapshot: {
        handle,
        settings,
        startCanvasWidth: plan.canvasWidth,
        startCanvasHeight: plan.canvasHeight,
        sourceWidth: dims.width,
        sourceHeight: dims.height,
        displayScale: currentScale,
      },
    };

    if (typeof event.currentTarget.setPointerCapture === "function") {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = activeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const deltaX = event.clientX - drag.startClientX;
    const deltaY = event.clientY - drag.startClientY;
    const next = applyPreviewDrag(
      drag.snapshot,
      deltaX,
      deltaY,
      event.shiftKey,
    );
    onChangeSettings(next);
  }

  function finishDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = activeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    activeDragRef.current = null;
    setDraggingHandle(null);
    setLockedScale(null);

    if (
      typeof event.currentTarget.hasPointerCapture === "function" &&
      event.currentTarget.hasPointerCapture(event.pointerId)
    ) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function handleKeyDown(
    handle: PreviewHandle,
    event: ReactKeyboardEvent<HTMLButtonElement>,
  ) {
    if (!dims) return;
    const next = applyKeyboardResizeNudge(
      settings,
      handle,
      dims.width,
      dims.height,
      event.key,
      event.shiftKey,
    );
    if (!next) return;
    event.preventDefault();
    onChangeSettings(next);
  }

  return (
    <section className="resize-preview-card" aria-label={m.ariaLabel}>
      <div className="preview-header">
        <div className="preview-title">
          <span className="preview-kicker">{m.label}</span>
          <strong title={item.file.name}>{item.file.name}</strong>
        </div>
        <div className="preview-controls">
          <span className="preview-readout">
            {dims.width}×{dims.height} →{" "}
            <b>
              {plan.canvasWidth}×{plan.canvasHeight}
            </b>
            <small>{scalePercent}%</small>
          </span>
          <button
            type="button"
            className="text-button preview-reset"
            disabled={isAlreadyOriginal}
            onClick={onResetToSource}
          >
            {m.reset}
          </button>
        </div>
      </div>

      <div
        ref={stageRef}
        className={`preview-stage${draggingHandle ? " is-dragging" : ""}`}
      >
        <div
          className="preview-ghost"
          aria-hidden="true"
          style={{ width: `${ghostW}px`, height: `${ghostH}px` }}
        >
          <span className="preview-ghost-tag">
            {m.originalTag(dims.width, dims.height)}
          </span>
        </div>

        <div
          className="preview-frame"
          style={{
            width: `${frameW}px`,
            height: `${frameH}px`,
            backgroundColor: showSolidBackdrop
              ? settings.background
              : "transparent",
          }}
        >
          <div className="preview-frame-clip">
            {isPad ? (
              <img
                src={item.sourceUrl}
                alt=""
                draggable={false}
                className="preview-image is-pad"
                style={{
                  left: `${plan.dstX * displayScale}px`,
                  top: `${plan.dstY * displayScale}px`,
                  width: `${plan.dstWidth * displayScale}px`,
                  height: `${plan.dstHeight * displayScale}px`,
                }}
              />
            ) : (
              <img
                src={item.sourceUrl}
                alt=""
                draggable={false}
                className={`preview-image${isCover ? " is-cover" : " is-fill"}`}
              />
            )}
          </div>

          {PREVIEW_HANDLES.map((handle) => (
            <button
              key={handle}
              type="button"
              data-handle={handle}
              className={`preview-handle handle-${handle}${draggingHandle === handle ? " is-active" : ""}`}
              aria-label={m.handleLabel(handle)}
              onPointerDown={(event) => handlePointerDown(handle, event)}
              onPointerMove={handlePointerMove}
              onPointerUp={finishDrag}
              onPointerCancel={finishDrag}
              onKeyDown={(event) => handleKeyDown(handle, event)}
            />
          ))}
        </div>

        <div
          className={`preview-hud${draggingHandle ? " is-dragging" : ""}`}
          aria-live="polite"
        >
          {draggingHandle
            ? m.draggingHud(plan.canvasWidth, plan.canvasHeight, scalePercent)
            : m.hint}
        </div>
      </div>
    </section>
  );
}
