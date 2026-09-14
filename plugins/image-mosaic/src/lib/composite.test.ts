import { describe, expect, it } from "vitest";
import type { Pixels } from "@repo/image-core/pixels";
import { applyRegions, cropPixels, parseHexColor } from "./composite";
import { createRegion } from "./regions";

function solidPixels(width: number, height: number, rgba: number[]): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < data.length; index += 4) {
    data[index] = rgba[0];
    data[index + 1] = rgba[1];
    data[index + 2] = rgba[2];
    data[index + 3] = rgba[3];
  }
  return { data: data as Uint8ClampedArray<ArrayBuffer>, width, height };
}

function pixelAt(pixels: Pixels, x: number, y: number): number[] {
  const index = (y * pixels.width + x) * 4;
  return Array.from(pixels.data.slice(index, index + 4));
}

const fullRect = { kind: "rect" as const, rect: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 } };

describe("parseHexColor", () => {
  it("解析 #rrggbb", () => {
    expect(parseHexColor("#ff8000")).toEqual({ r: 255, g: 128, b: 0 });
  });

  it("非法输入退回黑色而不是抛错——颜色来自 UI，坏值不该炸掉整次导出", () => {
    expect(parseHexColor("nope")).toEqual({ r: 0, g: 0, b: 0 });
  });
});

describe("cropPixels", () => {
  it("按包围盒裁出子图", () => {
    const source = solidPixels(10, 10, [10, 20, 30, 255]);
    const crop = cropPixels(source, { x: 2, y: 3, width: 4, height: 5 });
    expect(crop.width).toBe(4);
    expect(crop.height).toBe(5);
    expect(pixelAt(crop, 0, 0)).toEqual([10, 20, 30, 255]);
  });

  it("非零起点、非零角上的偏移与步幅都要对——单色源图测不出行列错位", () => {
    // 6×5 的标记图：像素 (x,y) 的值固定为 [x, y, x*10+y, 255]，逐像素互不相同。
    // 上面那条用统一颜色填满整图的旧测试，无论 cropPixels 是否把 x/y 弄反、
    // 或把步幅错用成 bbox.width，读到的都还是同一个颜色——测不出任何错位。
    // 这里的取值只是「给每个像素造一个独一无二的标记」，和 cropPixels 内部的
    // 下标/步幅算法无关，所以期望值可以直接手算，不会跟被测代码算重了。
    const width = 6;
    const height = 5;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = (y * width + x) * 4;
        data[index] = x;
        data[index + 1] = y;
        data[index + 2] = x * 10 + y;
        data[index + 3] = 255;
      }
    }
    const source: Pixels = { data: data as Uint8ClampedArray<ArrayBuffer>, width, height };

    // bbox.x !== bbox.y（2 与 1），x/y 互换的 bug 会现形；
    // bbox.width(3) !== source.width(6)，步幅用错也会现形。
    const crop = cropPixels(source, { x: 2, y: 1, width: 3, height: 3 });

    // 角 (0,0) 对应源图 (2,1)：手算 [2, 1, 2*10+1, 255] = [2, 1, 21, 255]。
    expect(pixelAt(crop, 0, 0)).toEqual([2, 1, 21, 255]);
    // 角 (2,2)（非原点角）对应源图 (2+2, 1+2) = (4,3)：
    // 手算 [4, 3, 4*10+3, 255] = [4, 3, 43, 255]。
    expect(pixelAt(crop, 2, 2)).toEqual([4, 3, 43, 255]);
  });
});

describe("applyRegions", () => {
  it("纯色块把区域内涂成指定颜色", () => {
    const source = solidPixels(8, 8, [255, 255, 255, 255]);
    const region = { ...createRegion(fullRect, "solid", "a"), color: "#ff0000" };
    const result = applyRegions(source, [region]);
    expect(pixelAt(result, 4, 4)).toEqual([255, 0, 0, 255]);
  });

  it("区域之外一个像素都不动", () => {
    const source = solidPixels(8, 8, [255, 255, 255, 255]);
    const region = { ...createRegion(fullRect, "solid", "a"), color: "#ff0000" };
    const result = applyRegions(source, [region]);
    expect(pixelAt(result, 0, 0)).toEqual([255, 255, 255, 255]);
  });

  it("不改动输入", () => {
    const source = solidPixels(8, 8, [255, 255, 255, 255]);
    const before = Array.from(source.data);
    applyRegions(source, [{ ...createRegion(fullRect, "solid", "a"), color: "#ff0000" }]);
    expect(Array.from(source.data)).toEqual(before);
  });

  it("多个区域按顺序叠加，后者覆盖前者", () => {
    const source = solidPixels(8, 8, [255, 255, 255, 255]);
    const first = { ...createRegion(fullRect, "solid", "a"), color: "#ff0000" };
    const second = { ...createRegion(fullRect, "solid", "b"), color: "#0000ff" };
    const result = applyRegions(source, [first, second]);
    expect(pixelAt(result, 4, 4)).toEqual([0, 0, 255, 255]);
  });

  it("空区域列表返回与原图等值的副本", () => {
    const source = solidPixels(4, 4, [1, 2, 3, 255]);
    const result = applyRegions(source, []);
    expect(Array.from(result.data)).toEqual(Array.from(source.data));
    expect(result.data).not.toBe(source.data);
  });

  it("马赛克把区域内的两种颜色抹成一种", () => {
    const width = 8;
    const data = new Uint8ClampedArray(width * width * 4);
    for (let y = 0; y < width; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = (y * width + x) * 4;
        data[index] = x < 4 ? 0 : 255;
        data[index + 3] = 255;
      }
    }
    const source: Pixels = { data: data as Uint8ClampedArray<ArrayBuffer>, width, height: width };
    const region = { ...createRegion({ kind: "rect", rect: { x: 0, y: 0, width: 1, height: 1 } }, "mosaic", "a"), strength: 8 };
    const result = applyRegions(source, [region]);
    expect(pixelAt(result, 0, 0)[0]).toBe(pixelAt(result, 7, 7)[0]);
  });

  it("纯色块必须完全不透明，即便源图本身是半透明的", () => {
    // 源图 alpha=128（半透明灰）。纯色是唯一不可逆的效果，遮住的区域必须
    // 变成完全不透明，不能沿用源图（或任何中间结果）的 alpha。
    const source = solidPixels(8, 8, [100, 100, 100, 128]);
    const region = { ...createRegion(fullRect, "solid", "a"), color: "#ff0000" };
    const result = applyRegions(source, [region]);
    expect(pixelAt(result, 4, 4)).toEqual([255, 0, 0, 255]);
  });

  it("按覆盖度而非满强度混合——笔画的抗锯齿边缘只应部分变色", () => {
    // 20×20 白图，单点笔画（圆心像素 (10,10)，半径 4px）。
    // 像素 (7,6) 的中心 (7.5,6.5) 到圆心距离 ≈4.301，落在半径±0.5 的过渡带内，
    // strokeMask 算出覆盖度 51（round(255*(4.5-4.301))=51），即 alpha=51/255=0.2——
    // 这个值来自 shape-mask.ts 已验证的抗锯齿公式，不是从本模块的实现反推的。
    // 若混合时忽略覆盖度、按满强度写效果色，这个边缘像素会被染成纯绿，而不是
    // 白色与绿色按 0.2 混合后的浅绿。
    const source = solidPixels(20, 20, [255, 255, 255, 255]);
    const stroke = { kind: "stroke" as const, points: [{ x: 0.5, y: 0.5 }], radius: 4 };
    const region = { ...createRegion(stroke, "solid", "a"), color: "#00ff00" };
    const result = applyRegions(source, [region]);
    // 255*(1-0.2) + 0*0.2 = 204：白与绿各按其覆盖度权重混合后的 R/B 通道值。
    expect(pixelAt(result, 7, 6)).toEqual([204, 255, 204, 255]);
  });
});
