import type { Pixels } from "@repo/image-core/pixels";
import { resizeMask } from "./mask";
import { composite, normalizeMask } from "./postprocess";
import type { SegmentSession } from "./session";

/**
 * Runs segmentation inference on `pixels` and returns a transparent cutout at
 * the source dimensions.
 */
export async function cutout(
  session: SegmentSession,
  pixels: Pixels,
): Promise<Pixels> {
  const { output, size } = await session.infer(
    pixels.data,
    pixels.width,
    pixels.height,
  );
  const mask = resizeMask(
    normalizeMask(output, size),
    size,
    pixels.width,
    pixels.height,
  );
  const data = composite(pixels.data, mask, pixels.width, pixels.height, {
    kind: "transparent",
  });
  return {
    data: data as Uint8ClampedArray<ArrayBuffer>,
    width: pixels.width,
    height: pixels.height,
  };
}
