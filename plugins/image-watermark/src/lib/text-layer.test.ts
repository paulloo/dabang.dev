import { describe, expect, it } from "vitest";
import { FONT_STACK, fontString, outlineColorFor, shadowFor, strokeWidthFor } from "./text-layer";

describe("FONT_STACK", () => {
  it("以 sans-serif 收尾，保证任何系统都有回退", () => {
    expect(FONT_STACK.trim().endsWith("sans-serif")).toBe(true);
  });

  it("包含常见中文字体，保证 CJK 文本有更好的默认渲染", () => {
    expect(FONT_STACK).toContain("PingFang SC");
    expect(FONT_STACK).toContain("Microsoft YaHei");
  });
});

describe("fontString", () => {
  it("产出 canvas 认得的 font 值", () => {
    expect(fontString(48, 600)).toBe(`600 48px ${FONT_STACK}`);
  });

  it("字重原样透传到字符串最前面", () => {
    expect(fontString(48, 600).startsWith("600 ")).toBe(true);
    expect(fontString(48, 400).startsWith("400 ")).toBe(true);
  });

  it("字号取整——小数字号在部分浏览器上度量不稳", () => {
    expect(fontString(48.6, 400)).toContain("49px");
  });
});

describe("strokeWidthFor", () => {
  it("随字号等比放大", () => {
    expect(strokeWidthFor(100)).toBeGreaterThan(strokeWidthFor(20));
  });

  it("小字号下仍不小于 1px——否则描边等于没有", () => {
    expect(strokeWidthFor(8)).toBeGreaterThanOrEqual(1);
  });
});

describe("shadowFor", () => {
  it("偏移与模糊都随字号等比放大", () => {
    const small = shadowFor(20);
    const large = shadowFor(200);
    expect(large.blur).toBeGreaterThan(small.blur);
    expect(large.offsetY).toBeGreaterThan(small.offsetY);
    expect(large.offsetX).toBeGreaterThan(small.offsetX);
  });
});

describe("outlineColorFor", () => {
  it("浅色字配深色描边", () => {
    expect(outlineColorFor("#ffffff")).toBe("#000000");
  });

  it("深色字配浅色描边", () => {
    expect(outlineColorFor("#000000")).toBe("#ffffff");
  });

  it("无法解析的颜色退回黑色描边", () => {
    expect(outlineColorFor("nope")).toBe("#000000");
  });
});
