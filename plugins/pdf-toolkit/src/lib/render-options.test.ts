import { describe, expect, it } from "vitest";
import {
  IMAGE_FORMATS,
  MAX_PAGE_PIXELS,
  clampRenderScale,
  dpiToScale,
  resolveBackground,
  resolveQuality,
  validateDpi,
} from "./render-options";

// A4 的 PDF 点尺寸，下面多处以它为基准换算。
const A4 = { width: 595.28, height: 841.89 };

describe("dpiToScale", () => {
  it("maps DPI onto pdf.js 的 72pt/inch 用户空间", () => {
    expect(dpiToScale(72)).toBe(1);
    expect(dpiToScale(150)).toBeCloseTo(2.0833, 4);
    expect(dpiToScale(300)).toBeCloseTo(4.1667, 4);
  });
});

describe("validateDpi", () => {
  it("接受范围内的整数并忽略空白", () => {
    expect(validateDpi("300")).toEqual({ ok: true, dpi: 300 });
    expect(validateDpi("  150 ")).toEqual({ ok: true, dpi: 150 });
    expect(validateDpi("36")).toEqual({ ok: true, dpi: 36 });
    expect(validateDpi("600")).toEqual({ ok: true, dpi: 600 });
  });

  it("拒绝空值、非整数与越界值", () => {
    expect(validateDpi("")).toEqual({
      ok: false,
      error: { code: "dpiRequired" },
    });
    expect(validateDpi("abc")).toEqual({
      ok: false,
      error: { code: "dpiInteger" },
    });
    expect(validateDpi("150.5")).toEqual({
      ok: false,
      error: { code: "dpiInteger" },
    });
    expect(validateDpi("35")).toEqual({
      ok: false,
      error: { code: "dpiRange", min: 36, max: 600 },
    });
    expect(validateDpi("601")).toEqual({
      ok: false,
      error: { code: "dpiRange", min: 36, max: 600 },
    });
  });
});

describe("clampRenderScale", () => {
  it("300 DPI 的 A4 在上限内，原样返回", () => {
    const result = clampRenderScale(A4.width, A4.height, dpiToScale(300));
    expect(result.clamped).toBe(false);
    expect(result.scale).toBeCloseTo(dpiToScale(300), 6);
    expect(result.width).toBe(2480);
    expect(result.height).toBe(3507);
  });

  it("压回超出总像素上限的组合", () => {
    // A0 幅面 @600 DPI 约 4.8 亿像素，远超上限。
    const result = clampRenderScale(2384, 3370, dpiToScale(600));
    expect(result.clamped).toBe(true);
    expect(result.width * result.height).toBeLessThanOrEqual(MAX_PAGE_PIXELS);
    // 等比压缩，宽高比必须守住。
    expect(result.width / result.height).toBeCloseTo(2384 / 3370, 2);
  });

  it("压回超出单边上限的极长页面", () => {
    const result = clampRenderScale(200, 14000, dpiToScale(300));
    expect(result.clamped).toBe(true);
    expect(Math.max(result.width, result.height)).toBeLessThanOrEqual(10000);
  });

  it("即使压缩也至少保留 1 像素", () => {
    const result = clampRenderScale(60000, 60000, 1);
    expect(result.width).toBeGreaterThanOrEqual(1);
    expect(result.height).toBeGreaterThanOrEqual(1);
  });

  it("拒绝非法页面尺寸", () => {
    expect(() => clampRenderScale(0, 100, 1)).toThrow();
    expect(() => clampRenderScale(100, Number.NaN, 1)).toThrow();
  });
});

describe("IMAGE_FORMATS", () => {
  it("声明 MIME、扩展名与能力位", () => {
    expect(IMAGE_FORMATS.png).toMatchObject({
      mime: "image/png",
      extension: "png",
      supportsQuality: false,
      supportsAlpha: true,
    });
    expect(IMAGE_FORMATS.jpeg).toMatchObject({
      mime: "image/jpeg",
      extension: "jpg",
      supportsQuality: true,
      supportsAlpha: false,
    });
    expect(IMAGE_FORMATS.webp).toMatchObject({
      mime: "image/webp",
      extension: "webp",
      supportsQuality: true,
      supportsAlpha: true,
    });
  });
});

describe("resolveQuality", () => {
  it("PNG 不带 quality，避免浏览器把它当有损参数", () => {
    expect(resolveQuality("png", 0.8)).toBeUndefined();
  });

  it("有损格式钳制到 0-1", () => {
    expect(resolveQuality("jpeg", 0.8)).toBe(0.8);
    expect(resolveQuality("webp", 1.4)).toBe(1);
    expect(resolveQuality("webp", -1)).toBe(0);
  });
});

describe("resolveBackground", () => {
  it("JPEG 无 alpha，忽略透明请求并强制白底", () => {
    expect(resolveBackground("jpeg", true)).toBe("#ffffff");
  });

  it("PNG/WebP 按请求给透明或白底", () => {
    expect(resolveBackground("png", true)).toBe("rgba(0,0,0,0)");
    expect(resolveBackground("webp", true)).toBe("rgba(0,0,0,0)");
    expect(resolveBackground("png", false)).toBe("#ffffff");
  });
});
