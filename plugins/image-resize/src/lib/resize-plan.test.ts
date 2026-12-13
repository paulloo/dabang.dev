import { describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS, optionsSchema } from "../options";
import {
  computeResizePlan,
  resolveOutputFormat,
  scaleLinkedDimension,
  validateResizeSettings,
} from "./resize-plan";

describe("computeResizePlan", () => {
  it("fits proportionally inside W×H in exact inside mode", () => {
    const plan = computeResizePlan(2000, 1000, {
      ...DEFAULT_OPTIONS,
      mode: "exact",
      width: 1000,
      height: 1000,
      fit: "inside",
    });
    expect(plan.canvasWidth).toBe(1000);
    expect(plan.canvasHeight).toBe(500);
    expect(plan.hasPadding).toBe(false);
  });

  it("does not upscale smaller images when noUpscale is true", () => {
    const plan = computeResizePlan(400, 300, {
      ...DEFAULT_OPTIONS,
      mode: "exact",
      width: 1080,
      height: 1080,
      fit: "inside",
      noUpscale: true,
    });
    expect(plan.canvasWidth).toBe(400);
    expect(plan.canvasHeight).toBe(300);
  });

  it("center-crops horizontally in cover mode when source is wider", () => {
    const plan = computeResizePlan(2000, 1000, {
      ...DEFAULT_OPTIONS,
      mode: "exact",
      width: 800,
      height: 800,
      fit: "cover",
    });
    expect(plan.canvasWidth).toBe(800);
    expect(plan.canvasHeight).toBe(800);
    expect(plan.srcWidth).toBe(1000);
    expect(plan.srcHeight).toBe(1000);
    expect(plan.srcX).toBe(500);
    expect(plan.srcY).toBe(0);
  });

  it("centers proportionally with margins in pad mode", () => {
    const plan = computeResizePlan(1000, 500, {
      ...DEFAULT_OPTIONS,
      mode: "exact",
      width: 800,
      height: 800,
      fit: "pad",
    });
    expect(plan.canvasWidth).toBe(800);
    expect(plan.canvasHeight).toBe(800);
    expect(plan.dstWidth).toBe(800);
    expect(plan.dstHeight).toBe(400);
    expect(plan.dstX).toBe(0);
    expect(plan.dstY).toBe(200);
    expect(plan.hasPadding).toBe(true);
  });

  it("ignores aspect ratio in stretch mode", () => {
    const plan = computeResizePlan(1600, 900, {
      ...DEFAULT_OPTIONS,
      mode: "exact",
      width: 600,
      height: 600,
      fit: "stretch",
    });
    expect(plan.canvasWidth).toBe(600);
    expect(plan.canvasHeight).toBe(600);
    expect(plan.srcWidth).toBe(1600);
    expect(plan.srcHeight).toBe(900);
    expect(plan.dstWidth).toBe(600);
    expect(plan.dstHeight).toBe(600);
  });

  it("constrains longest side, width, or height in single-side mode", () => {
    const byLongest = computeResizePlan(2400, 1200, {
      ...DEFAULT_OPTIONS,
      mode: "side",
      sideAxis: "longest",
      sideLength: 1200,
    });
    expect([byLongest.canvasWidth, byLongest.canvasHeight]).toEqual([
      1200, 600,
    ]);

    const byHeight = computeResizePlan(2400, 1200, {
      ...DEFAULT_OPTIONS,
      mode: "side",
      sideAxis: "height",
      sideLength: 600,
    });
    expect([byHeight.canvasWidth, byHeight.canvasHeight]).toEqual([1200, 600]);
  });

  it("scales proportionally in percentage mode", () => {
    const plan = computeResizePlan(1000, 600, {
      ...DEFAULT_OPTIONS,
      mode: "percent",
      percent: 50,
    });
    expect(plan.canvasWidth).toBe(500);
    expect(plan.canvasHeight).toBe(300);
  });
});

describe("scaleLinkedDimension", () => {
  it("keeps aspect ratio and rounds cleanly", () => {
    expect(scaleLinkedDimension(960, 1920, 1080)).toBe(540);
    expect(scaleLinkedDimension(1080, 1080, 1920)).toBe(1920);
  });
});

describe("resolveOutputFormat", () => {
  it("preserves JPEG/PNG/WebP in source mode and falls back to PNG otherwise", () => {
    expect(resolveOutputFormat("source", "image/jpeg", "a.jpg")).toBe("jpeg");
    expect(resolveOutputFormat("source", "image/webp", "a.webp")).toBe("webp");
    expect(resolveOutputFormat("source", "", "scan.PNG")).toBe("png");
    expect(resolveOutputFormat("source", "image/bmp", "b.bmp")).toBe("png");
    expect(resolveOutputFormat("webp", "image/jpeg", "a.jpg")).toBe("webp");
  });
});

describe("validateResizeSettings & optionsSchema", () => {
  it("accepts default options and rejects out-of-range values", () => {
    expect(validateResizeSettings(DEFAULT_OPTIONS)).toBeNull();
    expect(optionsSchema.parse(DEFAULT_OPTIONS)).toEqual(DEFAULT_OPTIONS);
    expect(validateResizeSettings({ ...DEFAULT_OPTIONS, width: 0 })).toBe(
      "width",
    );
    expect(validateResizeSettings({ ...DEFAULT_OPTIONS, percent: 500 })).toBe(
      "percent",
    );
    expect(
      validateResizeSettings({ ...DEFAULT_OPTIONS, background: "red" }),
    ).toBe("background");
  });
});
