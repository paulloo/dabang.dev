import { describe, expect, it } from "vitest";
import {
  clampRect,
  clipToCanvas,
  normalizeRect,
  rectFromDrag,
  toNormRect,
  toPixelRect,
} from "./rect";

describe("normalizeRect", () => {
  it("把负宽高翻正", () => {
    expect(normalizeRect({ x: 0.8, y: 0.6, width: -0.3, height: -0.2 })).toEqual({
      x: 0.5,
      y: 0.4,
      width: 0.3,
      height: 0.2,
    });
  });

  it("正宽高原样返回", () => {
    const rect = { x: 0.1, y: 0.2, width: 0.3, height: 0.4 };
    expect(normalizeRect(rect)).toEqual(rect);
  });
});

describe("clampRect", () => {
  it("把越界的矩形收进 0..1", () => {
    expect(clampRect({ x: -0.2, y: 0.9, width: 0.5, height: 0.5 })).toEqual({
      x: 0,
      y: 0.9,
      width: 0.3,
      height: 0.1,
    });
  });

  it("已在界内的原样返回", () => {
    const rect = { x: 0.1, y: 0.1, width: 0.2, height: 0.2 };
    expect(clampRect(rect)).toEqual(rect);
  });

  it("完全在负边界外的矩形宽高非负", () => {
    const rect = clampRect({ x: -5, y: -3, width: 0.2, height: 0.1 });
    expect(rect.width).toBeGreaterThanOrEqual(0);
    expect(rect.height).toBeGreaterThanOrEqual(0);
  });

  it("完全在正边界外的矩形宽高非负", () => {
    const rect = clampRect({ x: 1.5, y: 1.2, width: 0.2, height: 0.1 });
    expect(rect.width).toBeGreaterThanOrEqual(0);
    expect(rect.height).toBeGreaterThanOrEqual(0);
  });
});

describe("toPixelRect / toNormRect", () => {
  const size = { width: 1000, height: 500 };

  it("按各自的边长换算", () => {
    expect(toPixelRect({ x: 0.1, y: 0.2, width: 0.5, height: 0.4 }, size)).toEqual({
      x: 100,
      y: 100,
      width: 500,
      height: 200,
    });
  });

  it("输出整数——像素索引不能是小数", () => {
    const pixel = toPixelRect({ x: 0.1234, y: 0.5678, width: 0.3333, height: 0.1111 }, size);
    for (const value of Object.values(pixel)) {
      expect(Number.isInteger(value)).toBe(true);
    }
  });

  it("往返换算在像素精度内无损", () => {
    const original = { x: 0.1, y: 0.2, width: 0.5, height: 0.4 };
    const back = toNormRect(toPixelRect(original, size), size);
    expect(back.x).toBeCloseTo(original.x, 5);
    expect(back.width).toBeCloseTo(original.width, 5);
  });

  it("宽高至少为 1 像素——零宽区域会让后续除法炸掉", () => {
    const tiny = toPixelRect({ x: 0.5, y: 0.5, width: 0.0000001, height: 0.0000001 }, size);
    expect(tiny.width).toBeGreaterThanOrEqual(1);
    expect(tiny.height).toBeGreaterThanOrEqual(1);
  });

  it("恰好在右下边界的矩形不会超出画布", () => {
    const rect = toPixelRect({ x: 1, y: 1, width: 0, height: 0 }, size);
    expect(rect.x + rect.width).toBeLessThanOrEqual(size.width);
    expect(rect.y + rect.height).toBeLessThanOrEqual(size.height);
    expect(rect.width).toBeGreaterThanOrEqual(1);
    expect(rect.height).toBeGreaterThanOrEqual(1);
  });

  it("任意输入都不会使矩形超出画布", () => {
    const testCases = [
      { rect: { x: 1, y: 1, width: 0, height: 0 }, name: "右下边界" },
      { rect: { x: 0.99, y: 0.99, width: 0.1, height: 0.1 }, name: "接近右下" },
      { rect: { x: -0.5, y: -0.5, width: 0.3, height: 0.3 }, name: "接近左上" },
      { rect: { x: 0.5, y: 0.5, width: 1, height: 1 }, name: "跨越中心" },
    ];

    for (const { rect: input, name } of testCases) {
      const result = toPixelRect(input, size);
      expect(result.x + result.width, `${name}: width overhang`).toBeLessThanOrEqual(size.width);
      expect(result.y + result.height, `${name}: height overhang`).toBeLessThanOrEqual(size.height);
      expect(result.x, `${name}: x out of bounds`).toBeGreaterThanOrEqual(0);
      expect(result.y, `${name}: y out of bounds`).toBeGreaterThanOrEqual(0);
      expect(result.width, `${name}: width too small`).toBeGreaterThanOrEqual(1);
      expect(result.height, `${name}: height too small`).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("clipToCanvas", () => {
  it("裁掉画布外的部分", () => {
    expect(clipToCanvas({ x: -10, y: 480, width: 50, height: 50 }, { width: 100, height: 500 })).toEqual({
      x: 0,
      y: 480,
      width: 40,
      height: 20,
    });
  });
});

describe("rectFromDrag", () => {
  it("反向拖拽也得到正矩形", () => {
    expect(rectFromDrag({ x: 0.8, y: 0.7 }, { x: 0.2, y: 0.1 })).toEqual({
      x: 0.2,
      y: 0.1,
      width: 0.6,
      height: 0.6,
    });
  });

  it("拖出画布的部分被收回界内", () => {
    const rect = rectFromDrag({ x: 0.5, y: 0.5 }, { x: 1.8, y: -0.5 });
    expect(rect.x + rect.width).toBeLessThanOrEqual(1);
    expect(rect.y).toBeGreaterThanOrEqual(0);
  });
});
