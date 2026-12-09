import { afterEach, describe, expect, it, vi } from "vitest";
import type { Pixels } from "@repo/image-core/pixels";
import { BG_ERRORS } from "./errors";
import { resizeMask } from "./mask";
import { cutout } from "./cutout";
import type { SegmentSession } from "./session";

class FakeImageData {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  constructor(data: Uint8ClampedArray, width: number, height: number) {
    this.data = data;
    this.width = width;
    this.height = height;
  }
}

function stubCanvas(options?: { failContext?: boolean }) {
  vi.stubGlobal("ImageData", FakeImageData);
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      width: number;
      height: number;
      pixels: Uint8ClampedArray;
      constructor(width: number, height: number) {
        this.width = width;
        this.height = height;
        this.pixels = new Uint8ClampedArray(width * height * 4);
      }
      getContext() {
        if (options?.failContext) return null;
        return {
          imageSmoothingEnabled: false,
          imageSmoothingQuality: "low" as ImageSmoothingQuality,
          putImageData: (image: FakeImageData) => {
            this.pixels.set(image.data);
          },
          drawImage: (source: { pixels: Uint8ClampedArray }) => {
            this.pixels.set(source.pixels);
          },
          getImageData: () => ({ data: this.pixels }),
        };
      }
    },
  );
}

describe("resizeMask", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("throws canvasUnsupported when 2d context is unavailable", () => {
    stubCanvas({ failContext: true });
    expect(() => resizeMask(new Uint8ClampedArray([0, 255]), 2, 2, 1)).toThrow(
      BG_ERRORS.canvasUnsupported,
    );
  });

  it("copies grayscale mask through OffscreenCanvas at target dimensions", () => {
    stubCanvas();
    const resized = resizeMask(
      new Uint8ClampedArray([0, 255, 64, 128]),
      2,
      2,
      2,
    );
    expect(Array.from(resized)).toEqual([0, 255, 64, 128]);
  });
});

describe("cutout", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("infers, normalizes, resizes mask, and composites transparent pixels", async () => {
    stubCanvas();
    const session: SegmentSession = {
      backend: "wasm",
      fallbackReason: null,
      infer: vi.fn(async () => ({
        output: new Float32Array([0, 1, 2, 3]),
        size: 2,
      })),
      release: vi.fn(async () => undefined),
    };
    const pixels: Pixels = {
      data: new Uint8ClampedArray([
        10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255, 100, 110, 120, 255,
      ]),
      width: 2,
      height: 2,
    };

    const result = await cutout(session, pixels);

    expect(session.infer).toHaveBeenCalledWith(pixels.data, 2, 2);
    expect(result.width).toBe(2);
    expect(result.height).toBe(2);
    expect(Array.from(result.data)).toEqual([
      10, 20, 30, 0, 40, 50, 60, 85, 70, 80, 90, 170, 100, 110, 120, 255,
    ]);
  });
});
