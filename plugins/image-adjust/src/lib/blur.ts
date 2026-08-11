import { assertPixels, clonePixels, type Pixels } from "./pixels";

/**
 * @file Separable box-blur approximation of a Gaussian.
 *
 * Three box passes converge on a Gaussian closely enough that the difference is
 * invisible, and each pass is a running sum — so the cost is O(width × height)
 * and completely independent of the radius. A literal Gaussian convolution would
 * be O(width × height × sigma), which falls apart at the radii this tool offers.
 *
 * Deliberately not `ctx.filter = "blur(Npx)"`: that samples transparent black
 * outside the canvas, so every edge of the image fades out — a vignette artefact
 * that has to be worked around with padding and cropping. Here the sampler
 * clamps to the edge pixel instead, and being plain arithmetic it is unit
 * testable and identical across browsers.
 */

/** Number of box passes. Three is the usual quality/cost sweet spot. */
const PASSES = 3;

/**
 * Box widths whose successive application approximates a Gaussian of `sigma`,
 * per W.M. Wells, "Efficient synthesis of Gaussian filters by cascaded uniform
 * filters". Widths are forced odd so each box is symmetric about its centre.
 *
 * Exported for tests: getting these wrong is silent — the blur still looks like
 * a blur, just not the requested strength.
 */
export function boxSizesForGauss(sigma: number, passes: number = PASSES): number[] {
  if (!(sigma > 0) || passes <= 0) return new Array(Math.max(0, passes)).fill(1);

  const idealWidth = Math.sqrt((12 * sigma * sigma) / passes + 1);
  let lower = Math.floor(idealWidth);
  if (lower % 2 === 0) lower -= 1;
  const upper = lower + 2;

  const idealCount =
    (12 * sigma * sigma - passes * lower * lower - 4 * passes * lower - 3 * passes) /
    (-4 * lower - 4);
  const count = Math.round(idealCount);

  return Array.from({ length: passes }, (_, index) =>
    index < count ? Math.max(1, lower) : Math.max(1, upper),
  );
}

/**
 * Horizontal box blur with a running sum, clamping to the edge pixel outside the
 * image. Operates on interleaved premultiplied RGBA floats.
 */
function boxBlurHorizontal(
  src: Float32Array,
  dst: Float32Array,
  width: number,
  height: number,
  radius: number,
): void {
  if (radius <= 0) {
    dst.set(src);
    return;
  }
  const norm = 1 / (radius * 2 + 1);

  for (let y = 0; y < height; y += 1) {
    const row = y * width * 4;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let sumA = 0;

    // Seed the window over [-radius, radius], clamped into the row.
    for (let offset = -radius; offset <= radius; offset += 1) {
      const x = offset < 0 ? 0 : offset >= width ? width - 1 : offset;
      const p = row + x * 4;
      sumR += src[p];
      sumG += src[p + 1];
      sumB += src[p + 2];
      sumA += src[p + 3];
    }

    for (let x = 0; x < width; x += 1) {
      const o = row + x * 4;
      dst[o] = sumR * norm;
      dst[o + 1] = sumG * norm;
      dst[o + 2] = sumB * norm;
      dst[o + 3] = sumA * norm;

      const leaving = x - radius;
      const entering = x + radius + 1;
      const pOut =
        row + (leaving < 0 ? 0 : leaving >= width ? width - 1 : leaving) * 4;
      const pIn =
        row + (entering < 0 ? 0 : entering >= width ? width - 1 : entering) * 4;

      sumR += src[pIn] - src[pOut];
      sumG += src[pIn + 1] - src[pOut + 1];
      sumB += src[pIn + 2] - src[pOut + 2];
      sumA += src[pIn + 3] - src[pOut + 3];
    }
  }
}

/** Vertical counterpart of {@link boxBlurHorizontal}. */
function boxBlurVertical(
  src: Float32Array,
  dst: Float32Array,
  width: number,
  height: number,
  radius: number,
): void {
  if (radius <= 0) {
    dst.set(src);
    return;
  }
  const norm = 1 / (radius * 2 + 1);
  const stride = width * 4;

  for (let x = 0; x < width; x += 1) {
    const column = x * 4;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let sumA = 0;

    for (let offset = -radius; offset <= radius; offset += 1) {
      const y = offset < 0 ? 0 : offset >= height ? height - 1 : offset;
      const p = y * stride + column;
      sumR += src[p];
      sumG += src[p + 1];
      sumB += src[p + 2];
      sumA += src[p + 3];
    }

    for (let y = 0; y < height; y += 1) {
      const o = y * stride + column;
      dst[o] = sumR * norm;
      dst[o + 1] = sumG * norm;
      dst[o + 2] = sumB * norm;
      dst[o + 3] = sumA * norm;

      const leaving = y - radius;
      const entering = y + radius + 1;
      const pOut =
        (leaving < 0 ? 0 : leaving >= height ? height - 1 : leaving) * stride +
        column;
      const pIn =
        (entering < 0 ? 0 : entering >= height ? height - 1 : entering) * stride +
        column;

      sumR += src[pIn] - src[pOut];
      sumG += src[pIn + 1] - src[pOut + 1];
      sumB += src[pIn + 2] - src[pOut + 2];
      sumA += src[pIn + 3] - src[pOut + 3];
    }
  }
}

/**
 * Premultiplies RGB by alpha.
 *
 * Without this, the RGB of fully transparent pixels — conventionally (0,0,0) —
 * gets averaged into their visible neighbours, ringing every soft edge in a PNG
 * with a dark halo. The pixels are invisible; their colour is not.
 */
function toPremultiplied(data: Uint8ClampedArray): Float32Array {
  const out = new Float32Array(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3];
    const scale = alpha / 255;
    out[i] = data[i] * scale;
    out[i + 1] = data[i + 1] * scale;
    out[i + 2] = data[i + 2] * scale;
    out[i + 3] = alpha;
  }
  return out;
}

function fromPremultiplied(src: Float32Array, out: Uint8ClampedArray): void {
  for (let i = 0; i < src.length; i += 4) {
    const alpha = src[i + 3];
    if (alpha <= 0) {
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
      out[i + 3] = 0;
      continue;
    }
    const scale = 255 / alpha;
    // Uint8ClampedArray rounds and clamps on assignment, so no manual clamp.
    out[i] = src[i] * scale;
    out[i + 1] = src[i + 1] * scale;
    out[i + 2] = src[i + 2] * scale;
    out[i + 3] = alpha;
  }
}

/**
 * Blurs `source` by `sigma` pixels, returning new pixels — the input is never
 * modified.
 *
 * A `sigma` of zero (or less) yields a plain copy, which keeps the caller's
 * "radius 0 means off" slider honest.
 */
export function gaussianBlur(source: Pixels, sigma: number): Pixels {
  assertPixels(source);
  if (!(sigma > 0)) return clonePixels(source);

  const { width, height } = source;
  const buffer = toPremultiplied(source.data);
  const scratch = new Float32Array(buffer.length);

  // Each pass goes buffer -> scratch (horizontal) -> buffer (vertical), so the
  // result always lands back in `buffer` and no swapping is needed.
  for (const size of boxSizesForGauss(sigma)) {
    const radius = (size - 1) / 2;
    boxBlurHorizontal(buffer, scratch, width, height, radius);
    boxBlurVertical(scratch, buffer, width, height, radius);
  }

  const out = new Uint8ClampedArray(source.data.length);
  fromPremultiplied(buffer, out);
  return { data: out, width, height };
}
