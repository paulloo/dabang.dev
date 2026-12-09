import { z } from "zod";
import { defineCapability } from "../capability";
import { failure } from "../errors";

export const decodeOptionsSchema = z
  .object({})
  .describe("Decode an image file into pixels.");

export type DecodeOptions = z.infer<typeof decodeOptionsSchema>;

export const decodeCapability = defineCapability<
  "bytes",
  "image",
  DecodeOptions
>({
  id: "image.decode",
  input: "bytes",
  output: "image",
  optionsSchema: decodeOptionsSchema,
  async run(value, _options, ctx) {
    try {
      const { pixels } = await ctx.resources.codecs.decode(
        value.data,
        value.mime,
      );
      return { kind: "image", name: value.name, pixels, upscaleSkipped: false };
    } catch {
      throw failure("decode_failed");
    }
  },
});
