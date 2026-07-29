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
  viewToLayout,
  zoomAt,
  type CropView,
} from "./lib/crop-view";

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

// Wheel deltas are debounced this long before onViewChange fires, so a
// continuous scroll gesture doesn't flood the parent with updates.
const WHEEL_DEBOUNCE_MS = 150;
const KEYBOARD_PAN_STEP = 20;
const KEYBOARD_ZOOM_FACTOR = 1.2;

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

// Translates a raw pointer/wheel client position into the coordinate space
// `viewToLayout` and friends expect: px relative to the frame's top-left,
// measured in `frame` units rather than the frame element's rendered CSS
// width. This is a unit conversion only — no crop or scale arithmetic lives
// here, that's all in crop-view.ts.
function toFrameUnits(
  clientX: number,
  clientY: number,
  frameEl: HTMLElement,
  frame: Size,
  renderedWidth: number,
): Point {
  const rect = frameEl.getBoundingClientRect();
  const unitsPerCssPx = renderedWidth > 0 ? frame.width / renderedWidth : 1;
  return {
    x: (clientX - rect.left) * unitsPerCssPx,
    y: (clientY - rect.top) * unitsPerCssPx,
  };
}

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

  const frameRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  // The view currently being rendered, including any in-flight gesture that
  // hasn't been committed via onViewChange yet. Kept in a ref (not state) so
  // gesture handlers can write to the DOM directly without a re-render.
  const currentViewRef = useRef<CropView>(view);
  const isGestureActiveRef = useRef(false);
  const pointersRef = useRef<Map<number, Point>>(new Map());
  const dragOriginRef = useRef<Point | null>(null);
  const pinchStartRef = useRef<PinchStart | null>(null);
  const wheelTimerRef = useRef<number | null>(null);

  const [renderedWidth, setRenderedWidth] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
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
    pointersRef.current.clear();
    dragOriginRef.current = null;
    pinchStartRef.current = null;
    isGestureActiveRef.current = false;
    // Only reached from effects (the `disabled` watcher and the unmount
    // cleanup below) — an intentional set-state-in-effect, not a case the
    // lint rule needs to flag.
    // eslint-disable-next-line @eslint-react/set-state-in-effect
    setIsDragging(false);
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

  // Track the frame element's actual CSS width — viewToLayout's output is in
  // `frame` units, and this is what scales it to real pixels.
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setRenderedWidth(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Writes `nextView`'s layout directly onto the <video> element's style,
  // scaled from frame units to the element's real rendered width.
  const applyLayout = useCallback(
    (nextView: CropView) => {
      const video = videoRef.current;
      if (!video || !source || renderedWidth <= 0) return;
      const layout = viewToLayout(nextView, frame, source);
      const scale = renderedWidth / frame.width;
      video.style.width = `${layout.width * scale}px`;
      video.style.height = `${layout.height * scale}px`;
      video.style.transform = `translate(${layout.left * scale}px, ${layout.top * scale}px)`;
    },
    [frame, renderedWidth, source],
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
    if (isGestureActiveRef.current || wheelTimerRef.current !== null || !source) {
      return;
    }
    const next = clampView(view, frame, source);
    currentViewRef.current = next;
    applyLayout(next);
  }, [view, frame, source, applyLayout]);

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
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
    [],
  );

  const handlePinchMove = useCallback(() => {
    const frameEl = frameRef.current;
    const pinch = pinchStartRef.current;
    if (!frameEl || !pinch || !source || pinch.distance === 0) return;
    const [a, b] = Array.from(pointersRef.current.values());
    const distance = distanceBetween(a, b);
    const midpoint = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const anchor = toFrameUnits(
      midpoint.x,
      midpoint.y,
      frameEl,
      frame,
      renderedWidth,
    );
    const nextZoom = pinch.zoom * (distance / pinch.distance);
    const nextView = zoomAt(currentViewRef.current, nextZoom, anchor, frame, source);
    currentViewRef.current = nextView;
    applyLayout(nextView);
  }, [applyLayout, frame, renderedWidth, source]);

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
      const unitsPerCssPx = renderedWidth > 0 ? frame.width / renderedWidth : 1;
      const nextView = panBy(
        currentViewRef.current,
        dx * unitsPerCssPx,
        dy * unitsPerCssPx,
        frame,
        source,
      );
      currentViewRef.current = nextView;
      applyLayout(nextView);
    },
    [applyLayout, frame, handlePinchMove, renderedWidth, source],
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
        onViewChange(currentViewRef.current);
      } else if (pointersRef.current.size === 1) {
        // One finger lifted after a pinch — resume as a plain pan from here.
        pinchStartRef.current = null;
        const [remaining] = Array.from(pointersRef.current.values());
        dragOriginRef.current = remaining;
      }
    },
    [onViewChange],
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
      const anchor = toFrameUnits(
        event.clientX,
        event.clientY,
        frameEl,
        frame,
        renderedWidth,
      );
      const deltaY = normalizeWheelDelta(event.deltaY, event.deltaMode, frame.height);
      const nextZoom = currentViewRef.current.zoom * (1 - deltaY / 500);
      const nextView = zoomAt(currentViewRef.current, nextZoom, anchor, frame, source);
      currentViewRef.current = nextView;
      applyLayout(nextView);

      clearWheelTimer();
      wheelTimerRef.current = window.setTimeout(() => {
        wheelTimerRef.current = null;
        onViewChangeRef.current(currentViewRef.current);
      }, WHEEL_DEBOUNCE_MS);
    },
    [applyLayout, clearWheelTimer, interactionDisabled, frame, renderedWidth, source],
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
        nextView = panBy(currentViewRef.current, -KEYBOARD_PAN_STEP, 0, frame, source);
      } else if (event.key === "ArrowRight") {
        nextView = panBy(currentViewRef.current, KEYBOARD_PAN_STEP, 0, frame, source);
      } else if (event.key === "ArrowUp") {
        nextView = panBy(currentViewRef.current, 0, -KEYBOARD_PAN_STEP, frame, source);
      } else if (event.key === "ArrowDown") {
        nextView = panBy(currentViewRef.current, 0, KEYBOARD_PAN_STEP, frame, source);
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
  const hintText = disabled && disabledReason
    ? disabledReason
    : isOversized
      ? "已超过源分辨率，画质会下降"
      : null;

  const frameClassName = [
    "crop-frame",
    isDragging && "is-dragging",
    interactionDisabled && "is-disabled",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      ref={frameRef}
      className={frameClassName}
      style={{ aspectRatio: `${frame.width} / ${frame.height}` }}
      tabIndex={interactionDisabled ? -1 : 0}
      role="application"
      aria-label="裁切取景区"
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

      {file !== null && statusMessage && (
        <div className="crop-status">{statusMessage}</div>
      )}

      {showDegradedMessage && (
        <div className="crop-status">无法预览，但仍可按默认取景导出</div>
      )}

      {file === null && <div className="crop-empty">选择一个视频开始取景</div>}

      {showVideo && (
        <button
          type="button"
          className="crop-play"
          onClick={togglePlayback}
          aria-label={isPlaying ? "暂停" : "播放"}
        >
          {isPlaying ? <PauseIcon /> : <PlayIcon />}
        </button>
      )}

      {hintText && <p className="crop-hint">{hintText}</p>}
    </div>
  );
}
