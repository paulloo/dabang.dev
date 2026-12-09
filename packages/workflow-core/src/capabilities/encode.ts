import { z } from "zod";
import { defineCapability } from "../capability";
import { failure } from "../errors";
import { FORMAT_INFO, withExtension } from "../filename";

export const MIN_QUALITY = 0.5;
export const QUALITY_STEP = 0.05;

export const encodeOptionsSchema = z
  .object({
    format: z.enum(["jpeg", "png", "webp"]).describe("Output file format."),
    quality: z
      .number()
      .min(MIN_QUALITY)
      .max(1)
      .describe("Lossy quality from 0.5 to 1; ignored for PNG."),
    background: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .describe("Colour behind transparent pixels for JPEG, as #rrggbb."),
    maxBytes: z
      .number()
      .int()
      .positive()
      .optional()
      .describe(
        "Upper bound on the output size; quality is lowered step by step to fit.",
      ),
  })
  .describe(
    "Encode pixels into an image file. Metadata such as EXIF is not carried over.",
  );

export type EncodeOptions = z.infer<typeof encodeOptionsSchema>;

export async function encodeWithLimit(
  encodeAt: (quality: number) => Promise<Uint8Array<ArrayBuffer>>,
  quality: number,
  maxBytes: number | undefined,
  qualityAware: boolean,
): Promise<Uint8Array<ArrayBuffer>> {
  let current = quality;
  for (;;) {
    const bytes = await encodeAt(current);
    if (maxBytes === undefined || bytes.byteLength <= maxBytes) return bytes;
    // Rounded to avoid 0.8500000001-style drift skipping the 0.5 floor.
    const next = Math.round((current - QUALITY_STEP) * 100) / 100;
    if (!qualityAware || next < MIN_QUALITY) {
      throw failure("size_limit_unreachable");
    }
    current = next;
  }
}

export const encodeCapability = defineCapability<
  "image",
  "bytes",
  EncodeOptions
>({
  id: "image.encode",
  input: "image",
  output: "bytes",
  optionsSchema: encodeOptionsSchema,
  async run(value, options, ctx) {
    const info = FORMAT_INFO[options.format];
    const data = await encodeWithLimit(
      (quality) =>
        ctx.resources.codecs.encode(value.pixels, options.format, {
          quality,
          background: options.background,
        }),
      options.quality,
      options.maxBytes,
      options.format !== "png",
    );
    return {
      kind: "bytes",
      name: withExtension(value.name, info.ext),
      mime: info.mime,
      data,
    };
  },
});
