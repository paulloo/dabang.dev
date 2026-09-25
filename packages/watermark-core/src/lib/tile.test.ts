import { describe, expect, it } from "vitest";
import { gridCovers, rotatedExtent, tileGrid } from "./tile";

const canvas = { width: 1200, height: 800 };
const cell = { width: 200, height: 60 };

describe("rotatedExtent", () => {
  it("零角度时等于画布本身", () => {
    expect(rotatedExtent(canvas, 0)).toEqual(canvas);
  });

  it("旋转后的外接范围不小于画布", () => {
    const extent = rotatedExtent(canvas, Math.PI / 6);
    expect(extent.width).toBeGreaterThanOrEqual(canvas.width);
  });

  it("45 度时两个方向的范围相等（矩形对称性）", () => {
    const extent = rotatedExtent({ width: 1000, height: 1000 }, Math.PI / 4);
    expect(extent.width).toBeCloseTo(extent.height, 6);
  });
});

describe("tileGrid", () => {
  it("零角度下网格覆盖整张画布", () => {
    expect(gridCovers(tileGrid(canvas, cell, 10, 10, 0), canvas, 0)).toBe(true);
  });

  it.each([15, 30, 45, -60, 90])("旋转 %i 度后四角仍被覆盖", (degrees) => {
    const angle = (degrees * Math.PI) / 180;
    expect(
      gridCovers(tileGrid(canvas, cell, 10, 10, angle), canvas, angle),
    ).toBe(true);
  });

  it("间距越大行列数越少", () => {
    const dense = tileGrid(canvas, cell, 5, 5, 0);
    const sparse = tileGrid(canvas, cell, 50, 50, 0);
    expect(sparse.cols * sparse.rows).toBeLessThan(dense.cols * dense.rows);
  });

  it("步长恒为正——步长为 0 会让绘制循环不终止", () => {
    const grid = tileGrid(canvas, cell, 0, 0, Math.PI / 4);
    expect(grid.stepX).toBeGreaterThan(0);
    expect(grid.stepY).toBeGreaterThan(0);
  });

  it("步长下限——单元格尺寸退化为 0 时仍不为 0", () => {
    // 上一条用例的 cell（200×60）本身就恒正，gap 又被 Math.max(0, gapPct) 钳制到
    // 非负，因此那条用例无论有没有 Math.max(1, …) 下限都会通过——测不出下限
    // 是否真的存在。这里用退化的 0 尺寸单元格，直接触发下限逻辑。
    const grid = tileGrid(canvas, { width: 0, height: 0 }, 0, 0, 0);
    expect(grid.stepX).toBeGreaterThan(0);
    expect(grid.stepY).toBeGreaterThan(0);
  });

  it("极端长条图上也不产生荒谬的行列数", () => {
    const grid = tileGrid(
      { width: 6000, height: 200 },
      cell,
      10,
      10,
      Math.PI / 6,
    );
    expect(grid.cols * grid.rows).toBeLessThan(100000);
  });

  it("45 度：外接范围与网格尺寸手算核对，四角覆盖不经由 gridCovers 验证", () => {
    // 这条测试独立于 gridCovers：所有期望值都是纸笔手算出的具体常数，
    // 覆盖判断直接比较 grid 的字段，不调用 gridCovers——避免 tileGrid 与
    // gridCovers 共享同一个（可能写错的）旋转公式时互相“印证”出一个假通过。
    const square = { width: 1000, height: 1000 };
    const angle = Math.PI / 4; // 45°

    const extent = rotatedExtent(square, angle);
    // 手算：45° 时 cos45=sin45=√2/2，w·cos+h·sin = 1000·(√2/2+√2/2) = 1000·√2 ≈ 1414.213562
    expect(extent.width).toBeCloseTo(1414.213562, 5);
    expect(extent.height).toBeCloseTo(1414.213562, 5);

    const grid = tileGrid(square, { width: 100, height: 100 }, 0, 0, angle);
    // 手算：gap=0 时 stepX=stepY=100（单元格边长，不含 gap）。
    expect(grid.stepX).toBe(100);
    expect(grid.stepY).toBe(100);
    // 手算：cols=rows=ceil(1414.213562/100)+2 = ceil(14.142136)+2 = 15+2 = 17
    expect(grid.cols).toBe(17);
    expect(grid.rows).toBe(17);
    // 手算：居中对称铺开，原点 = -(17*100)/2 = -850
    expect(grid.originX).toBe(-850);
    expect(grid.originY).toBe(-850);

    // 手算画布右上角 (500, -500)（以画布中心为原点，y 轴向上）经 -45°
    // 旋转后落在旋转坐标系里的位置：
    //   cos(-45°) = √2/2 ≈ 0.70710678，sin(-45°) = -√2/2 ≈ -0.70710678
    //   rx = x·cos(-θ) - y·sin(-θ) = 500·0.70710678 - (-500)·(-0.70710678)
    //      = 353.553390 - 353.553390 = 0
    //   ry = x·sin(-θ) + y·cos(-θ) = 500·(-0.70710678) + (-500)·0.70710678
    //      = -353.553390 - 353.553390 = -707.106781
    const rx = 0;
    const ry = -707.106781;
    expect(rx).toBeGreaterThanOrEqual(grid.originX);
    expect(rx).toBeLessThanOrEqual(grid.originX + grid.cols * grid.stepX);
    expect(ry).toBeGreaterThanOrEqual(grid.originY);
    expect(ry).toBeLessThanOrEqual(grid.originY + grid.rows * grid.stepY);
  });
});
