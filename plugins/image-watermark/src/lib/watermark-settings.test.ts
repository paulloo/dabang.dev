import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  clampSettings,
  isValidSettings,
  type WatermarkSettings,
} from "./watermark-settings";

describe("DEFAULT_SETTINGS", () => {
  it("本身合法且是钳制的不动点", () => {
    expect(isValidSettings(DEFAULT_SETTINGS)).toBe(true);
    expect(clampSettings(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  });
});

describe("clampSettings", () => {
  it("不透明度收进 0..1", () => {
    expect(clampSettings({ ...DEFAULT_SETTINGS, opacity: 5 }).opacity).toBe(1);
    expect(clampSettings({ ...DEFAULT_SETTINGS, opacity: -1 }).opacity).toBe(0);
  });

  it("字号百分比收进合理区间，不允许为 0", () => {
    const tiny = clampSettings({
      ...DEFAULT_SETTINGS,
      source: {
        kind: "text",
        text: "x",
        sizePct: 0,
        color: "#fff",
        weight: 600,
        outline: "none",
      },
    });
    if (tiny.source.kind === "text")
      expect(tiny.source.sizePct).toBeGreaterThan(0);
  });

  it("旋转角规约到 -180..180", () => {
    expect(
      clampSettings({ ...DEFAULT_SETTINGS, rotation: 370 }).rotation,
    ).toBeCloseTo(10, 6);
  });

  it("平铺间距不允许为 0——会导致无限次绘制", () => {
    const settings: WatermarkSettings = {
      ...DEFAULT_SETTINGS,
      placement: { mode: "tile", angle: 30, gapX: 0, gapY: 0, stagger: false },
    };
    const clamped = clampSettings(settings);
    if (clamped.placement.mode === "tile") {
      expect(clamped.placement.gapX).toBeGreaterThan(0);
      expect(clamped.placement.gapY).toBeGreaterThan(0);
    }
  });

  it("自由定位坐标收进 0..1", () => {
    const clamped = clampSettings({
      ...DEFAULT_SETTINGS,
      placement: { mode: "free", x: 1.5, y: -0.2 },
    });
    if (clamped.placement.mode === "free") {
      expect(clamped.placement.x).toBe(1);
      expect(clamped.placement.y).toBe(0);
    }
  });

  it("不改动输入", () => {
    const settings = { ...DEFAULT_SETTINGS, opacity: 5 };
    clampSettings(settings);
    expect(settings.opacity).toBe(5);
  });
});

describe("isValidSettings", () => {
  it("拒绝 null 与非对象", () => {
    expect(isValidSettings(null)).toBe(false);
    expect(isValidSettings("nope")).toBe(false);
  });

  it("拒绝未知的定位模式", () => {
    expect(
      isValidSettings({ ...DEFAULT_SETTINGS, placement: { mode: "spiral" } }),
    ).toBe(false);
  });

  it("拒绝未知的锚点", () => {
    expect(
      isValidSettings({
        ...DEFAULT_SETTINGS,
        placement: { mode: "anchor", anchor: "zz", offsetX: 0, offsetY: 0 },
      }),
    ).toBe(false);
  });

  it("拒绝缺字段的 source", () => {
    expect(
      isValidSettings({ ...DEFAULT_SETTINGS, source: { kind: "text" } }),
    ).toBe(false);
  });

  it("拒绝非有限数的数值字段", () => {
    expect(isValidSettings({ ...DEFAULT_SETTINGS, opacity: Number.NaN })).toBe(
      false,
    );
    expect(
      isValidSettings({
        ...DEFAULT_SETTINGS,
        rotation: Number.POSITIVE_INFINITY,
      }),
    ).toBe(false);
  });
});
