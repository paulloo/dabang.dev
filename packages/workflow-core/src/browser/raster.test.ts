import { afterEach, describe, expect, it, vi } from "vitest";
import { codeOf } from "../errors";
import { createCanvasRaster } from "./raster";

describe("createCanvasRaster", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function installCanvasStub(nullContext = false) {
    const contexts: {
      canvasWidth: number;
      canvasHeight: number;
      fillStyle: string;
      imageSmoothingEnabled: boolean;
      imageSmoothingQuality: string;
      putImageData: ReturnType<typeof vi.fn>;
      fillRect: ReturnType<typeof vi.fn>;
      drawImage: ReturnType<typeof vi.fn>;
      getImageData: ReturnType<typeof vi.fn>;
    }[] = [];

    vi.stubGlobal(
      "ImageData",
      class {
        constructor(
          public data: Uint8ClampedArray,
          public width: number,
          public height: number,
        ) {}
      },
    );

    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        constructor(
          public width: number,
          public height: number,
        ) {}
        getContext() {
          if (nullContext) return null;
          const ctx = {
            canvasWidth: this.width,
            canvasHeight: this.height,
            fillStyle: "",
            imageSmoothingEnabled: false,
            imageSmoothingQuality: "low",
            putImageData: vi.fn(),
            fillRect: vi.fn(),
            drawImage: vi.fn(),
            getImageData: vi.fn(
              (_x: number, _y: number, w: number, h: number) => ({
                data: new Uint8ClampedArray(w * h * 4),
                width: w,
                height: h,
              }),
            ),
          };
          contexts.push(ctx);
          return ctx;
        }
      },
    );

    return contexts;
  }

  it("fills background when provided and draws with high-quality smoothing", async () => {
    const contexts = installCanvasStub();
    const raster = createCanvasRaster();
    const source = {
      data: new Uint8ClampedArray(
        10 * 10 * 4,
      ) as Uint8ClampedArray<ArrayBuffer>,
      width: 10,
      height: 10,
    };

    const result = await raster.compose({
      source,
      sourceRect: { x: 1, y: 2, width: 8, height: 6 },
      width: 20,
      height: 20,
      drawRect: { x: 2, y: 4, width: 16, height: 12 },
      background: "#ffffff",
    });

    expect([result.width, result.height]).toEqual([20, 20]);
    expect(contexts).toHaveLength(2);
    expect(contexts[0]!.putImageData).toHaveBeenCalledTimes(1);

    const targetCtx = contexts[1]!;
    expect(targetCtx.fillStyle).toBe("#ffffff");
    expect(targetCtx.fillRect).toHaveBeenCalledWith(0, 0, 20, 20);
    expect(targetCtx.imageSmoothingEnabled).toBe(true);
    expect(targetCtx.imageSmoothingQuality).toBe("high");
    expect(targetCtx.drawImage).toHaveBeenCalledWith(
      expect.objectContaining({ width: 10, height: 10 }),
      1,
      2,
      8,
      6,
      2,
      4,
      16,
      12,
    );
  });

  it("skips background fill when background is null", async () => {
    const contexts = installCanvasStub();
    const raster = createCanvasRaster();
    const source = {
      data: new Uint8ClampedArray(4 * 4 * 4) as Uint8ClampedArray<ArrayBuffer>,
      width: 4,
      height: 4,
    };

    await raster.compose({
      source,
      sourceRect: { x: 0, y: 0, width: 4, height: 4 },
      width: 8,
      height: 8,
      drawRect: { x: 0, y: 0, width: 8, height: 8 },
      background: null,
    });

    expect(contexts[1]!.fillRect).not.toHaveBeenCalled();
  });

  it("throws wf:internal_error if 2d context is unavailable", async () => {
    installCanvasStub(true);
    const raster = createCanvasRaster();
    const source = {
      data: new Uint8ClampedArray(4) as Uint8ClampedArray<ArrayBuffer>,
      width: 1,
      height: 1,
    };

    await expect(
      raster.compose({
        source,
        sourceRect: { x: 0, y: 0, width: 1, height: 1 },
        width: 1,
        height: 1,
        drawRect: { x: 0, y: 0, width: 1, height: 1 },
        background: null,
      }),
    ).rejects.toSatisfy((err: unknown) => codeOf(err) === "internal_error");
  });
});
