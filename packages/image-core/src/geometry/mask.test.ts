import { describe, expect, it } from "vitest";
import { rectMask, strokeMask } from "./mask";

describe("rectMask", () => {
  it("整块满覆盖", () => {
    const mask = rectMask({ x: 2, y: 3, width: 4, height: 5 });
    expect(mask.data.length).toBe(20);
    expect(mask.data.every((value) => value === 255)).toBe(true);
    expect(mask.bbox).toEqual({ x: 2, y: 3, width: 4, height: 5 });
  });
});

describe("strokeMask", () => {
  const size = { width: 100, height: 100 };

  it("单点得到一个圆", () => {
    const mask = strokeMask([{ x: 0.5, y: 0.5 }], 10, size);
    const centerIndex =
      (50 - mask.bbox.y) * mask.bbox.width + (50 - mask.bbox.x);
    expect(mask.data[centerIndex]).toBe(255);
    // 圆外的角上应当没有覆盖
    expect(mask.data[0]).toBe(0);
  });

  it("包围盒按半径外扩，且不超出画布", () => {
    const mask = strokeMask([{ x: 0.02, y: 0.02 }], 10, size);
    expect(mask.bbox.x).toBe(0);
    expect(mask.bbox.y).toBe(0);
  });

  it("两点之间连成实心笔画，中点被覆盖", () => {
    const mask = strokeMask([{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }], 5, size);
    const midIndex = (50 - mask.bbox.y) * mask.bbox.width + (50 - mask.bbox.x);
    expect(mask.data[midIndex]).toBe(255);
  });

  it("笔画之外没有覆盖", () => {
    const mask = strokeMask([{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }], 5, size);
    // 笔画在 y=50 附近，取包围盒顶行远离中心的一点
    expect(mask.data[0]).toBe(0);
  });

  it("空点列表得到零面积遮罩而不是抛错", () => {
    const mask = strokeMask([], 5, size);
    expect(mask.data.length).toBe(0);
    // 单靠 data.length===0 无法证明提前返回生效——空数组的
    // Math.min/Math.max 退化成 ±Infinity，经 clipToCanvas 产出 NaN 宽高，
    // 而 `new Uint8Array(NaN)` 恰好也长度为 0，会掩盖缺失的提前返回。
    // 显式核对 bbox 才能排除这个巧合。
    expect(mask.bbox).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });

  it("边缘有抗锯齿——存在既非 0 也非 255 的像素", () => {
    const mask = strokeMask([{ x: 0.5, y: 0.5 }], 10, size);
    expect(mask.data.some((value) => value > 0 && value < 255)).toBe(true);
  });

  it("自相交笔画取最大值而非累加，重叠区不应超过满覆盖", () => {
    // 去而复返，两段完全重合：若按累加实现，同一像素会被写入两次，
    // 255 + 255 = 510 存进 Uint8Array 会回绕成 254，而不是保持满覆盖的 255。
    const mask = strokeMask(
      [{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }, { x: 0.2, y: 0.5 }],
      5,
      size,
    );
    const midIndex = (50 - mask.bbox.y) * mask.bbox.width + (50 - mask.bbox.x);
    expect(mask.data[midIndex]).toBe(255);
  });
});
