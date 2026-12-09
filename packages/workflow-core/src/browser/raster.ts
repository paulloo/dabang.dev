import type { Pixels } from "@repo/image-core/pixels";
import type { Raster } from "../capability";
import { failure } from "../errors";

function context(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw failure("internal_error");
  return ctx;
}

export function createCanvasRaster(): Raster {
  return {
    async compose({ source, sourceRect, width, height, drawRect, background }) {
      const sourceCanvas = new OffscreenCanvas(source.width, source.height);
      context(sourceCanvas).putImageData(
        new ImageData(source.data, source.width, source.height),
        0,
        0,
      );

      const target = new OffscreenCanvas(width, height);
      const ctx = context(target);
      if (background) {
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, width, height);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(
        sourceCanvas,
        sourceRect.x,
        sourceRect.y,
        sourceRect.width,
        sourceRect.height,
        drawRect.x,
        drawRect.y,
        drawRect.width,
        drawRect.height,
      );
      const out = ctx.getImageData(0, 0, width, height);
      return {
        data: out.data as Uint8ClampedArray<ArrayBuffer>,
        width,
        height,
      } satisfies Pixels;
    },
  };
}
