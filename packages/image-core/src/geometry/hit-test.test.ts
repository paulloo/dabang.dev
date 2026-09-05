import { describe, expect, it } from "vitest";
import { HANDLES, hitTestHandle, hitTestRects } from "./hit-test";

const size = { width: 1000, height: 1000 };
const rect = { x: 0.2, y: 0.2, width: 0.4, height: 0.4 }; // 像素上是 200,200 → 600,600

describe("hitTestHandle", () => {
  it("八个手柄都能命中", () => {
    const points: Record<string, { x: number; y: number }> = {
      nw: { x: 0.2, y: 0.2 },
      n: { x: 0.4, y: 0.2 },
      ne: { x: 0.6, y: 0.2 },
      e: { x: 0.6, y: 0.4 },
      se: { x: 0.6, y: 0.6 },
      s: { x: 0.4, y: 0.6 },
      sw: { x: 0.2, y: 0.6 },
      w: { x: 0.2, y: 0.4 },
    };
    for (const handle of HANDLES) {
      expect(hitTestHandle(points[handle], rect, size, 10)).toBe(handle);
    }
  });

  it("角优先于边——两者在角上都满足容差", () => {
    // 小矩形：x:0.2, y:0.2, width:0.02, height:0.02 → 像素 200,200 → 220,220
    // nw 在 200,200；n 在 210,200；w 在 200,210。点 200.5,200.5 距 nw 只有 0.7px，
    // 距 n 和 w 的轴向距离 10px，都在 10px 容差内。只有角优先才能命中 nw。
    const smallRect = { x: 0.2, y: 0.2, width: 0.02, height: 0.02 };
    expect(hitTestHandle({ x: 0.2005, y: 0.2005 }, smallRect, size, 10)).toBe("nw");
  });

  it("矩形正中不命中任何手柄", () => {
    expect(hitTestHandle({ x: 0.4, y: 0.4 }, rect, size, 10)).toBeNull();
  });

  it("超出容差不命中", () => {
    expect(hitTestHandle({ x: 0.15, y: 0.15 }, rect, size, 10)).toBeNull();
  });

  it("容差按像素判定，因此小图上的手柄同样好点", () => {
    const small = { width: 100, height: 100 };
    // 归一化上距离 0.05，在 100px 的图上只有 5px，10px 容差内应命中
    expect(hitTestHandle({ x: 0.25, y: 0.25 }, rect, small, 10)).toBe("nw");
  });
});

describe("hitTestRects", () => {
  const entries = [
    { id: "a", rect: { x: 0, y: 0, width: 0.5, height: 0.5 } },
    { id: "b", rect: { x: 0.2, y: 0.2, width: 0.5, height: 0.5 } },
  ];

  it("重叠处后来居上", () => {
    expect(hitTestRects({ x: 0.3, y: 0.3 }, entries)).toBe("b");
  });

  it("只落在前者范围内时命中前者", () => {
    expect(hitTestRects({ x: 0.05, y: 0.05 }, entries)).toBe("a");
  });

  it("都不命中返回 null", () => {
    expect(hitTestRects({ x: 0.9, y: 0.9 }, entries)).toBeNull();
  });

  it("空列表返回 null", () => {
    expect(hitTestRects({ x: 0.3, y: 0.3 }, [])).toBeNull();
  });

  it("点在所有矩形外返回 null", () => {
    expect(hitTestRects({ x: 0.8, y: 0.8 }, entries)).toBeNull();
  });
});
