import {
  DEFAULT_SETTINGS,
  type WatermarkSettings,
} from "@repo/watermark-core/render";
import { describe, expect, it } from "vitest";
import {
  OVERLAY_MAX_SIDE,
  overlayPixelSize,
  toPdfWatermarkSettings,
  validateWatermark,
} from "./watermark-options";

describe("toPdfWatermarkSettings", () => {
  it("keeps anchor and tile placements untouched", () => {
    expect(toPdfWatermarkSettings(DEFAULT_SETTINGS)).toBe(DEFAULT_SETTINGS);
    const tiled: WatermarkSettings = {
      ...DEFAULT_SETTINGS,
      placement: {
        mode: "tile",
        angle: -30,
        gapX: 30,
        gapY: 30,
        stagger: true,
      },
    };
    expect(toPdfWatermarkSettings(tiled)).toBe(tiled);
  });

  it("turns free placement, which PDF has no drag UI for, into centered anchor", () => {
    const free: WatermarkSettings = {
      ...DEFAULT_SETTINGS,
      placement: { mode: "free", x: 0.2, y: 0.8 },
    };
    expect(toPdfWatermarkSettings(free).placement).toEqual({
      mode: "anchor",
      anchor: "mc",
      offsetX: 0,
      offsetY: 0,
    });
  });
});

describe("validateWatermark", () => {
  it("accepts the defaults", () => {
    expect(validateWatermark(DEFAULT_SETTINGS, false)).toBeNull();
  });

  it("requires non-blank text", () => {
    const blank: WatermarkSettings = {
      ...DEFAULT_SETTINGS,
      source: {
        ...DEFAULT_SETTINGS.source,
        kind: "text",
        text: "   ",
      } as WatermarkSettings["source"],
    };
    expect(validateWatermark(blank, false)).toEqual({
      code: "watermarkTextRequired",
    });
  });

  it("requires a logo image in logo mode", () => {
    const logo: WatermarkSettings = {
      ...DEFAULT_SETTINGS,
      source: { kind: "logo", widthPct: 20 },
    };
    expect(validateWatermark(logo, false)).toEqual({
      code: "watermarkLogoRequired",
    });
    expect(validateWatermark(logo, true)).toBeNull();
  });
});

describe("overlayPixelSize", () => {
  it("renders at 2 px per pt", () => {
    expect(overlayPixelSize({ width: 595, height: 842 })).toEqual({
      width: 1190,
      height: 1684,
    });
  });

  it("caps the long side while keeping the aspect ratio", () => {
    const size = overlayPixelSize({ width: 2384, height: 3370 });
    expect(size.height).toBe(OVERLAY_MAX_SIDE);
    expect(size.width).toBe(Math.round((2384 / 3370) * OVERLAY_MAX_SIDE));
  });

  it("never returns an empty canvas", () => {
    expect(overlayPixelSize({ width: 0.1, height: 0.1 })).toEqual({
      width: 1,
      height: 1,
    });
  });
});
