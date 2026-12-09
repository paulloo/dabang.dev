import { MAX_IMAGE_PIXELS, MAX_IMAGE_SIDE } from "@repo/image-core/io";
import type { Rect } from "./capability";

export const ASPECTS = ["1:1", "3:4", "4:3", "16:9", "9:16"] as const;
export type Aspect = (typeof ASPECTS)[number];
export type FitMode = "cover" | "contain";
export type FitPlan = {
  width: number;
  height: number;
  sourceRect: Rect;
  drawRect: Rect;
};
export type ResizePlan = { width: number; height: number; skipped: boolean };

export function aspectRatio(aspect: Aspect): number {
  const [w, h] = aspect.split(":").map(Number);
  return w / h;
}

function full(width: number, height: number): Rect {
  return { x: 0, y: 0, width, height };
}

function planCover(srcW: number, srcH: number, ratio: number): FitPlan {
  const wide = srcW / srcH > ratio;
  const width = wide ? Math.max(1, Math.round(srcH * ratio)) : srcW;
  const height = wide ? srcH : Math.max(1, Math.round(srcW / ratio));
  const sourceRect = {
    x: Math.floor((srcW - width) / 2),
    y: Math.floor((srcH - height) / 2),
    width,
    height,
  };
  return { width, height, sourceRect, drawRect: full(width, height) };
}

function planContain(
  srcW: number,
  srcH: number,
  ratio: number,
  marginPct: number,
): FitPlan {
  const inner = 1 - (2 * marginPct) / 100;
  const width = Math.round(Math.max(srcW / inner, (srcH * ratio) / inner));
  // Guard against rounding height 1px below srcH on tall narrow sources at 0% margin.
  const height = Math.max(1, srcH, Math.round(width / ratio));
  return {
    width,
    height,
    sourceRect: full(srcW, srcH),
    drawRect: {
      x: Math.round((width - srcW) / 2),
      y: Math.round((height - srcH) / 2),
      width: srcW,
      height: srcH,
    },
  };
}

// Padding can push a budget-sized source past the budget; shrink the whole plan uniformly.
function withinBudget(plan: FitPlan): FitPlan {
  const scale = Math.min(
    1,
    Math.sqrt(MAX_IMAGE_PIXELS / (plan.width * plan.height)),
    MAX_IMAGE_SIDE / Math.max(plan.width, plan.height),
  );
  if (scale >= 1) return plan;
  const s = (n: number) => Math.max(1, Math.floor(n * scale));
  return {
    width: s(plan.width),
    height: s(plan.height),
    sourceRect: plan.sourceRect,
    drawRect: {
      x: Math.floor(plan.drawRect.x * scale),
      y: Math.floor(plan.drawRect.y * scale),
      width: s(plan.drawRect.width),
      height: s(plan.drawRect.height),
    },
  };
}

export function planFit(
  srcW: number,
  srcH: number,
  options: { aspect: Aspect; mode: FitMode; marginPct: number },
): FitPlan {
  const ratio = aspectRatio(options.aspect);
  const plan =
    options.mode === "cover"
      ? planCover(srcW, srcH, ratio)
      : planContain(srcW, srcH, ratio, options.marginPct);
  return withinBudget(plan);
}

export function planResize(
  width: number,
  height: number,
  options: { longSide: number; upscale: boolean },
): ResizePlan {
  const long = Math.max(width, height);
  if (long <= options.longSide && !options.upscale) {
    return { width, height, skipped: long < options.longSide };
  }
  const scale = options.longSide / long;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    skipped: false,
  };
}
