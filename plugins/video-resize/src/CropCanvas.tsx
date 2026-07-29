import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type WheelEvent as ReactWheelEvent,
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

  // objectURL lifecycle: created per `file`, revoked when it changes and on
  // unmount (spec NFR-004).
  useEffect(() => {
    if (!file) {
      setVideoUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setVideoUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  // Track the frame element's actual CSS width — viewToLayout's output is in
  // `frame` units, and this is what scales it to real pixels. Also clears any
  // pending wheel-debounce timer on unmount.
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setRenderedWidth(entry.contentRect.width);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (wheelTimerRef.current !== null) window.clearTimeout(wheelTimerRef.current);
    };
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
  // still in progress, or we'd stomp the in-flight drag.
  useEffect(() => {
    if (isGestureActiveRef.current || !source) return;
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

  const handleWheel = useCallback(
    (event: ReactWheelEvent<HTMLDivElement>) => {
      const frameEl = frameRef.current;
      if (!frameEl || !source) return;
      event.preventDefault();
      const anchor = toFrameUnits(
        event.clientX,
        event.clientY,
        frameEl,
        frame,
        renderedWidth,
      );
      const nextZoom = currentViewRef.current.zoom * (1 - event.deltaY / 500);
      const nextView = zoomAt(currentViewRef.current, nextZoom, anchor, frame, source);
      currentViewRef.current = nextView;
      applyLayout(nextView);

      if (wheelTimerRef.current !== null) window.clearTimeout(wheelTimerRef.current);
      wheelTimerRef.current = window.setTimeout(() => {
        wheelTimerRef.current = null;
        onViewChange(currentViewRef.current);
      }, WHEEL_DEBOUNCE_MS);
    },
    [applyLayout, frame, onViewChange, renderedWidth, source],
  );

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

  const showVideo = file !== null && !statusMessage;
  const isOversized =
    showVideo && source ? viewToLayout(view, frame, source).width > source.width : false;
  const hintText = disabled && disabledReason ? disabledReason : isOversized
    ? "已超过源分辨率，画质会下降"
    : null;

  const frameClassName = [
    "crop-frame",
    isDragging && "is-dragging",
    disabled && "is-disabled",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      ref={frameRef}
      className={frameClassName}
      style={{ aspectRatio: `${frame.width} / ${frame.height}` }}
      tabIndex={disabled ? -1 : 0}
      role="application"
      aria-label="裁切取景区"
      onPointerDown={disabled ? undefined : handlePointerDown}
      onPointerMove={disabled ? undefined : handlePointerMove}
      onPointerUp={disabled ? undefined : handlePointerUp}
      onPointerCancel={disabled ? undefined : handlePointerUp}
      onWheel={disabled ? undefined : handleWheel}
      onKeyDown={disabled ? undefined : handleKeyDown}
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
        />
      )}

      {file !== null && statusMessage && (
        <div className="crop-status">{statusMessage}</div>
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
