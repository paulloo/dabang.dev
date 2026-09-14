import { assertPixels, type Pixels } from "@repo/image-core/pixels";

/**
 * 块内均值马赛克。
 *
 * 与 `blur.ts` 同样按 alpha 加权求均值：全透明像素的 RGB 惯例是 (0,0,0)，
 * 不加权直接平均会把黑色混进可见邻域，让抠图 PNG 的半透明边缘出现黑边。
 *
 * 块对齐到图像原点。调用方传进来的已经是区域的裁剪图，所以「区域原点」与
 * 「图像原点」在这里是同一个——格子不会在区域左边缘被切掉半格。
 *
 * 宽/高不是块大小整数倍时，最右/最下一列（行）会是一个更窄的残块，仍按其
 * 实际像素数求均值并整块写回，不跳过——否则会在覆盖区域边缘留下一条没打码
 * 的窄带。
 */
export function pixelate(source: Pixels, block: number): Pixels {
  assertPixels(source);

  const data = new Uint8ClampedArray(source.data) as Uint8ClampedArray<ArrayBuffer>;
  const size = Math.floor(block);
  if (size <= 1) return { data, width: source.width, height: source.height };

  for (let blockY = 0; blockY < source.height; blockY += size) {
    for (let blockX = 0; blockX < source.width; blockX += size) {
      const maxY = Math.min(blockY + size, source.height);
      const maxX = Math.min(blockX + size, source.width);
      const average = averageBlock(source, blockX, blockY, maxX, maxY);
      writeBlock(data, source.width, blockX, blockY, maxX, maxY, average);
    }
  }

  return { data, width: source.width, height: source.height };
}

type BlockAverage = { r: number; g: number; b: number; a: number };

/** Alpha 加权求一个块的均值颜色，避免全透明像素的黑色 RGB 混入。 */
function averageBlock(
  source: Pixels,
  blockX: number,
  blockY: number,
  maxX: number,
  maxY: number,
): BlockAverage {
  let sumA = 0;
  let sumRA = 0;
  let sumGA = 0;
  let sumBA = 0;
  let count = 0;

  for (let y = blockY; y < maxY; y += 1) {
    for (let x = blockX; x < maxX; x += 1) {
      const index = (y * source.width + x) * 4;
      const alpha = source.data[index + 3];
      sumRA += source.data[index] * alpha;
      sumGA += source.data[index + 1] * alpha;
      sumBA += source.data[index + 2] * alpha;
      sumA += alpha;
      count += 1;
    }
  }

  const a = sumA / count;
  return {
    r: sumA > 0 ? sumRA / sumA : 0,
    g: sumA > 0 ? sumGA / sumA : 0,
    b: sumA > 0 ? sumBA / sumA : 0,
    a,
  };
}

/** 把均值颜色整块写回，覆盖 [blockX, maxX) × [blockY, maxY) 范围内的每个像素。 */
function writeBlock(
  data: Uint8ClampedArray,
  width: number,
  blockX: number,
  blockY: number,
  maxX: number,
  maxY: number,
  average: BlockAverage,
): void {
  for (let y = blockY; y < maxY; y += 1) {
    for (let x = blockX; x < maxX; x += 1) {
      const index = (y * width + x) * 4;
      data[index] = average.r;
      data[index + 1] = average.g;
      data[index + 2] = average.b;
      data[index + 3] = average.a;
    }
  }
}
