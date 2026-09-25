import { describe, expect, it } from "vitest";
import { logoCellSize, outlinePadding, textCellHeight } from "./mark-cell";

describe("outlinePadding", () => {
  it("outline 为 none 时不需要额外边距", () => {
    expect(outlinePadding(10, "none")).toBe(0);
    expect(outlinePadding(200, "none")).toBe(0);
  });

  it("阴影比描边需要更多边距——阴影同时有模糊半径和位移，描边只有线宽", () => {
    expect(outlinePadding(100, "shadow")).toBeGreaterThan(
      outlinePadding(100, "stroke"),
    );
  });

  it("描边边距随字号增大——大字号需要更粗的描边", () => {
    expect(outlinePadding(200, "stroke")).toBeGreaterThan(
      outlinePadding(20, "stroke"),
    );
  });
});

describe("textCellHeight", () => {
  it("度量为 0（浏览器不支持或空字符串）时退回按字号估算的行高", () => {
    // 手算：100 * 1.2 = 120。
    expect(textCellHeight(100, 0, 0)).toBe(120);
  });

  it("度量为 undefined（浏览器完全不支持该字段）时同样退回估算行高", () => {
    expect(textCellHeight(100, Number.NaN, Number.NaN)).toBe(120);
  });

  it("真实度量比估算行高更高时——例如带下延部分的字符、emoji——采用真实度量", () => {
    // 手算：ascent 10 + descent 150 = 160，大于估算的 120，取较大者。
    expect(textCellHeight(100, 10, 150)).toBe(160);
  });

  it("真实度量比估算行高更矮时，仍然采用估算行高作为下限", () => {
    // 手算：ascent 5 + descent 10 = 15，小于估算的 120，取较大者。
    expect(textCellHeight(100, 5, 10)).toBe(120);
  });
});

describe("logoCellSize", () => {
  it("按短边百分比换算宽度，高度按宽高比等比缩放（更宽的 Logo）", () => {
    // resolveSizePx(10, 1000 短边) = round(0.1 * 1000) = 100；
    // aspectRatio 4 表示原始宽度是高度的 4 倍，height = round(100 / 4) = 25。
    const size = logoCellSize(10, { width: 1000, height: 1000 }, 4);
    expect(size.width).toBe(100);
    expect(size.height).toBe(25);
  });

  it("更高的 Logo（宽高比小于 1）等比放大高度", () => {
    // width 仍是 100，aspectRatio 0.5 表示高度是宽度的 2 倍，height = round(100/0.5) = 200。
    const size = logoCellSize(10, { width: 1000, height: 1000 }, 0.5);
    expect(size.width).toBe(100);
    expect(size.height).toBe(200);
  });

  it("非正方形画布按短边解析宽度", () => {
    // 短边 800，25% = 200；宽高比 1 时高度等于宽度。
    const size = logoCellSize(25, { width: 2000, height: 800 }, 1);
    expect(size.width).toBe(200);
    expect(size.height).toBe(200);
  });
});
