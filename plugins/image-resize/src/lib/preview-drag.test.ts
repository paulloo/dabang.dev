import { describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS } from "../options";
import {
  applyKeyboardResizeNudge,
  applyPreviewDrag,
  computeDisplayScale,
  type DragStartSnapshot,
} from "./preview-drag";

describe("computeDisplayScale", () => {
  it("fits the larger of source and target inside the stage", () => {
    expect(computeDisplayScale(1000, 500, 2000, 1000, 400, 400)).toBe(0.2);
    expect(computeDisplayScale(2000, 1000, 500, 250, 400, 400)).toBe(0.2);
  });
});

describe("applyPreviewDrag", () => {
  const baseSnapshot: DragStartSnapshot = {
    handle: "e",
    settings: {
      ...DEFAULT_OPTIONS,
      mode: "exact",
      width: 800,
      height: 400,
      lockAspect: true,
    },
    startCanvasWidth: 800,
    startCanvasHeight: 400,
    sourceWidth: 1600,
    sourceHeight: 800,
    displayScale: 0.5,
  };

  it("tracks centered edge handle 1:1 (2x delta) and preserves aspect ratio when locked", () => {
    // Moving right edge +50 CSS px at scale 0.5 => +200 image px width (800 -> 1000), height 400 -> 500
    const next = applyPreviewDrag(baseSnapshot, 50, 0);
    expect(next.width).toBe(1000);
    expect(next.height).toBe(500);
  });

  it("changes only width when dragging east handle with aspect unlocked", () => {
    const next = applyPreviewDrag(
      {
        ...baseSnapshot,
        settings: { ...baseSnapshot.settings, lockAspect: false },
      },
      50,
      0,
    );
    expect(next.width).toBe(1000);
    expect(next.height).toBe(400);
  });

  it("changes both dimensions independently on corner drag when unlocked, or proportionally with Shift", () => {
    const unlockedSnap: DragStartSnapshot = {
      ...baseSnapshot,
      handle: "se",
      settings: { ...baseSnapshot.settings, lockAspect: false },
    };

    const free = applyPreviewDrag(unlockedSnap, 25, -25, false);
    expect(free.width).toBe(900);
    expect(free.height).toBe(300);

    const shiftLocked = applyPreviewDrag(unlockedSnap, 25, -10, true);
    expect(shiftLocked.width).toBe(900);
    expect(shiftLocked.height).toBe(450);
  });

  it("auto-disables noUpscale when user deliberately drags past source dimensions", () => {
    const next = applyPreviewDrag(
      {
        ...baseSnapshot,
        settings: { ...baseSnapshot.settings, noUpscale: true },
      },
      300, // +1200 image px -> 2000 > 1600
      0,
    );
    expect(next.width).toBe(2000);
    expect(next.noUpscale).toBe(false);
  });

  it("adjusts percentage in percent mode", () => {
    const snap: DragStartSnapshot = {
      ...baseSnapshot,
      handle: "se",
      settings: { ...DEFAULT_OPTIONS, mode: "percent", percent: 50 },
      startCanvasWidth: 800,
      startCanvasHeight: 400,
    };
    // +100 CSS px at scale 0.5 => +400 image px => 1200 / 1600 = 75%
    const next = applyPreviewDrag(snap, 100, 50);
    expect(next.percent).toBe(75);
  });

  it("adjusts sideLength in single-side mode", () => {
    const snap: DragStartSnapshot = {
      ...baseSnapshot,
      handle: "e",
      settings: {
        ...DEFAULT_OPTIONS,
        mode: "side",
        sideAxis: "longest",
        sideLength: 800,
      },
      startCanvasWidth: 800,
      startCanvasHeight: 400,
    };
    const next = applyPreviewDrag(snap, -50, 0);
    expect(next.sideLength).toBe(600);
  });
});

describe("applyKeyboardResizeNudge", () => {
  it("nudges exact width with arrow keys on east handle", () => {
    const settings = {
      ...DEFAULT_OPTIONS,
      mode: "exact" as const,
      width: 800,
      height: 400,
      lockAspect: false,
    };
    const nudged = applyKeyboardResizeNudge(
      settings,
      "e",
      1600,
      800,
      "ArrowRight",
      false,
    );
    expect(nudged?.width).toBe(820);
    expect(nudged?.height).toBe(400);
  });

  it("nudges percentage by 5% (or 1% with fine/Shift)", () => {
    const settings = {
      ...DEFAULT_OPTIONS,
      mode: "percent" as const,
      percent: 50,
    };
    expect(
      applyKeyboardResizeNudge(settings, "e", 1600, 800, "ArrowRight", false)
        ?.percent,
    ).toBe(55);
    expect(
      applyKeyboardResizeNudge(settings, "e", 1600, 800, "ArrowLeft", true)
        ?.percent,
    ).toBe(49);
  });
});
