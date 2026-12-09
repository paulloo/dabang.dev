import type { Pixels } from "@repo/image-core/pixels";
import type { Codecs, Raster, Resources } from "../capability";
import type { ImageValue } from "../kinds";

export function fakePixels(width: number, height: number): Pixels {
  // 4-byte buffer: dimension-only fakes do not allocate full bitmaps; pixel-level tests build their own.
  return {
    data: new Uint8ClampedArray(4) as Uint8ClampedArray<ArrayBuffer>,
    width,
    height,
  };
}

export function solidPixels(
  width: number,
  height: number,
  rgba: readonly [number, number, number, number],
): Pixels {
  const data = new Uint8ClampedArray(
    width * height * 4,
  ) as Uint8ClampedArray<ArrayBuffer>;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = rgba[0];
    data[i + 1] = rgba[1];
    data[i + 2] = rgba[2];
    data[i + 3] = rgba[3];
  }
  return { data, width, height };
}

export function imageValue(width: number, height: number): ImageValue {
  return {
    kind: "image",
    name: "photo.jpg",
    pixels: fakePixels(width, height),
    upscaleSkipped: false,
  };
}

export type ComposeCall = Parameters<Raster["compose"]>[0];

export function fakeRaster(): Raster & { calls: ComposeCall[] } {
  const calls: ComposeCall[] = [];
  return {
    calls,
    async compose(input) {
      calls.push(input);
      return fakePixels(input.width, input.height);
    },
  };
}

function parseHexRgba(hex: string): readonly [number, number, number, number] {
  const r = Number.parseInt(hex.slice(1, 3), 16);
  const g = Number.parseInt(hex.slice(3, 5), 16);
  const b = Number.parseInt(hex.slice(5, 7), 16);
  return [r, g, b, 255];
}

/** Pixel-writing raster stand-in for testing padding colours without OffscreenCanvas. */
export function pixelRaster(): Raster {
  return {
    async compose({ source, sourceRect, width, height, drawRect, background }) {
      const fill = background
        ? parseHexRgba(background)
        : ([0, 0, 0, 0] as const);
      const result = solidPixels(width, height, fill);
      for (let dy = 0; dy < drawRect.height; dy += 1) {
        for (let dx = 0; dx < drawRect.width; dx += 1) {
          const sx =
            sourceRect.x +
            Math.min(
              sourceRect.width - 1,
              Math.floor((dx * sourceRect.width) / drawRect.width),
            );
          const sy =
            sourceRect.y +
            Math.min(
              sourceRect.height - 1,
              Math.floor((dy * sourceRect.height) / drawRect.height),
            );
          const si = (sy * source.width + sx) * 4;
          const di = ((drawRect.y + dy) * width + (drawRect.x + dx)) * 4;
          result.data[di] = source.data[si]!;
          result.data[di + 1] = source.data[si + 1]!;
          result.data[di + 2] = source.data[si + 2]!;
          result.data[di + 3] = source.data[si + 3]!;
        }
      }
      return result;
    },
  };
}

/** Encoded size shrinks linearly with quality: bytesAtFull * quality. */
export function fakeCodecs(
  options: {
    decodeTo?: [number, number];
    bytesAtFull?: number;
    failDecode?: boolean;
  } = {},
): Codecs & {
  encodeCalls: { format: string; quality: number; background: string }[];
} {
  const encodeCalls: { format: string; quality: number; background: string }[] =
    [];
  return {
    encodeCalls,
    async decode() {
      if (options.failDecode) throw new Error("bad image");
      const [w, h] = options.decodeTo ?? [3000, 2000];
      return { pixels: fakePixels(w, h), clamped: false };
    },
    async encode(_pixels, format, { quality, background }) {
      encodeCalls.push({ format, quality, background });
      const size = Math.round(
        (options.bytesAtFull ?? 1000) * (format === "png" ? 1 : quality),
      );
      return new Uint8Array(size);
    },
  };
}

export function fakeResources(overrides: Partial<Resources> = {}): Resources {
  return {
    raster: fakeRaster(),
    codecs: fakeCodecs(),
    segmenter: null,
    ...overrides,
  };
}
