import { gaussianBlur } from "./blur";
import { assertPixels, clonePixels, type Pixels } from "./pixels";

/**
 * @file Unsharp mask.
 *
 * Sharpening is not a separate algorithm — it is the blur run backwards:
 * whatever a blur removed was the detail, so adding that difference back
 * amplifies it. One well-built blur primitive powers both tools.
 */

export type SharpenParams = {
  /** Blur sigma used to build the mask. Larger radii sharpen coarser features. */
  radius: number;
  /** How much of the detail difference to add back. 1 doubles local contrast. */
  amount: number;
  /**
   * Minimum channel difference (0–255) before a pixel is touched.
   *
   * Flat regions like sky or skin carry sensor noise at very low amplitude;
   * without a threshold the mask amplifies exactly that noise and the image
   * looks gritty rather than crisp.
   */
  threshold: number;
};

/**
 * Returns new pixels sharpened per `params`. The input is never modified.
 *
 * Alpha is copied through untouched: sharpening the alpha channel would eat into
 * anti-aliased edges and leave a visible fringe on cut-outs.
 */
export function unsharpMask(source: Pixels, params: SharpenParams): Pixels {
  assertPixels(source);
  const { radius, amount, threshold } = params;
  if (!(amount > 0) || !(radius > 0)) return clonePixels(source);

  const blurred = gaussianBlur(source, radius);
  const src = source.data;
  const mask = blurred.data;
  const out = new Uint8ClampedArray(src.length);

  for (let i = 0; i < src.length; i += 4) {
    for (let channel = 0; channel < 3; channel += 1) {
      const p = i + channel;
      const difference = src[p] - mask[p];
      // Uint8ClampedArray clamps to 0–255 on assignment, so overshoot from a
      // high amount is handled without an explicit clamp.
      out[p] =
        Math.abs(difference) < threshold ? src[p] : src[p] + amount * difference;
    }
    out[i + 3] = src[i + 3];
  }

  return { data: out, width: source.width, height: source.height };
}
