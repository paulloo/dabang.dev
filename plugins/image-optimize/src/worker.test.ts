/**
 * @file End-to-end cover for the worker pipeline: Rust/Wasm decode + Exif
 * orientation + Lanczos3 resize, handed to libwebp for encoding.
 *
 * Exercises the real modules rather than mocks, because the failure modes worth
 * catching here are wiring ones — the order in which the Wasm handle is
 * consumed, the RGBA-to-ImageData hand-off, buffer ownership — none of which a
 * mocked codec would reproduce.
 *
 * Declared inline rather than inherited from vite.config.ts so it also holds
 * when vitest runs from the repo root. worker.ts installs `self.onmessage` at
 * import time, which needs a worker-ish global.
 *
 * @vitest-environment happy-dom
 */
import decodeWebp from "@jsquash/webp/decode";
import { describe, expect, it } from "vitest";
import { DEFAULT_ENCODE_SETTINGS } from "./lib/encode-settings";
import { installWasmTestEnvironment } from "./test-support/wasm-runtime";
import { resize } from "./worker";

installWasmTestEnvironment();

/**
 * Minimal uncompressed 24-bit BMP. Hand-rolled so the test needs no encoder of
 * its own, and it exercises a non-JPEG path through the Wasm core.
 */
function bmp(
  width: number,
  height: number,
  pixel: (x: number, y: number) => [number, number, number],
): ArrayBuffer {
  const rowStride = Math.ceil((width * 3) / 4) * 4;
  const pixelBytes = rowStride * height;
  const offset = 14 + 40;
  const buffer = new ArrayBuffer(offset + pixelBytes);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  bytes[0] = 0x42; // "B"
  bytes[1] = 0x4d; // "M"
  view.setUint32(2, buffer.byteLength, true);
  view.setUint32(10, offset, true);

  view.setUint32(14, 40, true); // BITMAPINFOHEADER size
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(26, 1, true); // planes
  view.setUint16(28, 24, true); // bits per pixel
  view.setUint32(34, pixelBytes, true);

  for (let y = 0; y < height; y += 1) {
    // BMP rows are stored bottom-up.
    const row = offset + (height - 1 - y) * rowStride;
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = pixel(x, y);
      bytes[row + x * 3] = b;
      bytes[row + x * 3 + 1] = g;
      bytes[row + x * 3 + 2] = r;
    }
  }
  return buffer;
}

const gradient = (x: number, y: number): [number, number, number] => [
  (x * 3) % 256,
  (y * 5) % 256,
  (x + y) % 256,
];

describe("worker resize pipeline", () => {
  it(
    "decodes, resizes and encodes to a decodable WebP",
    async () => {
      const result = await resize({
        fileBytes: bmp(200, 100, gradient),
        targetWidth: 100,
        encode: DEFAULT_ENCODE_SETTINGS,
      });

      expect(result.width).toBe(100);
      expect(result.height).toBe(50);

      const decoded = await decodeWebp(result.bytes.buffer as ArrayBuffer);
      expect(decoded.width).toBe(100);
      expect(decoded.height).toBe(50);
    },
    60_000,
  );

  it(
    "rounds the scaled height rather than truncating it",
    async () => {
      // 90 * 100 / 200 = 45 exactly; 91 * 100 / 200 = 45.5, which must round up.
      const result = await resize({
        fileBytes: bmp(200, 91, gradient),
        targetWidth: 100,
        encode: DEFAULT_ENCODE_SETTINGS,
      });
      expect(result.height).toBe(46);
    },
    60_000,
  );

  it(
    "surfaces the Wasm core's message for unsupported input",
    async () => {
      await expect(
        resize({
          fileBytes: new TextEncoder().encode("definitely not an image").buffer,
          targetWidth: 100,
          encode: DEFAULT_ENCODE_SETTINGS,
        }),
      ).rejects.toThrow(/仅支持/);
    },
    60_000,
  );

  it(
    "rejects encode settings before touching the codec",
    async () => {
      await expect(
        resize({
          fileBytes: bmp(20, 10, gradient),
          targetWidth: 10,
          encode: { ...DEFAULT_ENCODE_SETTINGS, method: 99 },
        }),
      ).rejects.toThrow(/压缩强度/);
    },
    60_000,
  );

  it(
    "reports the target width even when the source is smaller",
    async () => {
      const result = await resize({
        fileBytes: bmp(40, 20, gradient),
        targetWidth: 80,
        encode: DEFAULT_ENCODE_SETTINGS,
      });
      expect([result.width, result.height]).toEqual([80, 40]);
    },
    60_000,
  );
});
