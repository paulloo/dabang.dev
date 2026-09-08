import { describe, expect, it } from "vitest";
import {
  DEFAULT_STRENGTH,
  addRegion,
  createRegion,
  rectEntries,
  removeRegion,
  updateRegion,
  type Region,
} from "./regions";

const rectShape = { kind: "rect" as const, rect: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 } };

function seed(): Region[] {
  return [createRegion(rectShape, "mosaic", "a"), createRegion(rectShape, "blur", "b")];
}

describe("createRegion", () => {
  it("按效果给出默认强度", () => {
    expect(createRegion(rectShape, "mosaic", "x").strength).toBe(DEFAULT_STRENGTH.mosaic);
    expect(createRegion(rectShape, "blur", "x").strength).toBe(DEFAULT_STRENGTH.blur);
  });

  it("未指定 id 时自动生成且互不相同", () => {
    expect(createRegion(rectShape).id).not.toBe(createRegion(rectShape).id);
  });
});

describe("不可变操作", () => {
  it("addRegion 返回新数组，不改原数组", () => {
    const regions = seed();
    const next = addRegion(regions, createRegion(rectShape, "solid", "c"));
    expect(next).toHaveLength(3);
    expect(regions).toHaveLength(2);
  });

  it("updateRegion 只改目标项且返回新对象", () => {
    const regions = seed();
    const next = updateRegion(regions, "a", { effect: "solid" });
    expect(next[0].effect).toBe("solid");
    expect(next[0]).not.toBe(regions[0]);
    expect(next[1]).toBe(regions[1]);
    expect(regions[0].effect).toBe("mosaic");
  });

  it("切换效果时强度重置为该效果的默认值", () => {
    const regions = [createRegion(rectShape, "mosaic", "a")];
    const next = updateRegion(regions, "a", { effect: "blur" });
    expect(next[0].strength).toBe(DEFAULT_STRENGTH.blur);
  });

  it("显式给出的强度优先于效果默认值", () => {
    const regions = [createRegion(rectShape, "mosaic", "a")];
    const next = updateRegion(regions, "a", { effect: "blur", strength: 7 });
    expect(next[0].strength).toBe(7);
  });

  it("updateRegion 对不存在的 id 是空操作", () => {
    const regions = seed();
    expect(updateRegion(regions, "zzz", { effect: "solid" })).toEqual(regions);
  });

  it("removeRegion 删掉目标项", () => {
    expect(removeRegion(seed(), "a").map((region) => region.id)).toEqual(["b"]);
  });
});

describe("rectEntries", () => {
  it("只返回矩形区域，供命中测试使用", () => {
    const regions = [
      createRegion(rectShape, "mosaic", "a"),
      createRegion({ kind: "stroke", points: [{ x: 0.5, y: 0.5 }], radius: 8 }, "mosaic", "b"),
    ];
    expect(rectEntries(regions).map((entry) => entry.id)).toEqual(["a"]);
  });
});
