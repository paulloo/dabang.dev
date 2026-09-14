import type { CoverageMask, PixelRect } from "@repo/image-core/geometry";
import { gaussianBlur, type Pixels } from "@repo/image-core/pixels";
import { pixelate } from "./pixelate";
import type { Effect, Region } from "./regions";
import { shapeToMask } from "./shape-mask";

const HEX_PATTERN = /^#([0-9a-f]{6})$/i;

/** 颜色来自 UI，坏值不该炸掉整次导出——退回黑色，那也是最安全的遮盖色。 */
export function parseHexColor(hex: string): { r: number; g: number; b: number } {
  const match = HEX_PATTERN.exec(hex.trim());
  if (!match) return { r: 0, g: 0, b: 0 };
  const value = Number.parseInt(match[1], 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

export function cropPixels(source: Pixels, bbox: PixelRect): Pixels {
  const data = new Uint8ClampedArray(bbox.width * bbox.height * 4);
  for (let y = 0; y < bbox.height; y += 1) {
    const sourceStart = ((bbox.y + y) * source.width + bbox.x) * 4;
    data.set(source.data.subarray(sourceStart, sourceStart + bbox.width * 4), y * bbox.width * 4);
  }
  return {
    data: data as Uint8ClampedArray<ArrayBuffer>,
    width: bbox.width,
    height: bbox.height,
  };
}

function renderEffect(
  patch: Pixels,
  effect: Effect,
  strength: number,
  color: string,
): Pixels {
  if (effect === "mosaic") return pixelate(patch, strength);
  if (effect === "blur") return gaussianBlur(patch, strength);

  const { r, g, b } = parseHexColor(color);
  const data = new Uint8ClampedArray(patch.data.length);
  for (let index = 0; index < data.length; index += 4) {
    data[index] = r;
    data[index + 1] = g;
    data[index + 2] = b;
    // 纯色块是唯一不可逆的效果，必须完全不透明才谈得上「遮住」。
    data[index + 3] = 255;
  }
  return {
    data: data as Uint8ClampedArray<ArrayBuffer>,
    width: patch.width,
    height: patch.height,
  };
}

/** 就地把 patch 按遮罩混合进 target。target 是调用方自己的副本，改它是安全的。 */
function blendInto(target: Pixels, patch: Pixels, mask: CoverageMask): void {
  const { bbox } = mask;
  for (let y = 0; y < bbox.height; y += 1) {
    for (let x = 0; x < bbox.width; x += 1) {
      const coverage = mask.data[y * bbox.width + x];
      if (coverage === 0) continue;

      const alpha = coverage / 255;
      const targetIndex = ((bbox.y + y) * target.width + (bbox.x + x)) * 4;
      const patchIndex = (y * patch.width + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        target.data[targetIndex + channel] =
          target.data[targetIndex + channel] * (1 - alpha) +
          patch.data[patchIndex + channel] * alpha;
      }
    }
  }
}

/**
 * 依次施加每个区域。列表顺序即叠放顺序，后者覆盖前者。
 *
 * 只克隆一次源图，随后在这份自己的副本上就地写——每个区域各克隆一次整图，
 * 在 24 megapixel 的图上会是 100MB 级别的反复分配。输入始终不被改动。
 */
export function applyRegions(source: Pixels, regions: readonly Region[]): Pixels {
  const result: Pixels = {
    data: new Uint8ClampedArray(source.data) as Uint8ClampedArray<ArrayBuffer>,
    width: source.width,
    height: source.height,
  };

  const size = { width: source.width, height: source.height };
  for (const region of regions) {
    const mask = shapeToMask(region.shape, size);
    if (mask.bbox.width <= 0 || mask.bbox.height <= 0) continue;

    const patch = renderEffect(
      cropPixels(result, mask.bbox),
      region.effect,
      region.strength,
      region.color,
    );
    blendInto(result, patch, mask);
  }

  return result;
}
