import { describe, expect, it } from "vitest";
import type { Pixels } from "@repo/image-core/pixels";
import { pixelate } from "./pixelate";

function makePixels(width: number, height: number, fill: (x: number, y: number) => number[]): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = fill(x, y);
      const index = (y * width + x) * 4;
      data[index] = r;
      data[index + 1] = g;
      data[index + 2] = b;
      data[index + 3] = a;
    }
  }
  return { data: data as Uint8ClampedArray<ArrayBuffer>, width, height };
}

function pixelAt(pixels: Pixels, x: number, y: number): number[] {
  const index = (y * pixels.width + x) * 4;
  return Array.from(pixels.data.slice(index, index + 4));
}

describe("pixelate", () => {
  it("一个 2x2 块内的颜色被替换成块内均值", () => {
    // 左上 2x2：R 通道 0/100/200/0，alpha 全 255（等权）→ 均值 (0+100+200+0)/4 = 75
    const source = makePixels(2, 2, (x, y) => [[0, 100, 200, 0][y * 2 + x], 0, 0, 255]);
    const result = pixelate(source, 2);
    for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      expect(pixelAt(result, x, y)[0]).toBe(75);
    }
  });

  it("块大小为 1 时等同于原图，包括全透明像素的原始 RGB 也不被清零", () => {
    // 单纯的等权、alpha=255 像素在 1x1 块下取均值恒等于自身，无法区分「有无 early
    // return」——所以额外放一个 alpha=0 但 RGB 非零的像素：如果实现不提前返回，会
    // 落到「sumA===0 时 RGB 记 0」的兜底分支，把这个像素的 RGB 清成 0，从而能与
    // 原图区分开，让这个测试具备失败的能力。
    const source = makePixels(3, 3, (x, y) => {
      if (x === 0 && y === 0) return [10, 20, 30, 0];
      return [x * 30, y * 30, 0, 255];
    });
    const result = pixelate(source, 1);
    expect(Array.from(result.data)).toEqual(Array.from(source.data));
  });

  it("边缘残块也被处理——不能留下一条没打码的边", () => {
    // 5 宽 2 高、块 2：最后一列（x=4）是宽度为 1 的残块，但纵向仍是完整的 2 格，
    // 覆盖两个不同的 R 值（100、200）。若实现跳过残块，这两个像素会保持互不相同、
    // 不被拉平；只有真正参与均值计算才会都变成 (100*255+200*255)/(255+255)=150——
    // 这个值是手算常量，不来自被测代码。用单一残块像素做断言无法区分"跳过"与
    // "处理"（1x1 块的均值恒等于自身），所以这里让残块跨两行、值不同。
    const source = makePixels(5, 2, (x, y) => [x === 4 ? (y === 0 ? 100 : 200) : 0, 0, 0, 255]);
    const result = pixelate(source, 2);
    expect(pixelAt(result, 4, 0)[0]).toBe(150);
    expect(pixelAt(result, 4, 1)[0]).toBe(150);
  });

  it("不改动输入", () => {
    // 用统一色块（brief 原始写法）时，均值恒等于原值本身，原地改写和返回新对象
    // 产生的结果完全一样，测试测不出区别。这里改用非均匀的 R 值（同第一个用例），
    // 让块内均值 75 明显不同于任何一个原始像素值，原地改写就能被 `before` 快照
    // 抓到。
    const source = makePixels(2, 2, (x, y) => [[0, 100, 200, 0][y * 2 + x], 0, 0, 255]);
    const before = Array.from(source.data);
    pixelate(source, 2);
    expect(Array.from(source.data)).toEqual(before);
  });

  it("全透明像素不把黑色混进可见邻域", () => {
    // 左半透明黑，右半不透明红。按 alpha 加权后，块色应当偏红而不是被黑拉暗。
    const source = makePixels(2, 1, (x) =>
      x === 0 ? [0, 0, 0, 0] : [255, 0, 0, 255],
    );
    const result = pixelate(source, 2);
    expect(pixelAt(result, 0, 0)[0]).toBe(255);
  });

  it("块大小非正时原样返回，不抛错", () => {
    const source = makePixels(2, 2, () => [1, 2, 3, 255]);
    expect(Array.from(pixelate(source, 0).data)).toEqual(Array.from(source.data));
  });
});
