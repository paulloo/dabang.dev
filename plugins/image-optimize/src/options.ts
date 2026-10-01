// JSON-only, described option schema: presets now, agent tool input later.
import { z } from "zod";
import { DEFAULT_ENCODE_SETTINGS, METHOD_RANGE, QUALITY_RANGE, TARGET_WIDTH_RANGE } from "./lib/encode-settings";

export const IMAGE_OPTIMIZE_PRESET_NAMESPACE = "dev.dabang.image.optimize";
export const OPTIONS_VERSION = 1;
export const DEFAULT_TARGET_WIDTH = 1200;

export const optionsSchema = z
  .object({
    targetWidth: z.number().int().min(TARGET_WIDTH_RANGE.min).max(TARGET_WIDTH_RANGE.max)
      .describe("Output width in pixels; height follows the source aspect ratio."),
    quality: z.number().int().min(QUALITY_RANGE.min).max(QUALITY_RANGE.max)
      .describe("WebP quality from 1 (smallest file) to 100 (sharpest)."),
    method: z.number().int().min(METHOD_RANGE.min).max(METHOD_RANGE.max)
      .describe("libwebp effort: 0 is fastest with larger files, 6 is slowest with smaller files."),
    useSharpYuv: z.boolean()
      .describe("Sharper RGB-to-YUV conversion; reduces colour bleeding on saturated edges."),
  })
  .describe("Resize images and re-encode them to WebP locally.");

export type ImageOptimizeOptions = z.infer<typeof optionsSchema>;

export const DEFAULT_OPTIONS: ImageOptimizeOptions = { targetWidth: DEFAULT_TARGET_WIDTH, ...DEFAULT_ENCODE_SETTINGS };

/**
 * Width to use when the queue first fills. Once the user typed a width or
 * applied a preset (`touched`), keep it — otherwise a preset applied before
 * adding files would be silently overwritten.
 */
export function initialTargetWidth(widest: number, touched: boolean, current: number): number {
  if (touched) return current;
  return widest > 0 ? Math.min(widest, DEFAULT_TARGET_WIDTH) : DEFAULT_TARGET_WIDTH;
}
