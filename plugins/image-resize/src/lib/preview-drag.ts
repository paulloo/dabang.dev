/**
 * @file Pure pointer & keyboard drag math for the interactive resize preview.
 *
 * Kept pure (no DOM measurements inside) so every handle direction, aspect-lock
 * rule, and centered-stage 2x tracking factor can be unit-tested directly.
 */
import {
  DIMENSION_RANGE,
  PERCENT_RANGE,
  computeResizePlan,
  scaleLinkedDimension,
  type ResizeSettings,
} from "./resize-plan";

export const PREVIEW_HANDLES = [
  "nw",
  "n",
  "ne",
  "e",
  "se",
  "s",
  "sw",
  "w",
] as const;

export type PreviewHandle = (typeof PREVIEW_HANDLES)[number];

type HandleSign = { x: -1 | 0 | 1; y: -1 | 0 | 1 };

export const HANDLE_SIGNS: Readonly<Record<PreviewHandle, HandleSign>> = {
  nw: { x: -1, y: -1 },
  n: { x: 0, y: -1 },
  ne: { x: 1, y: -1 },
  e: { x: 1, y: 0 },
  se: { x: 1, y: 1 },
  s: { x: 0, y: 1 },
  sw: { x: -1, y: 1 },
  w: { x: -1, y: 0 },
};

function clampInt(value: number, range: { min: number; max: number }): number {
  return Math.max(range.min, Math.min(range.max, Math.round(value)));
}

/**
 * Computes CSS pixels per image pixel so both the source ghost frame and the
 * target frame fit comfortably inside the preview stage.
 */
export function computeDisplayScale(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number,
  stageWidth: number,
  stageHeight: number,
): number {
  const refW = Math.max(sourceWidth, targetWidth, 1);
  const refH = Math.max(sourceHeight, targetHeight, 1);
  const safeStageW = Math.max(stageWidth, 1);
  const safeStageH = Math.max(stageHeight, 1);
  return Math.min(safeStageW / refW, safeStageH / refH);
}

export type DragStartSnapshot = {
  handle: PreviewHandle;
  settings: ResizeSettings;
  startCanvasWidth: number;
  startCanvasHeight: number;
  sourceWidth: number;
  sourceHeight: number;
  /** CSS pixels per image pixel, frozen for the duration of the drag gesture. */
  displayScale: number;
};

/**
 * Applies a pointer drag delta (in CSS pixels) to the snapshot taken at
 * pointerdown and returns the updated ResizeSettings.
 *
 * Because the preview frame is centered in the stage, moving one edge outward
 * by `d` CSS pixels expands total width/height by `2 * d / displayScale` so
 * the dragged handle stays glued directly beneath the pointer.
 */
export function applyPreviewDrag(
  snapshot: DragStartSnapshot,
  deltaCssX: number,
  deltaCssY: number,
  shiftKey: boolean = false,
): ResizeSettings {
  const {
    handle,
    settings,
    startCanvasWidth,
    startCanvasHeight,
    sourceWidth,
    sourceHeight,
    displayScale,
  } = snapshot;
  const sign = HANDLE_SIGNS[handle];
  const scale = Math.max(displayScale, 0.0001);

  const deltaImgW = (sign.x * deltaCssX * 2) / scale;
  const deltaImgH = (sign.y * deltaCssY * 2) / scale;

  const rawWidth = clampInt(startCanvasWidth + deltaImgW, DIMENSION_RANGE);
  const rawHeight = clampInt(startCanvasHeight + deltaImgH, DIMENSION_RANGE);

  if (settings.mode === "percent") {
    const ratioW = sign.x !== 0 ? rawWidth / sourceWidth : null;
    const ratioH = sign.y !== 0 ? rawHeight / sourceHeight : null;
    let ratio: number;
    if (ratioW !== null && ratioH !== null) {
      ratio =
        Math.abs(deltaImgW / sourceWidth) >= Math.abs(deltaImgH / sourceHeight)
          ? ratioW
          : ratioH;
    } else {
      ratio = ratioW ?? ratioH ?? settings.percent / 100;
    }
    return {
      ...settings,
      percent: clampInt(ratio * 100, PERCENT_RANGE),
    };
  }

  if (settings.mode === "side") {
    let nextLength: number;
    if (settings.sideAxis === "width") {
      nextLength =
        sign.x !== 0
          ? rawWidth
          : scaleLinkedDimension(rawHeight, sourceHeight, sourceWidth);
    } else if (settings.sideAxis === "height") {
      nextLength =
        sign.y !== 0
          ? rawHeight
          : scaleLinkedDimension(rawWidth, sourceWidth, sourceHeight);
    } else {
      const scaledFromW =
        sign.x !== 0
          ? Math.max(
              rawWidth,
              scaleLinkedDimension(rawWidth, sourceWidth, sourceHeight),
            )
          : null;
      const scaledFromH =
        sign.y !== 0
          ? Math.max(
              rawHeight,
              scaleLinkedDimension(rawHeight, sourceHeight, sourceWidth),
            )
          : null;
      if (scaledFromW !== null && scaledFromH !== null) {
        nextLength =
          Math.abs(deltaImgW) >= Math.abs(deltaImgH)
            ? scaledFromW
            : scaledFromH;
      } else {
        nextLength = scaledFromW ?? scaledFromH ?? settings.sideLength;
      }
    }

    const reference =
      settings.sideAxis === "width"
        ? sourceWidth
        : settings.sideAxis === "height"
          ? sourceHeight
          : Math.max(sourceWidth, sourceHeight);

    return {
      ...settings,
      sideLength: clampInt(nextLength, DIMENSION_RANGE),
      // If the user explicitly drags past the source size, let them enlarge.
      noUpscale: nextLength > reference ? false : settings.noUpscale,
    };
  }

  // Exact W×H mode
  const lockAspect = settings.lockAspect || shiftKey;
  const refW = startCanvasWidth > 0 ? startCanvasWidth : sourceWidth;
  const refH = startCanvasHeight > 0 ? startCanvasHeight : sourceHeight;

  let nextWidth = settings.width;
  let nextHeight = settings.height;

  if (sign.x !== 0 && sign.y !== 0) {
    if (lockAspect) {
      if (Math.abs(deltaImgW / refW) >= Math.abs(deltaImgH / refH)) {
        nextWidth = rawWidth;
        nextHeight = scaleLinkedDimension(rawWidth, refW, refH);
      } else {
        nextHeight = rawHeight;
        nextWidth = scaleLinkedDimension(rawHeight, refH, refW);
      }
    } else {
      nextWidth = rawWidth;
      nextHeight = rawHeight;
    }
  } else if (sign.x !== 0) {
    nextWidth = rawWidth;
    nextHeight = lockAspect
      ? scaleLinkedDimension(rawWidth, refW, refH)
      : startCanvasHeight;
  } else if (sign.y !== 0) {
    nextHeight = rawHeight;
    nextWidth = lockAspect
      ? scaleLinkedDimension(rawHeight, refH, refW)
      : startCanvasWidth;
  }

  const exceedsSource = nextWidth > sourceWidth || nextHeight > sourceHeight;

  return {
    ...settings,
    width: clampInt(nextWidth, DIMENSION_RANGE),
    height: clampInt(nextHeight, DIMENSION_RANGE),
    noUpscale: exceedsSource ? false : settings.noUpscale,
  };
}

/**
 * Keyboard nudge equivalent for a focused handle (Arrow keys).
 * `stepPx` is in image pixels (or percentage points when mode === "percent").
 */
export function applyKeyboardResizeNudge(
  settings: ResizeSettings,
  handle: PreviewHandle,
  sourceWidth: number,
  sourceHeight: number,
  key: string,
  fine: boolean = false,
): ResizeSettings | null {
  let stepX = 0;
  let stepY = 0;
  if (key === "ArrowRight") stepX = 1;
  else if (key === "ArrowLeft") stepX = -1;
  else if (key === "ArrowDown") stepY = 1;
  else if (key === "ArrowUp") stepY = -1;
  else return null;

  const plan = computeResizePlan(sourceWidth, sourceHeight, settings);
  const magnitude =
    settings.mode === "percent" ? (fine ? 1 : 5) : fine ? 2 : 20;

  // Map key direction to outward CSS delta at displayScale = 1.
  // Because applyPreviewDrag doubles deltas for centered stages, pass half.
  const snapshot: DragStartSnapshot = {
    handle,
    settings,
    startCanvasWidth: plan.canvasWidth,
    startCanvasHeight: plan.canvasHeight,
    sourceWidth,
    sourceHeight,
    displayScale: 1,
  };

  if (settings.mode === "percent") {
    const sign = HANDLE_SIGNS[handle];
    const dir = sign.x * stepX + sign.y * stepY;
    if (dir === 0) return null;
    return {
      ...settings,
      percent: clampInt(
        settings.percent + (dir > 0 ? magnitude : -magnitude),
        PERCENT_RANGE,
      ),
    };
  }

  const deltaX = (stepX * magnitude) / 2;
  const deltaY = (stepY * magnitude) / 2;
  return applyPreviewDrag(snapshot, deltaX, deltaY, false);
}
