import { describe, expect, it } from "vitest";
import { moveRect, resizeRect } from "./resize";

const rect = { x: 0.2, y: 0.2, width: 0.4, height: 0.4 };

describe("resizeRect", () => {
  it("拖右下角只改宽高", () => {
    expect(resizeRect(rect, "se", 0.1, 0.1)).toEqual({
      x: 0.2, y: 0.2, width: 0.5, height: 0.5,
    });
  });

  it("拖左上角同时改位置与宽高", () => {
    expect(resizeRect(rect, "nw", 0.1, 0.1)).toEqual({
      x: 0.3, y: 0.3, width: 0.3, height: 0.3,
    });
  });

  it("拖上边只改 y 与高，宽不变", () => {
    const result = resizeRect(rect, "n", 0.1, 0.1);
    expect(result.width).toBe(0.4);
    expect(result.x).toBe(0.2);
    expect(result.y).toBeCloseTo(0.3, 6);
  });

  it("拖过对边时翻转成正矩形而不是负宽", () => {
    const result = resizeRect(rect, "e", -0.6, 0);
    expect(result.width).toBeGreaterThan(0);
    expect(result.x).toBeLessThan(0.2);
  });

  it("结果始终留在 0..1 内", () => {
    const result = resizeRect(rect, "se", 5, 5);
    expect(result.x + result.width).toBeLessThanOrEqual(1);
    expect(result.y + result.height).toBeLessThanOrEqual(1);
  });

  it("不会缩到零——零宽区域会让下游除零", () => {
    const result = resizeRect(rect, "se", -0.4, -0.4);
    expect(result.width).toBeGreaterThan(0);
    expect(result.height).toBeGreaterThan(0);
  });
});

describe("moveRect", () => {
  it("平移不改变宽高", () => {
    const result = moveRect(rect, 0.1, -0.1);
    expect(result).toEqual({ x: 0.3, y: 0.1, width: 0.4, height: 0.4 });
  });

  it("撞到边界时贴边而不是被裁小", () => {
    const result = moveRect(rect, 5, 5);
    expect(result.width).toBe(0.4);
    expect(result.height).toBe(0.4);
    expect(result.x + result.width).toBeCloseTo(1, 6);
  });
});
