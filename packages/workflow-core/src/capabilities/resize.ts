import { z } from "zod";
import { defineCapability } from "../capability";
import { planResize } from "../geometry";

export const resizeOptionsSchema = z
  .object({
    longSide: z
      .number()
      .int()
      .min(64)
      .max(8192)
      .describe("Target length of the longer side, in pixels."),
    upscale: z
      .boolean()
      .describe(
        "Enlarge images smaller than the target. Off keeps them as-is.",
      ),
  })
  .describe("Resize so the longer side matches the target.");

export type ResizeOptions = z.infer<typeof resizeOptionsSchema>;

export const resizeCapability = defineCapability<
  "image",
  "image",
  ResizeOptions
>({
  id: "image.resize",
  input: "image",
  output: "image",
  optionsSchema: resizeOptionsSchema,
  async run(value, options, ctx) {
    const { width, height } = value.pixels;
    const plan = planResize(width, height, options);
    const upscaleSkipped = value.upscaleSkipped || plan.skipped;
    if (plan.width === width && plan.height === height) {
      return { ...value, upscaleSkipped };
    }
    const pixels = await ctx.resources.raster.compose({
      source: value.pixels,
      sourceRect: { x: 0, y: 0, width, height },
      width: plan.width,
      height: plan.height,
      drawRect: { x: 0, y: 0, width: plan.width, height: plan.height },
      background: null,
    });
    return { ...value, pixels, upscaleSkipped };
  },
});
