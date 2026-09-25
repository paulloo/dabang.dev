import { describe, expect, it } from "vitest";
import type { FaceBox } from "./yunet";
import { facesToRegions } from "./face-regions";

function box(x: number): FaceBox {
  return { rect: { x, y: 0.1, width: 0.2, height: 0.2 }, score: 0.9 };
}

describe("facesToRegions", () => {
  it("把每个 FaceBox 转成一个矩形 Region，追加在已有区域之后", () => {
    const existing = [
      {
        id: "a",
        shape: {
          kind: "rect" as const,
          rect: { x: 0, y: 0, width: 0.1, height: 0.1 },
        },
        effect: "mosaic" as const,
        strength: 16,
        color: "#000000",
      },
    ];
    const result = facesToRegions(existing, [box(0.1), box(0.5)]);

    expect(result).toHaveLength(3);
    expect(result[0]).toBe(existing[0]); // 已有区域原样保留，不被替换
    expect(result[1].shape).toEqual({ kind: "rect", rect: box(0.1).rect });
    expect(result[2].shape).toEqual({ kind: "rect", rect: box(0.5).rect });
  });

  it("每个转换出的区域都是独立的矩形，可编辑（有 id、effect、strength、color）", () => {
    const [region] = facesToRegions([], [box(0.2)]);
    expect(typeof region.id).toBe("string");
    expect(region.id.length).toBeGreaterThan(0);
    expect(region.effect).toBe("mosaic");
    expect(region.strength).toBeGreaterThan(0);
    expect(region.color).toBe("#000000");
  });

  it("生成的每个区域 id 互不相同", () => {
    const result = facesToRegions([], [box(0.1), box(0.2), box(0.3)]);
    const ids = result.map((region) => region.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("不改动传入的 regions 数组", () => {
    const existing = [
      {
        id: "a",
        shape: {
          kind: "rect" as const,
          rect: { x: 0, y: 0, width: 0.1, height: 0.1 },
        },
        effect: "mosaic" as const,
        strength: 16,
        color: "#000000",
      },
    ];
    const before = [...existing];
    facesToRegions(existing, [box(0.1)]);
    expect(existing).toEqual(before);
  });

  it("空检测结果返回原数组内容的一份拷贝", () => {
    const existing = [
      {
        id: "a",
        shape: {
          kind: "rect" as const,
          rect: { x: 0, y: 0, width: 0.1, height: 0.1 },
        },
        effect: "mosaic" as const,
        strength: 16,
        color: "#000000",
      },
    ];
    const result = facesToRegions(existing, []);
    expect(result).toEqual(existing);
    expect(result).not.toBe(existing);
  });
});
