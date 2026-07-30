import type { CropRectangle } from "@repo/video-core";

// Framework-free framing math. No DOM, no React — everything the canvas can get
// wrong lives here so it can be pinned down by tests.

export type Size = {
  width: number;
  height: number;
};

// Framing state, deliberately independent of the output frame: `zoom` is
// relative to "exactly covers the frame" and the centre is normalised to the
// source. Switching the output ratio therefore re-solves rather than resets.
export type CropView = {
  zoom: number; // >= 1; 1 means the source exactly covers the frame
  centerX: number; // 0..1, normalised position in the source
  centerY: number;
};

export type Layout = {
  width: number; // CSS px for the <video> element
  height: number;
  left: number; // CSS px offset of the video's top-left from the frame's
  top: number;
};

export type EditorLayout = {
  scale: number;
  frame: Layout;
  video: Layout;
};

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 8;
const EDITOR_PADDING = 24;

export const DEFAULT_CROP_VIEW: CropView = {
  zoom: MIN_ZOOM,
  centerX: 0.5,
  centerY: 0.5,
};

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

// Displayed pixels per source pixel at which the source exactly covers the
// frame. Zooming multiplies this.
function coverScale(frame: Size, source: Size): number {
  return Math.max(frame.width / source.width, frame.height / source.height);
}

function effectiveScale(view: CropView, frame: Size, source: Size): number {
  return coverScale(frame, source) * clamp(view.zoom, MIN_ZOOM, MAX_ZOOM);
}

function viewToContinuousLayout(
  view: CropView,
  frame: Size,
  source: Size,
): Layout {
  const safe = clampView(view, frame, source);
  const scale = effectiveScale(safe, frame, source);
  return {
    width: source.width * scale,
    height: source.height * scale,
    left: frame.width / 2 - safe.centerX * source.width * scale,
    top: frame.height / 2 - safe.centerY * source.height * scale,
  };
}

export function clampView(view: CropView, frame: Size, source: Size): CropView {
  const zoom = clamp(view.zoom, MIN_ZOOM, MAX_ZOOM);
  const scale = coverScale(frame, source) * zoom;
  // Half the visible region, normalised — the centre cannot come closer to an
  // edge than this without the crop leaving the source.
  const halfX = frame.width / scale / 2 / source.width;
  const halfY = frame.height / scale / 2 / source.height;
  return {
    zoom,
    centerX: clamp(view.centerX, halfX, 1 - halfX),
    centerY: clamp(view.centerY, halfY, 1 - halfY),
  };
}

export function viewToCrop(
  view: CropView,
  frame: Size,
  source: Size,
): CropRectangle {
  const safe = clampView(view, frame, source);
  const scale = effectiveScale(safe, frame, source);
  // Math.round can floor an extreme aspect ratio to 0 (e.g. a very wide exact
  // target against a near-square source): a 0-width/height crop would make
  // viewToLayout's frame.width / crop.width divide-by-zero to Infinity, and
  // mediabunny's own crop validation would throw. A source is always at
  // least 1px, so clamping to that floor is never observably different from
  // the true (unrepresentable) sub-pixel result.
  const width = Math.max(
    1,
    Math.min(source.width, Math.round(frame.width / scale)),
  );
  const height = Math.max(
    1,
    Math.min(source.height, Math.round(frame.height / scale)),
  );
  const left = Math.round(
    clamp(safe.centerX * source.width - width / 2, 0, source.width - width),
  );
  const top = Math.round(
    clamp(safe.centerY * source.height - height / 2, 0, source.height - height),
  );
  return { left, top, width, height };
}

// Derived FROM viewToCrop rather than computed alongside it, so the preview and
// the export cannot drift apart.
export function viewToLayout(
  view: CropView,
  frame: Size,
  source: Size,
): Layout {
  const crop = viewToCrop(view, frame, source);
  // viewToCrop rounds to integer pixels, so the crop's aspect ratio drifts slightly
  // from the frame's. Use the larger scale to guarantee the frame stays covered—
  // showing a black sliver would be a visible defect, while 0.5px over-crop is not.
  const scale = Math.max(frame.width / crop.width, frame.height / crop.height);
  return {
    width: source.width * scale,
    height: source.height * scale,
    left: -crop.left * scale,
    top: -crop.top * scale,
  };
}

export function videoCenterAnchor(
  view: CropView,
  frame: Size,
  source: Size,
): { x: number; y: number } {
  const video = viewToContinuousLayout(view, frame, source);
  return {
    x: video.left + video.width / 2,
    y: video.top + video.height / 2,
  };
}

export function viewToEditorLayout(
  view: CropView,
  frame: Size,
  source: Size,
  editor: Size,
): EditorLayout {
  const baseVideo = viewToContinuousLayout(DEFAULT_CROP_VIEW, frame, source);
  const frameCenter = { x: frame.width / 2, y: frame.height / 2 };
  const halfWidth = Math.max(
    frameCenter.x,
    frameCenter.x - baseVideo.left,
    baseVideo.left + baseVideo.width - frameCenter.x,
  );
  const halfHeight = Math.max(
    frameCenter.y,
    frameCenter.y - baseVideo.top,
    baseVideo.top + baseVideo.height - frameCenter.y,
  );
  const availableWidth = Math.max(1, editor.width - EDITOR_PADDING * 2);
  const availableHeight = Math.max(1, editor.height - EDITOR_PADDING * 2);
  const scale = Math.min(
    availableWidth / (halfWidth * 2),
    availableHeight / (halfHeight * 2),
  );
  const frameLeft = editor.width / 2 - frameCenter.x * scale;
  const frameTop = editor.height / 2 - frameCenter.y * scale;
  const video = viewToContinuousLayout(view, frame, source);
  return {
    scale,
    frame: {
      left: frameLeft,
      top: frameTop,
      width: frame.width * scale,
      height: frame.height * scale,
    },
    video: {
      left: frameLeft + video.left * scale,
      top: frameTop + video.top * scale,
      width: video.width * scale,
      height: video.height * scale,
    },
  };
}

// Dragging the video by (dx, dy) CSS px moves the visible source region the
// other way, by that many source pixels at the current scale.
export function panBy(
  view: CropView,
  dx: number,
  dy: number,
  frame: Size,
  source: Size,
): CropView {
  const scale = effectiveScale(view, frame, source);
  return clampView(
    {
      zoom: view.zoom,
      centerX: view.centerX - dx / scale / source.width,
      centerY: view.centerY - dy / scale / source.height,
    },
    frame,
    source,
  );
}

// Zoom about a point, keeping whatever source pixel sits under `anchor` under
// it afterwards. `anchor` is in CSS px relative to the frame's top-left.
export function zoomAt(
  view: CropView,
  nextZoom: number,
  anchor: { x: number; y: number },
  frame: Size,
  source: Size,
): CropView {
  const before = clampView(view, frame, source);
  const scaleBefore = effectiveScale(before, frame, source);
  const widthBefore = frame.width / scaleBefore;
  const heightBefore = frame.height / scaleBefore;
  const leftBefore = before.centerX * source.width - widthBefore / 2;
  const topBefore = before.centerY * source.height - heightBefore / 2;

  // Gesture math must stay continuous. viewToCrop() rounds to integer source
  // pixels for export; feeding that rounded rectangle back into every wheel
  // event accumulates visible centre drift during a long zoom gesture.
  const sourceX = leftBefore + anchor.x / scaleBefore;
  const sourceY = topBefore + anchor.y / scaleBefore;

  const zoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
  const scaleAfter = coverScale(frame, source) * zoom;
  const width = frame.width / scaleAfter;
  const height = frame.height / scaleAfter;
  const left = sourceX - anchor.x / scaleAfter;
  const top = sourceY - anchor.y / scaleAfter;

  return clampView(
    {
      zoom,
      centerX: (left + width / 2) / source.width,
      centerY: (top + height / 2) / source.height,
    },
    frame,
    source,
  );
}
