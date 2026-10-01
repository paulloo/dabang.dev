// zod mirror of WatermarkSettings for presets and future agent tools. Must stay
// equivalent to isValidSettings (see options.test.ts); range clamping still
// happens via clampSettings after parsing.
import { z } from "zod";
import { ANCHORS } from "./watermark-settings";

export const WATERMARK_PRESET_NAMESPACE = "dev.dabang.watermark";
export const WATERMARK_OPTIONS_VERSION = 1;

// z.number() already rejects NaN and Infinity, matching isFiniteNumber.
const sourceSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("text"),
    text: z.string().describe("Watermark text."),
    sizePct: z.number().describe("Font size as a percentage of the image's short side."),
    color: z.string().describe("CSS colour, e.g. #ffffff."),
    weight: z.number().describe("Font weight, 100–900."),
    outline: z.enum(["none", "stroke", "shadow"]).describe("Edge treatment that keeps text readable on busy images."),
  }),
  z.object({
    kind: z.literal("logo"),
    widthPct: z.number().describe("Logo width as a percentage of the image's short side. The logo file itself is supplied separately."),
  }),
]);

const placementSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("anchor"),
    anchor: z.enum(ANCHORS).describe("Nine-grid anchor: t/m/b + l/c/r."),
    offsetX: z.number().describe("Horizontal offset as a percentage of width."),
    offsetY: z.number().describe("Vertical offset as a percentage of height."),
  }),
  z.object({
    mode: z.literal("free"),
    x: z.number().describe("Horizontal centre, 0–1."),
    y: z.number().describe("Vertical centre, 0–1."),
  }),
  z.object({
    mode: z.literal("tile"),
    angle: z.number().describe("Tile rotation in degrees."),
    gapX: z.number().describe("Horizontal gap between tiles, percentage."),
    gapY: z.number().describe("Vertical gap between tiles, percentage."),
    stagger: z.boolean().describe("Offset every other row."),
  }),
]);

export const watermarkOptionsSchema = z
  .object({
    source: sourceSchema,
    placement: placementSchema,
    opacity: z.number().describe("Opacity, 0–1."),
    rotation: z.number().describe("Rotation in degrees; ignored in tile mode."),
  })
  .describe("Add a text or logo watermark to images or PDF pages locally.");
