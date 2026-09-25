import { describe, expect, it } from "vitest";
import {
  BLUR_RADIUS,
  SHARPEN_AMOUNT,
  SHARPEN_RADIUS,
  SHARPEN_THRESHOLD,
  clampToRange,
  isNoOp,
  validateSettings,
} from "./adjust-options";

describe("clampToRange", () => {
  it("passes an in-range value through", () => {
    expect(clampToRange(10, BLUR_RADIUS)).toBe(10);
  });

  it("clamps to both ends", () => {
    expect(clampToRange(-5, BLUR_RADIUS)).toBe(BLUR_RADIUS.min);
    expect(clampToRange(9999, BLUR_RADIUS)).toBe(BLUR_RADIUS.max);
  });

  it("falls back to the minimum for a non-finite value", () => {
    expect(clampToRange(Number.NaN, BLUR_RADIUS)).toBe(BLUR_RADIUS.min);
    expect(clampToRange(Number.POSITIVE_INFINITY, BLUR_RADIUS)).toBe(
      BLUR_RADIUS.min,
    );
  });
});

describe("validateSettings", () => {
  it("accepts a blur at either end of its range", () => {
    expect(validateSettings({ mode: "blur", radius: BLUR_RADIUS.min })).toEqual(
      {
        ok: true,
      },
    );
    expect(validateSettings({ mode: "blur", radius: BLUR_RADIUS.max })).toEqual(
      {
        ok: true,
      },
    );
  });

  it("rejects an out-of-range blur radius", () => {
    const result = validateSettings({ mode: "blur", radius: 500 });
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.field).toBe("blurRadius");
  });

  it("rejects a non-finite radius rather than passing NaN to the filter", () => {
    expect(validateSettings({ mode: "blur", radius: Number.NaN }).ok).toBe(
      false,
    );
  });

  it("accepts a valid sharpen", () => {
    expect(
      validateSettings({
        mode: "sharpen",
        radius: 2,
        amount: 1,
        threshold: 4,
      }),
    ).toEqual({ ok: true });
  });

  it("names the offending sharpen field", () => {
    const badRadius = validateSettings({
      mode: "sharpen",
      radius: SHARPEN_RADIUS.max + 1,
      amount: 1,
      threshold: 4,
    });
    expect(badRadius.ok === false && badRadius.field).toBe("sharpenRadius");

    const badAmount = validateSettings({
      mode: "sharpen",
      radius: 2,
      amount: SHARPEN_AMOUNT.max + 1,
      threshold: 4,
    });
    expect(badAmount.ok === false && badAmount.field).toBe("sharpenAmount");

    const badThreshold = validateSettings({
      mode: "sharpen",
      radius: 2,
      amount: 1,
      threshold: SHARPEN_THRESHOLD.max + 1,
    });
    expect(badThreshold.ok === false && badThreshold.field).toBe("threshold");
  });
});

describe("isNoOp", () => {
  it("treats a zero blur radius as off", () => {
    expect(isNoOp({ mode: "blur", radius: 0 })).toBe(true);
    expect(isNoOp({ mode: "blur", radius: 1 })).toBe(false);
  });

  it("treats a zero sharpen amount as off", () => {
    expect(
      isNoOp({ mode: "sharpen", radius: 2, amount: 0, threshold: 0 }),
    ).toBe(true);
    expect(
      isNoOp({ mode: "sharpen", radius: 2, amount: 1, threshold: 0 }),
    ).toBe(false);
  });
});
