import { MAX_IMAGE_PIXELS, MAX_IMAGE_SIDE } from "@repo/image-core/io";
import { describe, expect, it } from "vitest";
import { aspectRatio, planFit, planResize } from "./geometry";

describe("aspectRatio", () => {
  it.each([
    ["1:1", 1],
    ["3:4", 0.75],
    ["4:3", 4 / 3],
    ["16:9", 16 / 9],
    ["9:16", 9 / 16],
  ] as const)("%s", (aspect, ratio) => {
    expect(aspectRatio(aspect)).toBeCloseTo(ratio);
  });
});

describe("planFit cover", () => {
  it("crops a landscape source to a centered square", () => {
    expect(
      planFit(3000, 2000, { aspect: "1:1", mode: "cover", marginPct: 0 }),
    ).toEqual({
      width: 2000,
      height: 2000,
      sourceRect: { x: 500, y: 0, width: 2000, height: 2000 },
      drawRect: { x: 0, y: 0, width: 2000, height: 2000 },
    });
  });

  it("crops a portrait source to 16:9", () => {
    const plan = planFit(1000, 2000, {
      aspect: "16:9",
      mode: "cover",
      marginPct: 0,
    });
    expect(plan.sourceRect).toEqual({ x: 0, y: 718, width: 1000, height: 563 });
    expect(plan.width / plan.height).toBeCloseTo(16 / 9, 1);
  });

  it("crops a landscape source to 3:4", () => {
    const plan = planFit(2000, 1000, {
      aspect: "3:4",
      mode: "cover",
      marginPct: 0,
    });
    expect(plan.width).toBe(750);
    expect(plan.height).toBe(1000);
    expect(plan.sourceRect).toEqual({ x: 625, y: 0, width: 750, height: 1000 });
  });

  it("never produces zero dimensions on tiny or extreme sources", () => {
    const wide = planFit(10000, 1, {
      aspect: "9:16",
      mode: "cover",
      marginPct: 0,
    });
    expect(wide.width).toBeGreaterThanOrEqual(1);
    expect(wide.height).toBeGreaterThanOrEqual(1);

    const tiny = planFit(2, 2, {
      aspect: "16:9",
      mode: "cover",
      marginPct: 0,
    });
    expect(tiny.width).toBeGreaterThanOrEqual(1);
    expect(tiny.height).toBeGreaterThanOrEqual(1);
  });
});

describe("planFit contain", () => {
  it("pads a landscape source to a square with no margin", () => {
    expect(
      planFit(3000, 2000, { aspect: "1:1", mode: "contain", marginPct: 0 }),
    ).toEqual({
      width: 3000,
      height: 3000,
      sourceRect: { x: 0, y: 0, width: 3000, height: 2000 },
      drawRect: { x: 0, y: 500, width: 3000, height: 2000 },
    });
  });

  it("leaves the requested margin on the limiting side", () => {
    const plan = planFit(1000, 1000, {
      aspect: "1:1",
      mode: "contain",
      marginPct: 7.5,
    });
    // 1000 / (1 - 0.15) = 1176.47 -> 1176; (1176 - 1000) / 2 = 88
    expect(plan.width).toBe(1176);
    expect(plan.drawRect).toEqual({ x: 88, y: 88, width: 1000, height: 1000 });
  });

  it("handles an extreme banner without zero-sized output", () => {
    const plan = planFit(4000, 200, {
      aspect: "1:1",
      mode: "contain",
      marginPct: 5,
    });
    expect(plan.width).toBe(plan.height);
    expect(plan.drawRect.height).toBeGreaterThan(0);
    expect(plan.width * plan.height).toBeLessThanOrEqual(MAX_IMAGE_PIXELS);
  });

  it("never clips drawRect on 9:16 contain when height rounds down", () => {
    const plan = planFit(1, 1005, {
      aspect: "9:16",
      mode: "contain",
      marginPct: 0,
    });
    expect(plan.drawRect.y).toBeGreaterThanOrEqual(0);
    expect(plan.drawRect.y + plan.drawRect.height).toBeLessThanOrEqual(
      plan.height,
    );
  });

  it("scales everything down to stay inside both pixel and side budgets", () => {
    const plan = planFit(6000, 5000, {
      aspect: "16:9",
      mode: "contain",
      marginPct: 20,
    });
    expect(plan.width * plan.height).toBeLessThanOrEqual(MAX_IMAGE_PIXELS);
    expect(Math.max(plan.width, plan.height)).toBeLessThanOrEqual(
      MAX_IMAGE_SIDE,
    );
    expect(plan.drawRect.width).toBeLessThan(6000);

    const extremeSide = planFit(10000, 1, {
      aspect: "16:9",
      mode: "contain",
      marginPct: 20,
    });
    expect(extremeSide.width * extremeSide.height).toBeLessThanOrEqual(
      MAX_IMAGE_PIXELS,
    );
    expect(Math.max(extremeSide.width, extremeSide.height)).toBeLessThanOrEqual(
      MAX_IMAGE_SIDE,
    );
    expect(extremeSide.drawRect.height).toBeGreaterThanOrEqual(1);
  });
});

describe("planResize", () => {
  it("scales the long side down", () => {
    expect(planResize(3000, 2000, { longSide: 1500, upscale: false })).toEqual({
      width: 1500,
      height: 1000,
      skipped: false,
    });
  });

  it("keeps a smaller source and flags it when upscale is off", () => {
    expect(planResize(300, 300, { longSide: 2000, upscale: false })).toEqual({
      width: 300,
      height: 300,
      skipped: true,
    });
  });

  it("does not flag skipped when source already equals longSide", () => {
    expect(planResize(2000, 1500, { longSide: 2000, upscale: false })).toEqual({
      width: 2000,
      height: 1500,
      skipped: false,
    });
  });

  it("upscales when allowed", () => {
    expect(planResize(300, 150, { longSide: 600, upscale: true })).toEqual({
      width: 600,
      height: 300,
      skipped: false,
    });
  });

  it("never returns a zero dimension", () => {
    expect(planResize(10000, 1, { longSide: 100, upscale: false }).height).toBe(
      1,
    );
  });
});
