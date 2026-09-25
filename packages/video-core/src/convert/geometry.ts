import { getMessages } from "@repo/i18n";
import { videoCoreMessages } from "../messages";

export type FitMode = "cover" | "contain" | "fill";

export type Dimensions = {
  width: number;
  height: number;
};

// Video encoders want even dimensions; never go below 2px.
export function toEven(value: number): number {
  return Math.max(2, value - (value % 2));
}

// Fit the source inside a `cap × cap` box, preserving aspect ratio and NEVER
// upscaling. Returns null when no resize is needed, so the caller can omit the
// resize options entirely and let mediabunny encode at native size.
export function fitWithin(
  width: number,
  height: number,
  cap: number,
): Dimensions | null {
  if (cap <= 0 || width <= 0 || height <= 0) return null;
  const longest = Math.max(width, height);
  if (longest <= cap) return null;
  const scale = cap / longest;
  return {
    width: toEven(Math.round(width * scale)),
    height: toEven(Math.round(height * scale)),
  };
}

// Unlike fitWithin, this DOES upscale when percent > 100 — resizing is the goal
// here, not shrinking a file.
export function scaleDimensions(
  width: number,
  height: number,
  percent: number,
): Dimensions {
  const scale = percent / 100;
  return {
    width: toEven(Math.round(width * scale)),
    height: toEven(Math.round(height * scale)),
  };
}

// `shortSide` is the SHORT side, so "1080" means the same visual class whether
// the target is 9:16 (1080×1920) or 16:9 (1920×1080).
export function ratioDimensions(ratio: string, shortSide: number): Dimensions {
  const [rawW, rawH] = ratio.split(":").map(Number);
  if (!rawW || !rawH) {
    throw new Error(
      getMessages(videoCoreMessages).geometry.invalidRatio(ratio),
    );
  }
  const scale = shortSide / Math.min(rawW, rawH);
  return {
    width: toEven(Math.round(rawW * scale)),
    height: toEven(Math.round(rawH * scale)),
  };
}
