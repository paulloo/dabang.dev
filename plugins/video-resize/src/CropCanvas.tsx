import { useMessages } from "@repo/i18n";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from "react";
import {
  clampView,
  panBy,
  videoCenterAnchor,
  viewToEditorLayout,
  viewToLayout,
  zoomAt,
  type CropView,
  type EditorLayout,
} from "./lib/crop-view";
import { resizeMessages } from "./messages";

export type CropCanvasProps = {
  file: File | null; // null 时显示空态
  source: { width: number; height: number } | null; // 尚未探测完成时为 null
  frame: { width: number; height: number };
  view: CropView;
  disabled: boolean; // scale 模式或不可交互状态
  disabledReason: string | null; // 停用时显示的说明
  statusMessage: string | null; // 「读取视频信息…」/ 错误文案
  onViewChange: (view: CropView) => void; // 手势结束时调用一次
};

type Point = { x: number; y: number };
type Size = { width: number; height: number };
type PinchStart = { distance: number; zoom: number };
type ResizeHandle = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";
type ResizeStart = {
  pointerId: number;
  target: HTMLElement;
  handle: ResizeHandle;
  center: Point;
  distance: number;
  view: CropView;
  anchor: Point;
};

// Wheel deltas are debounced this long before onViewChange fires, so a
// continuous scroll gesture doesn't flood the parent with updates.
const WHEEL_DEBOUNCE_MS = 150;
const KEYBOARD_PAN_STEP = 20;
const KEYBOARD_ZOOM_FACTOR = 1.2;
const WHEEL_ZOOM_SENSITIVITY = 0.002;
const RESIZE_HANDLES: ResizeHandle[] = [
  "n",
  "ne",
  "e",
  "se",
  "s",
  "sw",
  "w",
  "nw",
];

// WheelEvent.deltaY's unit depends on deltaMode: pixels (0, most browsers),
// "lines" (1, notably Firefox — one notch is deltaY ≈ 3), or "pages" (2,
// rare). Normalising to an approximate pixel delta keeps zoom speed
// consistent across browsers instead of feeling dead in line mode.
const WHEEL_LINE_HEIGHT_PX = 16;

function normalizeWheelDelta(
  deltaY: number,
  deltaMode: number,
  frameHeight: number,
): number {
  if (deltaMode === 1) return deltaY * WHEEL_LINE_HEIGHT_PX; // DOM_DELTA_LINE
  if (deltaMode === 2) return deltaY * frameHeight; // DOM_DELTA_PAGE
  return deltaY; // DOM_DELTA_PIXEL
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path d="M5 3.5v13l12-6.5-12-6.5Z" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <rect x="4" y="3" width="4" height="14" rx="1" />
      <rect x="12" y="3" width="4" height="14" rx="1" />
    </svg>
  );
}

function distanceBetween(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function resizeDistance(
  handle: ResizeHandle,
  point: Point,
  center: Point,
): number {
  if (handle === "n" || handle === "s") {
    return Math.abs(point.y - center.y);
  }
  if (handle === "e" || handle === "w") {
    return Math.abs(point.x - center.x);
  }
  return distanceBetween(point, center);
}

// Translates a raw pointer position on the editor surface into output-frame
// units. The output frame is only one rectangle inside the editor now; the
// complete video boundary can extend around it.
function toFrameUnits(
  clientX: number,
  clientY: number,
  editorEl: HTMLElement,
  layout: EditorLayout,
): Point {
  const rect = editorEl.getBoundingClientRect();
  return {
    x: (clientX - rect.left - layout.frame.left) / layout.scale,
    y: (clientY - rect.top - layout.frame.top) / layout.scale,
  };
}

function applyElementLayout(element: HTMLElement | null, layout: Layout): void {
  if (!element) return;
  element.style.left = `${layout.left}px`;
  element.style.top = `${layout.top}px`;
  element.style.width = `${layout.width}px`;
  element.style.height = `${layout.height}px`;
}

type Layout = { left: number; top: number; width: number; height: number };

export function CropCanvas(props: CropCanvasProps): ReactElement {
  const {
    file,
    source,
    frame,
    view,
    disabled,
    disabledReason,
    statusMessage,
    onViewChange,
  } = props;
  const m = useMessages(resizeMessages).canvas;

  const frameRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const selectionRef = useRef<HTMLDivElement | null>(null);
  const outputFrameRef = useRef<HTMLDivElement | null>(null);
  const editorLayoutRef = useRef<EditorLayout | null>(null);

  // The view currently being rendered, including any in-flight gesture that
  // hasn't been committed via onViewChange yet. Kept in a ref (not state) so
  // gesture handlers can write to the DOM directly without a re-render.
  const currentViewRef = useRef<CropView>(view);
  const isGestureActiveRef = useRef(false);
  const pointersRef = useRef<Map<number, Point>>(new Map());
  const dragOriginRef = useRef<Point | null>(null);
  const pinchStartRef = useRef<PinchStart | null>(null);
  const resizeStartRef = useRef<ResizeStart | null>(null);
  const wheelTimerRef = useRef<number | null>(null);

  const [renderedSize, setRenderedSize] = useState<Size>({
    width: 0,
    height: 0,
  });
  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  // Set when the browser's <video> element can't decode the file (mediabunny
  // probed it fine, but MediaError fires anyway — common for .mkv/.avi).
  // Export still works at whatever framing is stored; only the live preview
  // and pan/zoom gestures are unavailable (spec Error Handling, OQ-001).
  const [previewFailed, setPreviewFailed] = useState(false);

  // Gestures are unavailable both when the parent disables the canvas (scale
  // mode) and when the preview itself failed to decode — but only the former
  // has a `disabledReason` to show, so the two stay distinguished below.
  const interactionDisabled = disabled || previewFailed;

  // objectURL lifecycle: created per `file`, revoked when it changes and on
  // unmount (spec NFR-004). The set-state-in-effect warnings below are
  // intentional: createObjectURL/revokeObjectURL is a paired resource
  // lifecycle with no equivalent outside an effect.
  useEffect(() => {
    // eslint-disable-next-line @eslint-react/set-state-in-effect
    setPreviewFailed(false);
    if (!file) {
      // eslint-disable-next-line @eslint-react/set-state-in-effect
      setVideoUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    // eslint-disable-next-line @eslint-react/set-state-in-effect
    setVideoUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  // Lets stable callbacks below read the latest `onViewChange` without
  // taking it as a dependency (parents often pass a fresh inline function).
  const onViewChangeRef = useRef(onViewChange);
  useEffect(() => {
    onViewChangeRef.current = onViewChange;
  }, [onViewChange]);

  const clearWheelTimer = useCallback(() => {
    if (wheelTimerRef.current === null) return;
    window.clearTimeout(wheelTimerRef.current);
    wheelTimerRef.current = null;
  }, []);

  // Commits whatever view a pending wheel-debounce timer was about to send,
  // then cancels it. A no-op if no wheel commit is pending.
  const flushWheelCommit = useCallback(() => {
    if (wheelTimerRef.current === null) return;
    clearWheelTimer();
    onViewChangeRef.current(currentViewRef.current);
  }, [clearWheelTimer]);

  // Ends an in-flight pointer gesture immediately, without waiting for a
  // pointerup, and flushes any pending wheel commit. Two callers need this:
  // (1) `disabled` can flip true mid-gesture from outside (Task 6 disables
  // the canvas when the mode switches away from crop) — once it does, the
  // JSX below unbinds every pointer handler, so no pointerup will ever
  // arrive to reset `isGestureActiveRef` or commit the drag, and the
  // prop-sync effect would stay frozen forever (see its guard below); (2)
  // unmounting mid-gesture (e.g. the user clicks a different queue row
  // before lifting the pointer) needs the same teardown so the framing
  // they just set isn't discarded.
  const forceEndGesture = useCallback(() => {
    const hadPendingWheelCommit = wheelTimerRef.current !== null;
    flushWheelCommit();
    if (!isGestureActiveRef.current) return;
    const frameEl = frameRef.current;
    for (const pointerId of pointersRef.current.keys()) {
      if (frameEl?.hasPointerCapture(pointerId)) {
        frameEl.releasePointerCapture(pointerId);
      }
    }
    const resize = resizeStartRef.current;
    if (resize?.target.hasPointerCapture(resize.pointerId)) {
      resize.target.releasePointerCapture(resize.pointerId);
    }
    pointersRef.current.clear();
    dragOriginRef.current = null;
    pinchStartRef.current = null;
    resizeStartRef.current = null;
    isGestureActiveRef.current = false;
    // Only reached from effects (the `disabled` watcher and the unmount
    // cleanup below) — an intentional set-state-in-effect, not a case the
    // lint rule needs to flag.
    // eslint-disable-next-line @eslint-react/set-state-in-effect
    setIsDragging(false);
    // eslint-disable-next-line @eslint-react/set-state-in-effect
    setIsResizing(false);
    // flushWheelCommit() above may already have committed this exact view —
    // don't fire onViewChange a second time with the same value when both a
    // wheel commit and a pointer gesture were in flight together.
    if (!hadPendingWheelCommit) {
      onViewChangeRef.current(currentViewRef.current);
    }
  }, [flushWheelCommit]);

  useEffect(() => {
    if (interactionDisabled) forceEndGesture();
  }, [interactionDisabled, forceEndGesture]);

  // Ends any in-flight gesture and flushes any pending wheel commit on
  // unmount — otherwise a pan or wheel-zoom that finishes just before the
  // component unmounts (e.g. switching to a different queue item) would be
  // silently dropped instead of committed. forceEndGesture is a no-op here
  // when nothing was in flight, so an idle unmount stays silent.
  useEffect(() => {
    return () => {
      forceEndGesture();
    };
  }, [forceEndGesture]);

  // Track the editor surface so the fixed camera can fit the complete video
  // boundary while keeping the output crop frame centred.
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        setRenderedSize({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // The video, its selection border, and the output crop frame all use one
  // editor layout. Sharing these exact rectangles prevents CSS and gesture
  // coordinates from drifting apart.
  const applyLayout = useCallback(
    (nextView: CropView) => {
      if (!source || renderedSize.width <= 0 || renderedSize.height <= 0) {
        return;
      }
      const layout = viewToEditorLayout(nextView, frame, source, renderedSize);
      editorLayoutRef.current = layout;
      applyElementLayout(videoRef.current, layout.video);
      applyElementLayout(selectionRef.current, layout.video);
      applyElementLayout(outputFrameRef.current, layout.frame);
    },
    [frame, renderedSize, source],
  );

  // Sync back to the external `view` prop whenever it changes (e.g. after a
  // gesture commits, or the parent resets it) — but not while a gesture is
  // still in progress, or we'd stomp the in-flight drag. A wheel zoom is not
  // "gesture active" (isGestureActiveRef is only ever set by pointerdown), so
  // it also has to be guarded here: without the wheelTimerRef check, any
  // parent re-render while a wheel-debounce is pending (e.g. batch progress
  // ticks during conversion) would overwrite the in-flight zoom with the
  // last-committed `view` and re-apply that layout, snapping the zoom back
  // and silently discarding it when the debounce later fires (NFR-002).
  useEffect(() => {
    if (
      isGestureActiveRef.current ||
      wheelTimerRef.current !== null ||
      !source
    ) {
      return;
    }
    const next = clampView(view, frame, source);
    currentViewRef.current = next;
    applyLayout(next);
  }, [view, frame, source, applyLayout]);

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      flushWheelCommit();
      event.currentTarget.setPointerCapture(event.pointerId);
      pointersRef.current.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });
      if (pointersRef.current.size === 1) {
        isGestureActiveRef.current = true;
        setIsDragging(true);
        dragOriginRef.current = { x: event.clientX, y: event.clientY };
      } else if (pointersRef.current.size === 2) {
        const [a, b] = Array.from(pointersRef.current.values());
        pinchStartRef.current = {
          distance: distanceBetween(a, b),
          zoom: currentViewRef.current.zoom,
        };
      }
    },
    [flushWheelCommit],
  );

  const handlePinchMove = useCallback(() => {
    const frameEl = frameRef.current;
    const editorLayout = editorLayoutRef.current;
    const pinch = pinchStartRef.current;
    if (
      !frameEl ||
      !editorLayout ||
      !pinch ||
      !source ||
      pinch.distance === 0
    ) {
      return;
    }
    const [a, b] = Array.from(pointersRef.current.values());
    const distance = distanceBetween(a, b);
    const midpoint = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const anchor = toFrameUnits(midpoint.x, midpoint.y, frameEl, editorLayout);
    const nextZoom = pinch.zoom * (distance / pinch.distance);
    const nextView = zoomAt(
      currentViewRef.current,
      nextZoom,
      anchor,
      frame,
      source,
    );
    currentViewRef.current = nextView;
    applyLayout(nextView);
  }, [applyLayout, frame, source]);

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!pointersRef.current.has(event.pointerId)) return;
      pointersRef.current.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });

      if (pointersRef.current.size >= 2) {
        handlePinchMove();
        return;
      }

      const origin = dragOriginRef.current;
      if (!origin || !source) return;
      const dx = event.clientX - origin.x;
      const dy = event.clientY - origin.y;
      dragOriginRef.current = { x: event.clientX, y: event.clientY };
      const editorScale = editorLayoutRef.current?.scale ?? 1;
      const nextView = panBy(
        currentViewRef.current,
        dx / editorScale,
        dy / editorScale,
        frame,
        source,
      );
      currentViewRef.current = nextView;
      applyLayout(nextView);
    },
    [applyLayout, frame, handlePinchMove, source],
  );

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      pointersRef.current.delete(event.pointerId);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      if (pointersRef.current.size === 0) {
        isGestureActiveRef.current = false;
        setIsDragging(false);
        dragOriginRef.current = null;
        pinchStartRef.current = null;
        onViewChangeRef.current(currentViewRef.current);
      } else if (pointersRef.current.size === 1) {
        // One finger lifted after a pinch — resume as a plain pan from here.
        pinchStartRef.current = null;
        const [remaining] = Array.from(pointersRef.current.values());
        dragOriginRef.current = remaining;
      }
    },
    [],
  );

  const handleResizeStart = useCallback(
    (handle: ResizeHandle, event: ReactPointerEvent<HTMLSpanElement>) => {
      const selection = selectionRef.current;
      if (!selection || !source) return;
      event.preventDefault();
      event.stopPropagation();
      flushWheelCommit();
      const rect = selection.getBoundingClientRect();
      const center = {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      };
      const distance = resizeDistance(
        handle,
        { x: event.clientX, y: event.clientY },
        center,
      );
      if (distance <= 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      resizeStartRef.current = {
        pointerId: event.pointerId,
        target: event.currentTarget,
        handle,
        center,
        distance,
        view: currentViewRef.current,
        anchor: videoCenterAnchor(currentViewRef.current, frame, source),
      };
      isGestureActiveRef.current = true;
      setIsResizing(true);
    },
    [flushWheelCommit, frame, source],
  );

  const handleResizeMove = useCallback(
    (event: ReactPointerEvent<HTMLSpanElement>) => {
      const start = resizeStartRef.current;
      if (!start || start.pointerId !== event.pointerId || !source) return;
      event.preventDefault();
      event.stopPropagation();
      const distance = resizeDistance(
        start.handle,
        { x: event.clientX, y: event.clientY },
        start.center,
      );
      const nextView = zoomAt(
        start.view,
        start.view.zoom * (distance / start.distance),
        start.anchor,
        frame,
        source,
      );
      currentViewRef.current = nextView;
      applyLayout(nextView);
    },
    [applyLayout, frame, source],
  );

  const handleResizeEnd = useCallback(
    (event: ReactPointerEvent<HTMLSpanElement>) => {
      const start = resizeStartRef.current;
      if (!start || start.pointerId !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      resizeStartRef.current = null;
      isGestureActiveRef.current = false;
      setIsResizing(false);
      onViewChangeRef.current(currentViewRef.current);
    },
    [],
  );

  // A plain native listener, not JSX `onWheel`: React 19 registers `wheel` on
  // the root container with `{ passive: true }`, which makes
  // `event.preventDefault()` inside a React wheel handler a silent no-op —
  // the zoom would apply while the page also scrolled underneath it. Binding
  // directly with `{ passive: false }` (below) is the only way to actually
  // suppress the page scroll.
  const handleWheel = useCallback(
    (event: WheelEvent) => {
      const frameEl = frameRef.current;
      if (interactionDisabled || !frameEl || !source) return;
      event.preventDefault();
      const anchor = videoCenterAnchor(currentViewRef.current, frame, source);
      const deltaY = normalizeWheelDelta(
        event.deltaY,
        event.deltaMode,
        frame.height,
      );
      const nextZoom =
        currentViewRef.current.zoom *
        Math.exp(-deltaY * WHEEL_ZOOM_SENSITIVITY);
      const nextView = zoomAt(
        currentViewRef.current,
        nextZoom,
        anchor,
        frame,
        source,
      );
      currentViewRef.current = nextView;
      applyLayout(nextView);

      clearWheelTimer();
      wheelTimerRef.current = window.setTimeout(() => {
        wheelTimerRef.current = null;
        onViewChangeRef.current(currentViewRef.current);
      }, WHEEL_DEBOUNCE_MS);
    },
    [applyLayout, clearWheelTimer, interactionDisabled, frame, source],
  );

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, [handleWheel]);

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (!source) return;
      const center = { x: frame.width / 2, y: frame.height / 2 };
      let nextView: CropView | null = null;
      if (event.key === "ArrowLeft") {
        nextView = panBy(
          currentViewRef.current,
          -KEYBOARD_PAN_STEP,
          0,
          frame,
          source,
        );
      } else if (event.key === "ArrowRight") {
        nextView = panBy(
          currentViewRef.current,
          KEYBOARD_PAN_STEP,
          0,
          frame,
          source,
        );
      } else if (event.key === "ArrowUp") {
        nextView = panBy(
          currentViewRef.current,
          0,
          -KEYBOARD_PAN_STEP,
          frame,
          source,
        );
      } else if (event.key === "ArrowDown") {
        nextView = panBy(
          currentViewRef.current,
          0,
          KEYBOARD_PAN_STEP,
          frame,
          source,
        );
      } else if (event.key === "+" || event.key === "=") {
        nextView = zoomAt(
          currentViewRef.current,
          currentViewRef.current.zoom * KEYBOARD_ZOOM_FACTOR,
          center,
          frame,
          source,
        );
      } else if (event.key === "-") {
        nextView = zoomAt(
          currentViewRef.current,
          currentViewRef.current.zoom / KEYBOARD_ZOOM_FACTOR,
          center,
          frame,
          source,
        );
      }
      if (!nextView) return;
      event.preventDefault();
      currentViewRef.current = nextView;
      applyLayout(nextView);
      onViewChange(nextView);
    },
    [applyLayout, frame, onViewChange, source],
  );

  const togglePlayback = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) void video.play();
    else video.pause();
  }, []);

  const showVideo = file !== null && !statusMessage && !previewFailed;
  const showDegradedMessage = file !== null && !statusMessage && previewFailed;
  // Reads the ref (the view actually being rendered, including any in-flight
  // gesture) rather than the `view` prop, or this would only catch up once
  // the gesture commits — the "画质会下降" hint is meant to appear live as
  // the user zooms past the source's own resolution (NFR-005).
  const isOversized =
    showVideo && source
      ? viewToLayout(currentViewRef.current, frame, source).width > source.width
      : false;
  const hintText =
    disabled && disabledReason
      ? disabledReason
      : isOversized
        ? m.oversized
        : null;

  const frameClassName = [
    "crop-frame",
    isDragging && "is-dragging",
    isResizing && "is-resizing",
    interactionDisabled && "is-disabled",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      ref={frameRef}
      className={frameClassName}
      tabIndex={interactionDisabled ? -1 : 0}
      role="application"
      aria-label={m.label}
      onPointerDown={interactionDisabled ? undefined : handlePointerDown}
      onPointerMove={interactionDisabled ? undefined : handlePointerMove}
      onPointerUp={interactionDisabled ? undefined : handlePointerUp}
      onPointerCancel={interactionDisabled ? undefined : handlePointerUp}
      onKeyDown={interactionDisabled ? undefined : handleKeyDown}
    >
      {showVideo && (
        <video
          ref={videoRef}
          className="crop-video"
          muted
          playsInline
          preload="metadata"
          src={videoUrl ?? undefined}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onError={() => setPreviewFailed(true)}
        />
      )}

      {showVideo && (
        <div
          ref={outputFrameRef}
          className="crop-output-frame"
          aria-hidden="true"
        />
      )}

      {showVideo && !interactionDisabled && (
        <div ref={selectionRef} className="crop-resize-box">
          {RESIZE_HANDLES.map((handle) => (
            <span
              key={handle}
              className={`crop-resize-handle is-${handle}`}
              data-resize-handle={handle}
              aria-hidden="true"
              title={m.resizeHandle}
              onPointerDown={(event) => handleResizeStart(handle, event)}
              onPointerMove={handleResizeMove}
              onPointerUp={handleResizeEnd}
              onPointerCancel={handleResizeEnd}
            />
          ))}
        </div>
      )}

      {showVideo && !interactionDisabled && (
        <span className="crop-edit-help">{m.editHelp}</span>
      )}

      {file !== null && statusMessage && (
        <div className="crop-status">{statusMessage}</div>
      )}

      {showDegradedMessage && (
        <div className="crop-status">{m.previewFailed}</div>
      )}

      {file === null && <div className="crop-empty">{m.empty}</div>}

      {showVideo && (
        <button
          type="button"
          className="crop-play"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={togglePlayback}
          aria-label={isPlaying ? m.pause : m.play}
        >
          {isPlaying ? <PauseIcon /> : <PlayIcon />}
        </button>
      )}

      {hintText && <p className="crop-hint">{hintText}</p>}
    </div>
  );
}
