// JSON-only, described option schema: presets now, agent tool input later.
import { z } from "zod";
import {
  DIMENSION_RANGE,
  FIT_MODES,
  HEX_COLOR_PATTERN,
  OUTPUT_FORMAT_CHOICES,
  PERCENT_RANGE,
  QUALITY_RANGE,
  RESIZE_MODES,
  SIDE_AXES,
  type ResizeSettings,
} from "./lib/resize-plan";

export const IMAGE_RESIZE_PRESET_NAMESPACE = "dev.dabang.image.resize";
export const OPTIONS_VERSION = 1;

export const optionsSchema = z
  .object({
    mode: z
      .enum(RESIZE_MODES)
      .describe(
        "Resize strategy: exact W×H, single side (width/height/longest), or percentage.",
      ),
    width: z
      .number()
      .int()
      .min(DIMENSION_RANGE.min)
      .max(DIMENSION_RANGE.max)
      .describe("Target width in pixels when mode is exact."),
    height: z
      .number()
      .int()
      .min(DIMENSION_RANGE.min)
      .max(DIMENSION_RANGE.max)
      .describe("Target height in pixels when mode is exact."),
    lockAspect: z
      .boolean()
      .describe("Keep width and height linked to the reference aspect ratio."),
    fit: z
      .enum(FIT_MODES)
      .describe(
        "How images fit inside exact dimensions: inside, cover (crop), pad, or stretch.",
      ),
    sideAxis: z
      .enum(SIDE_AXES)
      .describe("Which side to constrain in single-side mode."),
    sideLength: z
      .number()
      .int()
      .min(DIMENSION_RANGE.min)
      .max(DIMENSION_RANGE.max)
      .describe("Target pixel length for the selected side."),
    percent: z
      .number()
      .int()
      .min(PERCENT_RANGE.min)
      .max(PERCENT_RANGE.max)
      .describe("Scale percentage from 1% to 400% in percentage mode."),
    noUpscale: z
      .boolean()
      .describe("Avoid enlarging images smaller than the requested target."),
    format: z
      .enum(OUTPUT_FORMAT_CHOICES)
      .describe("Output image format, or source to preserve original format."),
    quality: z
      .number()
      .int()
      .min(QUALITY_RANGE.min)
      .max(QUALITY_RANGE.max)
      .describe(
        "Output quality for lossy formats (JPEG / WebP) from 1 to 100.",
      ),
    background: z
      .string()
      .regex(HEX_COLOR_PATTERN)
      .describe("Hex backdrop colour (#rrggbb) for JPEG or solid padding."),
    transparentPad: z
      .boolean()
      .describe(
        "Keep padding transparent instead of filling with background when format supports alpha.",
      ),
  })
  .describe("Resize images locally with exact dimensions, side cap, or scale.");

export type ImageResizeOptions = z.infer<typeof optionsSchema>;

export const DEFAULT_OPTIONS: ResizeSettings = {
  mode: "exact",
  width: 1080,
  height: 1080,
  lockAspect: true,
  fit: "inside",
  sideAxis: "longest",
  sideLength: 1600,
  percent: 50,
  noUpscale: true,
  format: "source",
  quality: 90,
  background: "#ffffff",
  transparentPad: false,
};
