import { describe, expect, it } from "vitest";
import {
  MAX_STITCH_PIXELS,
  MAX_STITCH_SIDE,
  planStitchLayout,
  resolveGridDimensions,
} from "./stitch-layout";

describe("planStitchLayout", () => {
  it("stacks pages vertically with gap and centers narrower pages horizontally", () => {
    // 72 DPI => scale = 1, so pt === px
    const plan = planStitchLayout(
      [
        { widthPt: 600, heightPt: 800 },
        { widthPt: 400, heightPt: 500 },
      ],
      { dpi: 72, direction: "vertical", gapPx: 20 },
    );

    expect(plan.clamped).toBe(false);
    expect(plan.columns).toBe(1);
    expect(plan.rows).toBe(2);
    expect(plan.width).toBe(600);
    expect(plan.height).toBe(800 + 20 + 500);
    expect(plan.slots[0]).toMatchObject({
      x: 0,
      y: 0,
      width: 600,
      height: 800,
    });
    expect(plan.slots[1]).toMatchObject({
      x: 100,
      y: 820,
      width: 400,
      height: 500,
    });
  });

  it("places pages horizontally with gap and centers shorter pages vertically", () => {
    const plan = planStitchLayout(
      [
        { widthPt: 300, heightPt: 400 },
        { widthPt: 500, heightPt: 200 },
      ],
      { dpi: 72, direction: "horizontal", gapPx: 12 },
    );

    expect(plan.clamped).toBe(false);
    expect(plan.columns).toBe(2);
    expect(plan.rows).toBe(1);
    expect(plan.width).toBe(300 + 12 + 500);
    expect(plan.height).toBe(400);
    expect(plan.slots[0]).toMatchObject({
      x: 0,
      y: 0,
      width: 300,
      height: 400,
    });
    expect(plan.slots[1]).toMatchObject({
      x: 312,
      y: 100,
      width: 500,
      height: 200,
    });
  });

  it("lays out pages in a rows x columns grid and centers mixed-size pages inside cells", () => {
    const plan = planStitchLayout(
      [
        { widthPt: 400, heightPt: 300 },
        { widthPt: 400, heightPt: 500 },
        { widthPt: 200, heightPt: 300 },
        { widthPt: 400, heightPt: 300 },
      ],
      { dpi: 72, direction: "grid", columns: 2, rows: 2, gapPx: 10 },
    );

    expect(plan.clamped).toBe(false);
    expect(plan.expandedRows).toBe(false);
    expect(plan.columns).toBe(2);
    expect(plan.rows).toBe(2);
    // Col 0 max=400, Col 1 max=400; Row 0 max=500, Row 1 max=300
    expect(plan.width).toBe(400 + 10 + 400);
    expect(plan.height).toBe(500 + 10 + 300);
    // Slot 0 centered vertically in 500px row -> y = 100
    expect(plan.slots[0]).toMatchObject({
      x: 0,
      y: 100,
      width: 400,
      height: 300,
      row: 0,
      col: 0,
    });
    // Slot 2 (200x300) centered horizontally in 400px col -> x = 100, y = 510
    expect(plan.slots[2]).toMatchObject({
      x: 100,
      y: 510,
      width: 200,
      height: 300,
      row: 1,
      col: 0,
    });
  });

  it("auto-expands rows when requested columns * rows cannot fit all pages (never drops pages)", () => {
    expect(resolveGridDimensions(7, 2, 2)).toEqual({
      columns: 2,
      rows: 4,
      expandedRows: true,
    });
    expect(resolveGridDimensions(5, 3, 2)).toEqual({
      columns: 3,
      rows: 2,
      expandedRows: false,
    });

    const pages = Array.from({ length: 7 }, () => ({
      widthPt: 200,
      heightPt: 300,
    }));
    const plan = planStitchLayout(pages, {
      dpi: 72,
      direction: "grid",
      columns: 2,
      rows: 2,
      gapPx: 10,
    });
    expect(plan.expandedRows).toBe(true);
    expect(plan.columns).toBe(2);
    expect(plan.rows).toBe(4);
    expect(plan.slots).toHaveLength(7);
  });

  it("proportionally clamps large grids and tall multi-page stitches inside browser canvas limits", () => {
    const pages = Array.from({ length: 25 }, () => ({
      widthPt: 595,
      heightPt: 842,
    }));
    const plan = planStitchLayout(pages, {
      dpi: 300,
      direction: "grid",
      columns: 5,
      rows: 5,
      gapPx: 12,
    });

    expect(plan.clamped).toBe(true);
    expect(plan.height).toBeLessThanOrEqual(MAX_STITCH_SIDE);
    expect(plan.width).toBeLessThanOrEqual(MAX_STITCH_SIDE);
    expect(plan.width * plan.height).toBeLessThanOrEqual(MAX_STITCH_PIXELS);
    expect(plan.slots).toHaveLength(25);
  });

  it("throws selectOnePage for empty input", () => {
    expect(() =>
      planStitchLayout([], { dpi: 150, direction: "vertical", gapPx: 0 }),
    ).toThrow();
  });
});
