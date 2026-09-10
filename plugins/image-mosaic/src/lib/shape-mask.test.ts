import { strokeMask } from "@repo/image-core/geometry";
import { describe, expect, it } from "vitest";
import { shapeToMask } from "./shape-mask";

const size = { width: 100, height: 100 };

describe("shapeToMask", () => {
  it("矩形归约成满覆盖的遮罩，且坐标经过像素换算", () => {
    const mask = shapeToMask(
      { kind: "rect", rect: { x: 0.2, y: 0.2, width: 0.4, height: 0.4 } },
      size,
    );
    // 归一化 0.2..0.6 换算到 100x100 画布应为 20..60，而不是原样透传的 0.2..0.6。
    expect(mask.bbox).toEqual({ x: 20, y: 20, width: 40, height: 40 });
    expect(mask.data.every((value) => value === 255)).toBe(true);
  });

  it("笔画归约成圆头笔画遮罩，而非整块矩形覆盖", () => {
    const points = [
      { x: 0.3, y: 0.5 },
      { x: 0.7, y: 0.5 },
    ];
    const mask = shapeToMask({ kind: "stroke", points, radius: 6 }, size);

    expect(mask.bbox).toEqual({ x: 24, y: 44, width: 53, height: 13 });

    // 包围盒左上角远离线段（半径 6，距线段约 7.8px），矩形遮罩会把它填成 255，
    // 圆头笔画遮罩必须是 0——这是区分「按形状栅格化」与「填满包围盒」的关键断言。
    const cornerIndex = 0;
    // 线段中点必然完全覆盖。
    const centerIndex = (50 - 44) * mask.bbox.width + (50 - 24);
    expect(mask.data[cornerIndex]).toBe(0);
    expect(mask.data[centerIndex]).toBe(255);
  });

  it("遮罩数组长度始终等于包围盒面积", () => {
    for (const shape of [
      { kind: "rect" as const, rect: { x: 0.1, y: 0.1, width: 0.3, height: 0.2 } },
      { kind: "stroke" as const, points: [{ x: 0.5, y: 0.5 }], radius: 8 },
    ]) {
      const mask = shapeToMask(shape, size);
      expect(mask.data.length).toBe(mask.bbox.width * mask.bbox.height);
    }
  });

  it("包围盒不超出画布", () => {
    const mask = shapeToMask(
      { kind: "stroke", points: [{ x: 0.99, y: 0.99 }], radius: 30 },
      size,
    );
    expect(mask.bbox.x + mask.bbox.width).toBeLessThanOrEqual(size.width);
    expect(mask.bbox.y + mask.bbox.height).toBeLessThanOrEqual(size.height);
  });

  it("笔画的 radius 已是目标画布像素单位，不能再次缩放", () => {
    // shape.radius 在调用方（Task 17 的 regionsForProxy）已经按目标画布缩放过；
    // 这里直接把同样的 points/radius/size 喂给底层 strokeMask 作为独立预期值，
    // 如果 shapeToMask 内部又乘了一次 ratio，两者的 bbox/data 就会不一致。
    const points = [{ x: 0.5, y: 0.5 }];
    const radius = 10;
    const shape = { kind: "stroke" as const, points, radius };

    const mask = shapeToMask(shape, size);
    const expected = strokeMask(points, radius, size);

    expect(mask.bbox).toEqual(expected.bbox);
    expect(Array.from(mask.data)).toEqual(Array.from(expected.data));
  });
});
