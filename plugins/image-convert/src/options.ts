// JSON-only, described option schema: presets now, agent tool input later.
import { z } from "zod";
import {
  HEX_COLOR_PATTERN,
  ICO_SIZES,
  QUALITY_RANGE,
  TARGET_FORMATS,
  type ConvertSettings,
  type IcoSize,
} from "./lib/convert-formats";

export const IMAGE_CONVERT_PRESET_NAMESPACE = "dev.dabang.image.convert";
export const OPTIONS_VERSION = 1;

export const optionsSchema = z
  .object({
    format: z
      .enum(TARGET_FORMATS)
      .describe("Target image format to convert into."),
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
      .describe(
        "Hex background color (#rrggbb) used to flatten transparency for formats without alpha (JPEG / BMP).",
      ),
    icoSize: z
      .number()
      .int()
      .refine((v): v is IcoSize => (ICO_SIZES as readonly number[]).includes(v))
      .describe(
        "Target ICO side length in pixels (16–256), or 0 to preserve aspect ratio within 256px.",
      ),
  })
  .describe("Convert images between PNG, JPEG, WebP, BMP, and ICO locally.");

export type ImageConvertOptions = z.infer<typeof optionsSchema>;

export const DEFAULT_OPTIONS: ConvertSettings = {
  format: "webp",
  quality: 85,
  background: "#ffffff",
  icoSize: 0,
};
