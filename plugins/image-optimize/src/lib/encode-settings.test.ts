import { describe, expect, it } from "vitest";
import {
  DEFAULT_ENCODE_SETTINGS,
  METHOD_RANGE,
  QUALITY_RANGE,
  TARGET_WIDTH_RANGE,
  toWebpOptions,
  validateEncodeSettings,
  validateTargetWidth,
} from "./encode-settings";

describe("validateTargetWidth", () => {
  it("accepts the whole supported range", () => {
    expect(validateTargetWidth(TARGET_WIDTH_RANGE.min)).toBeNull();
    expect(validateTargetWidth(1200)).toBeNull();
    expect(validateTargetWidth(TARGET_WIDTH_RANGE.max)).toBeNull();
  });

  it("rejects values outside it, and non-integers", () => {
    expect(validateTargetWidth(TARGET_WIDTH_RANGE.min - 1)).not.toBeNull();
    expect(validateTargetWidth(TARGET_WIDTH_RANGE.max + 1)).not.toBeNull();
    expect(validateTargetWidth(1200.5)).not.toBeNull();
    // An emptied number input yields NaN via Number("").
    expect(validateTargetWidth(Number.NaN)).not.toBeNull();
  });
});

describe("validateEncodeSettings", () => {
  it("accepts the shipped defaults", () => {
    expect(validateEncodeSettings(DEFAULT_ENCODE_SETTINGS)).toBeNull();
  });

  it("rejects out-of-range quality", () => {
    for (const quality of [QUALITY_RANGE.min - 1, QUALITY_RANGE.max + 1, 82.5]) {
      expect(
        validateEncodeSettings({ ...DEFAULT_ENCODE_SETTINGS, quality }),
      ).not.toBeNull();
    }
  });

  it("rejects out-of-range method", () => {
    for (const method of [METHOD_RANGE.min - 1, METHOD_RANGE.max + 1]) {
      expect(
        validateEncodeSettings({ ...DEFAULT_ENCODE_SETTINGS, method }),
      ).not.toBeNull();
    }
  });

  it("accepts method 0, which is falsy but valid", () => {
    expect(
      validateEncodeSettings({ ...DEFAULT_ENCODE_SETTINGS, method: 0 }),
    ).toBeNull();
  });
});

describe("toWebpOptions", () => {
  it("maps onto libwebp's WebPConfig field names", () => {
    expect(
      toWebpOptions({ quality: 90, method: 6, useSharpYuv: true }),
    ).toEqual({ quality: 90, method: 6, use_sharp_yuv: 1 });
  });

  it("encodes the sharp-YUV flag as libwebp's 0/1 int", () => {
    expect(
      toWebpOptions({ quality: 82, method: 4, useSharpYuv: false })
        .use_sharp_yuv,
    ).toBe(0);
  });
});
