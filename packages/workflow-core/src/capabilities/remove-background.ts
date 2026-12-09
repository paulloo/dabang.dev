import { z } from "zod";
import { defineCapability } from "../capability";
import { failure } from "../errors";

export const removeBackgroundOptionsSchema = z
  .object({})
  .describe("Cut out the main subject; the background becomes transparent.");

export type RemoveBackgroundOptions = z.infer<
  typeof removeBackgroundOptionsSchema
>;

export const removeBackgroundCapability = defineCapability<
  "image",
  "image",
  RemoveBackgroundOptions
>({
  id: "image.remove-background",
  input: "image",
  output: "image",
  optionsSchema: removeBackgroundOptionsSchema,
  async run(value, _options, ctx) {
    const segmenter = ctx.resources.segmenter;
    if (!segmenter) throw failure("model_not_ready");
    return { ...value, pixels: await segmenter.cutout(value.pixels) };
  },
});
