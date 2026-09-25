import { describe, expect, it } from "vitest";
import {
  FONT_STACK,
  drawTextMark,
  fontString,
  outlineColorFor,
  shadowFor,
  strokeWidthFor,
} from "./text-layer";

/** `drawTextMark` 会读写的那部分 canvas 上下文接口，用于构造测试替身。 */
type StubTextContext = Pick<
  OffscreenCanvasRenderingContext2D,
  | "font"
  | "textBaseline"
  | "fillStyle"
  | "strokeStyle"
  | "lineWidth"
  | "shadowColor"
  | "shadowBlur"
  | "shadowOffsetX"
  | "shadowOffsetY"
  | "fillText"
  | "strokeText"
>;

/**
 * `OffscreenCanvasRenderingContext2D` 的最小替身：只记录 `drawTextMark` 会
 * 读写的那几个属性，`fillText`/`strokeText` 是空操作。真实的文字度量和渲染
 * 在 happy-dom 下测不了，但「调用后 ctx 上留下了什么阴影状态」不涉及度量，
 * 用这个替身可以放心断言。
 */
function createStubContext(): StubTextContext {
  return {
    font: "",
    textBaseline: "alphabetic",
    fillStyle: "#000000",
    strokeStyle: "#000000",
    lineWidth: 1,
    shadowColor: "rgba(0, 0, 0, 0)",
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    fillText: () => {},
    strokeText: () => {},
  };
}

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

describe("drawTextMark", () => {
  it("阴影状态不会从一次 shadow 绘制泄漏到下一次绘制——ctx 会在 tile / worker 里被复用", () => {
    const ctx = createStubContext();
    const call = (outline: "none" | "shadow") =>
      drawTextMark(
        ctx as unknown as OffscreenCanvasRenderingContext2D,
        "水印",
        40,
        400,
        "#ffffff",
        outline,
      );

    call("shadow");
    expect(ctx.shadowBlur).toBeGreaterThan(0);

    call("none");
    expect(ctx.shadowBlur).toBe(0);
    expect(ctx.shadowOffsetX).toBe(0);
    expect(ctx.shadowOffsetY).toBe(0);
  });
});
