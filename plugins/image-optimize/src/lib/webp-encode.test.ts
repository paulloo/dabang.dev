/**
 * @file Regression guard for the WebP encoder.
 *
 * The previous encoder (a from-scratch Rust VP8 implementation) emitted corrupt
 * bitstreams on roughly 3-5% of high-entropy inputs — noisy phone camera photos
 * in particular — which decoded into garbled macroblocks. Its own unit tests
 * never caught it because they only ever encoded small synthetic gradients.
 *
 * So this test encodes the content class that actually broke: dark, grainy,
 * high-entropy frames, across the quality and method ranges we expose. It then
 * decodes the result and compares per-macroblock mean luma against the source.
 * Ordinary lossy compression barely moves a block's mean; a desynced VP8
 * bool-decoder moves it a lot, which is what separates "compressed" from
 * "garbled".
 *
 * Declared inline rather than inherited from vite.config.ts so it also holds
 * when vitest runs from the repo root.
 *
 * @vitest-environment happy-dom
 */
import decodeWebp from "@jsquash/webp/decode";
import encodeWebp from "@jsquash/webp/encode";
import { describe, expect, it } from "vitest";
import { installWasmTestEnvironment } from "../test-support/wasm-runtime";
import { METHOD_RANGE, toWebpOptions } from "./encode-settings";

installWasmTestEnvironment();

const WIDTH = 320;
const HEIGHT = 240;

function nextRandom(state: { value: number }): number {
  // xorshift32: deterministic, so a failure is always reproducible.
  let x = state.value;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  state.value = x >>> 0;
  return state.value / 0xffffffff;
}

/**
 * Dark, grainy frame with a smooth luminance ramp — a stand-in for a low-light
 * phone shot, which is the highest-entropy input this tool realistically sees.
 */
function noisyFrame(seed: number, base: number, noiseAmplitude: number) {
  const state = { value: seed >>> 0 || 1 };
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      const noise = (nextRandom(state) * 2 - 1) * noiseAmplitude;
      const luma = base + 30 * Math.sin((x / WIDTH) * 5) + noise;
      const i = (y * WIDTH + x) * 4;
      data[i] = luma;
      data[i + 1] = luma * 1.1;
      data[i + 2] = luma * 1.4;
      data[i + 3] = 255;
    }
  }
  return { data, width: WIDTH, height: HEIGHT } as ImageData;
}

/** Smooth, lightly-grained frame — compressible, like an ordinary photo. */
function photoFrame(seed: number) {
  const state = { value: seed >>> 0 || 1 };
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      const luma =
        100 +
        90 * Math.sin((x / WIDTH) * 3.1) * Math.cos((y / HEIGHT) * 2.3) +
        (nextRandom(state) * 2 - 1) * 6;
      const i = (y * WIDTH + x) * 4;
      data[i] = luma;
      data[i + 1] = luma * 1.1;
      data[i + 2] = luma * 1.4;
      data[i + 3] = 255;
    }
  }
  return { data, width: WIDTH, height: HEIGHT } as ImageData;
}

function meanLuma(
  data: Uint8ClampedArray,
  blockX: number,
  blockY: number,
): number {
  let sum = 0;
  let count = 0;
  for (let y = blockY; y < Math.min(blockY + 16, HEIGHT); y += 1) {
    for (let x = blockX; x < Math.min(blockX + 16, WIDTH); x += 1) {
      const i = (y * WIDTH + x) * 4;
      sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      count += 1;
    }
  }
  return sum / count;
}

/** Share of 16x16 macroblocks whose mean luma moved by more than 30. */
function damagedMacroblockShare(
  source: Uint8ClampedArray,
  decoded: Uint8ClampedArray,
): number {
  let damaged = 0;
  let total = 0;
  for (let blockY = 0; blockY < HEIGHT; blockY += 16) {
    for (let blockX = 0; blockX < WIDTH; blockX += 16) {
      const before = meanLuma(source, blockX, blockY);
      const after = meanLuma(decoded, blockX, blockY);
      if (Math.abs(before - after) > 30) damaged += 1;
      total += 1;
    }
  }
  return damaged / total;
}

async function roundTrip(frame: ImageData, quality: number, method: number) {
  const encoded = await encodeWebp(
    frame,
    toWebpOptions({ quality, method, useSharpYuv: false }),
  );

  // Sanity-check the container before trusting the decoder: RIFF....WEBP.
  const header = new Uint8Array(encoded, 0, 12);
  const tag = (offset: number) =>
    String.fromCharCode(...header.subarray(offset, offset + 4));
  expect(tag(0)).toBe("RIFF");
  expect(tag(8)).toBe("WEBP");

  const decoded = await decodeWebp(encoded);
  expect(decoded.width).toBe(WIDTH);
  expect(decoded.height).toBe(HEIGHT);
  return damagedMacroblockShare(frame.data, decoded.data);
}

describe("libwebp round trip", () => {
  it.each([
    { label: "low-light grain", base: 22, noiseAmplitude: 30, seed: 0x9e3779b9 },
    { label: "mid grey grain", base: 120, noiseAmplitude: 50, seed: 0x85ebca6b },
    { label: "bright fine grain", base: 200, noiseAmplitude: 15, seed: 0xc2b2ae35 },
  ])(
    "keeps $label intact across the exposed quality range",
    async ({ base, noiseAmplitude, seed }) => {
      const frame = noisyFrame(seed, base, noiseAmplitude);
      for (const quality of [1, 20, 50, 82, 95, 100]) {
        const damaged = await roundTrip(frame, quality, 4);
        expect(
          damaged,
          `quality ${quality} garbled ${(damaged * 100).toFixed(1)}% of macroblocks`,
        ).toBe(0);
      }
    },
    60_000,
  );

  it(
    "keeps output intact across the exposed method range",
    async () => {
      const frame = noisyFrame(0x9e3779b9, 22, 30);
      for (
        let method = METHOD_RANGE.min;
        method <= METHOD_RANGE.max;
        method += 1
      ) {
        const damaged = await roundTrip(frame, 82, method);
        expect(
          damaged,
          `method ${method} garbled ${(damaged * 100).toFixed(1)}% of macroblocks`,
        ).toBe(0);
      }
    },
    60_000,
  );

  // toWebpOptions maps onto libwebp's snake_case WebPConfig fields. A typo
  // there would be silently ignored — the encoder would just use its defaults
  // and every test above would still pass. These assert the knobs bite.
  it(
    "actually applies quality, method and sharp YUV",
    async () => {
      // Compressible content on purpose: `method` is an encoder-effort knob,
      // and effort only buys anything where there is redundancy to find. On
      // incompressible grain the sizes barely move (measured: 31250B at
      // method 0 vs 32328B at method 6), so grain can't test this.
      const frame = photoFrame(0x9e3779b9);
      const encode = (settings: {
        quality: number;
        method: number;
        useSharpYuv: boolean;
      }) => encodeWebp(frame, toWebpOptions(settings));

      const low = await encode({ quality: 20, method: 4, useSharpYuv: false });
      const high = await encode({ quality: 95, method: 4, useSharpYuv: false });
      expect(low.byteLength).toBeLessThan(high.byteLength);

      const fastest = await encode({ quality: 82, method: 0, useSharpYuv: false });
      const smallest = await encode({ quality: 82, method: 6, useSharpYuv: false });
      expect(smallest.byteLength).toBeLessThan(fastest.byteLength);

      const plainYuv = await encode({ quality: 82, method: 4, useSharpYuv: false });
      const sharpYuv = await encode({ quality: 82, method: 4, useSharpYuv: true });
      expect(new Uint8Array(sharpYuv)).not.toEqual(new Uint8Array(plainYuv));
    },
    60_000,
  );

  it(
    "preserves the alpha channel",
    async () => {
      // The previous encoder hardcoded has_alpha=false and never wrote an ALPH
      // chunk, silently flattening transparent PNGs.
      const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
      for (let i = 0; i < WIDTH * HEIGHT; i += 1) {
        data[i * 4] = 220;
        data[i * 4 + 1] = 40;
        data[i * 4 + 2] = 40;
        data[i * 4 + 3] = i % 2 === 0 ? 0 : 255;
      }
      const frame = { data, width: WIDTH, height: HEIGHT } as ImageData;

      const encoded = await encodeWebp(
        frame,
        toWebpOptions({ quality: 90, method: 4, useSharpYuv: false }),
      );
      const decoded = await decodeWebp(encoded);

      const alphas = new Set<number>();
      for (let i = 3; i < decoded.data.length; i += 4) {
        alphas.add(decoded.data[i]);
      }
      expect(alphas.has(0)).toBe(true);
      expect(alphas.has(255)).toBe(true);
    },
    60_000,
  );
});
