import { z } from "zod";
import { defineCapability } from "../capability";
import { ASPECTS, planFit } from "../geometry";

export const fitOptionsSchema = z
  .object({
    aspect: z.enum(ASPECTS).describe("Target aspect ratio, width:height."),
    mode: z
      .enum(["cover", "contain"])
      .describe(
        "cover crops to the ratio; contain pads around the whole image.",
      ),
    background: z
      .union([z.string().regex(/^#[0-9a-fA-F]{6}$/), z.literal("transparent")])
      .describe("Padding colour for contain, as #rrggbb, or transparent."),
    marginPct: z
      .number()
      .min(0)
      .max(20)
      .describe(
        "contain only: empty margin on each side, as a percentage of the canvas.",
      ),
  })
  .describe("Fit the image to an aspect ratio by cropping or padding.");

export type FitOptions = z.infer<typeof fitOptionsSchema>;

export const fitCapability = defineCapability<"image", "image", FitOptions>({
  id: "image.fit",
  input: "image",
  output: "image",
  optionsSchema: fitOptionsSchema,
  async run(value, options, ctx) {
    const plan = planFit(value.pixels.width, value.pixels.height, options);
    const pixels = await ctx.resources.raster.compose({
      source: value.pixels,
      sourceRect: plan.sourceRect,
      width: plan.width,
      height: plan.height,
      drawRect: plan.drawRect,
      background:
        options.background === "transparent" ? null : options.background,
    });
    return { ...value, pixels };
  },
});
