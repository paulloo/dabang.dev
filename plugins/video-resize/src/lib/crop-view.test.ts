import { describe, expect, it } from "vitest";
import {
  DEFAULT_CROP_VIEW,
  MIN_ZOOM,
  MAX_ZOOM,
  clampView,
  panBy,
  viewToCrop,
  viewToEditorLayout,
  viewToLayout,
  videoCenterAnchor,
  zoomAt,
  type Size,
} from "./crop-view";

const landscape: Size = { width: 1920, height: 1080 };
const portrait: Size = { width: 1080, height: 1920 };
const square: Size = { width: 1000, height: 1000 };

const portraitFrame: Size = { width: 1080, height: 1920 };
const landscapeFrame: Size = { width: 1920, height: 1080 };
const squareFrame: Size = { width: 1080, height: 1080 };

describe("viewToCrop: default view is centred cover", () => {
  it("crops the sides of a landscape source for a portrait frame", () => {
    // 1920x1080 into 9:16 at zoom 1: the height is the limiting side, so the
    // full height is kept and the width becomes 1080 * (1080/1920) = 607.5.
    const crop = viewToCrop(DEFAULT_CROP_VIEW, portraitFrame, landscape);
    expect(crop.height).toBe(1080);
    expect(crop.width).toBe(608);
    expect(crop.top).toBe(0);
    expect(crop.left).toBe(656); // (1920 - 608) / 2
  });

  it("crops the top and bottom of a portrait source for a landscape frame", () => {
    const crop = viewToCrop(DEFAULT_CROP_VIEW, landscapeFrame, portrait);
    expect(crop.width).toBe(1080);
    expect(crop.height).toBe(608);
    expect(crop.left).toBe(0);
    expect(crop.top).toBe(656);
  });

  it("keeps the whole frame when source and frame share an aspect ratio", () => {
    const crop = viewToCrop(DEFAULT_CROP_VIEW, squareFrame, square);
    expect(crop).toEqual({ left: 0, top: 0, width: 1000, height: 1000 });
  });
});

describe("viewToCrop: invariants", () => {
  const cases: Array<{ frame: Size; source: Size; label: string }> = [
    { frame: portraitFrame, source: landscape, label: "landscape -> portrait" },
    { frame: landscapeFrame, source: portrait, label: "portrait -> landscape" },
    { frame: squareFrame, source: landscape, label: "landscape -> square" },
    { frame: squareFrame, source: portrait, label: "portrait -> square" },
    { frame: portraitFrame, source: square, label: "square -> portrait" },
  ];

  for (const { frame, source, label } of cases) {
    for (const zoom of [1, 1.5, 3, MAX_ZOOM]) {
      for (const [cx, cy] of [
        [0.5, 0.5],
        [0, 0],
        [1, 1],
        [0.2, 0.8],
      ]) {
        it(`${label} @ zoom ${zoom} centre ${cx},${cy} stays inside the source`, () => {
          const view = clampView(
            { zoom, centerX: cx, centerY: cy },
            frame,
            source,
          );
          const crop = viewToCrop(view, frame, source);
          expect(crop.left).toBeGreaterThanOrEqual(0);
          expect(crop.top).toBeGreaterThanOrEqual(0);
          expect(crop.left + crop.width).toBeLessThanOrEqual(source.width);
          expect(crop.top + crop.height).toBeLessThanOrEqual(source.height);
          expect(crop.width).toBeGreaterThan(0);
          expect(crop.height).toBeGreaterThan(0);
        });

        it(`${label} @ zoom ${zoom} centre ${cx},${cy} keeps the frame aspect`, () => {
          const view = clampView(
            { zoom, centerX: cx, centerY: cy },
            frame,
            source,
          );
          const crop = viewToCrop(view, frame, source);
          const cropAspect = crop.width / crop.height;
          const frameAspect = frame.width / frame.height;
          // Rounding to integer pixels moves the ratio slightly; 1% is well
          // inside what a single-pixel rounding can cause at these sizes.
          expect(Math.abs(cropAspect - frameAspect) / frameAspect).toBeLessThan(
            0.01,
          );
        });
      }
    }
  }
});

describe("clampView", () => {
  it("pins zoom to the [1, MAX_ZOOM] range", () => {
    expect(
      clampView(
        { zoom: 0.2, centerX: 0.5, centerY: 0.5 },
        portraitFrame,
        landscape,
      ).zoom,
    ).toBe(1);
    expect(
      clampView(
        { zoom: 99, centerX: 0.5, centerY: 0.5 },
        portraitFrame,
        landscape,
      ).zoom,
    ).toBe(MAX_ZOOM);
  });

  it("locks the centre on the axis that exactly fits at zoom 1", () => {
    // Landscape source into a portrait frame: the height fits exactly, so there
    // is no vertical freedom and centerY must stay at 0.5 whatever we ask for.
    const view = clampView(
      { zoom: 1, centerX: 0.9, centerY: 0.1 },
      portraitFrame,
      landscape,
    );
    expect(view.centerY).toBeCloseTo(0.5, 6);
    expect(view.centerX).toBeLessThan(0.9); // horizontal freedom exists, but bounded
  });

  it("allows movement on both axes once zoomed in", () => {
    const view = clampView(
      { zoom: 2, centerX: 0.9, centerY: 0.1 },
      portraitFrame,
      landscape,
    );
    expect(view.centerY).not.toBeCloseTo(0.5, 6);
  });
});

describe("viewToLayout", () => {
  it("sizes the video so the frame is exactly covered at zoom 1", () => {
    const layout = viewToLayout(DEFAULT_CROP_VIEW, portraitFrame, landscape);
    expect(layout.height).toBeCloseTo(1920, 4);
    expect(layout.width).toBeGreaterThanOrEqual(portraitFrame.width);
    expect(layout.top).toBeCloseTo(0, 4);
  });

  it("covers both limiting directions at zoom 1 (portrait source into landscape frame)", () => {
    const layout = viewToLayout(DEFAULT_CROP_VIEW, landscapeFrame, portrait);
    expect(layout.width).toBeGreaterThanOrEqual(landscapeFrame.width);
    expect(layout.height).toBeGreaterThanOrEqual(landscapeFrame.height);
    expect(layout.left).toBeCloseTo(0, 4);
  });

  it("agrees with viewToCrop about which source pixels are visible", () => {
    // ★ This is the anti-drift guarantee: whatever the layout puts under the
    // frame must be exactly what the exported crop keeps.
    for (const zoom of [1, 1.7, 4]) {
      for (const [cx, cy] of [
        [0.5, 0.5],
        [0.15, 0.85],
      ]) {
        const view = clampView(
          { zoom, centerX: cx, centerY: cy },
          portraitFrame,
          landscape,
        );
        const crop = viewToCrop(view, portraitFrame, landscape);
        const layout = viewToLayout(view, portraitFrame, landscape);
        const scale = layout.width / landscape.width;
        // Structural: viewToLayout MUST derive from viewToCrop's rounded rectangle.
        // If it ever recomputes its own scale these stop holding exactly, even though
        // the pixel positions below would still look close (max 0.676px deviation was
        // observed in independent reimplementation testing). These assertions catch
        // architectural drift that pixel-level checks miss.
        const expectedScale = Math.max(
          portraitFrame.width / crop.width,
          portraitFrame.height / crop.height,
        );
        expect(layout.width).toBeCloseTo(landscape.width * expectedScale, 9);
        expect(layout.height).toBeCloseTo(landscape.height * expectedScale, 9);
        expect(layout.left).toBeCloseTo(-crop.left * expectedScale, 9);
        expect(layout.top).toBeCloseTo(-crop.top * expectedScale, 9);
        // After rounding to integer pixels in viewToCrop, the crop's aspect ratio
        // drifts slightly from the frame's. One axis can never match exactly, but
        // the error is bounded to ±1 pixel. This verifies the anti-drift guarantee
        // (layout and crop agree about source pixels) and catches independent
        // viewToLayout implementations that drift from viewToCrop's result.
        expect(Math.abs(-layout.left / scale - crop.left)).toBeLessThanOrEqual(
          1,
        );
        expect(Math.abs(-layout.top / scale - crop.top)).toBeLessThanOrEqual(1);
        expect(
          Math.abs(portraitFrame.width / scale - crop.width),
        ).toBeLessThanOrEqual(1);
        expect(
          Math.abs(portraitFrame.height / scale - crop.height),
        ).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe("panBy", () => {
  it("moves the visible region opposite to the drag direction", () => {
    // Dragging the video right reveals source pixels further LEFT.
    const start = clampView(
      { zoom: 2, centerX: 0.5, centerY: 0.5 },
      portraitFrame,
      landscape,
    );
    const moved = panBy(start, 100, 0, portraitFrame, landscape);
    expect(moved.centerX).toBeLessThan(start.centerX);
  });

  it("is reversible within the clamped range", () => {
    const start = clampView(
      { zoom: 3, centerX: 0.5, centerY: 0.5 },
      portraitFrame,
      landscape,
    );
    const there = panBy(start, 40, 25, portraitFrame, landscape);
    const back = panBy(there, -40, -25, portraitFrame, landscape);
    expect(back.centerX).toBeCloseTo(start.centerX, 6);
    expect(back.centerY).toBeCloseTo(start.centerY, 6);
  });

  it("cannot push the crop outside the source", () => {
    const start = clampView(
      { zoom: 1.2, centerX: 0.5, centerY: 0.5 },
      portraitFrame,
      landscape,
    );
    const shoved = panBy(start, -100000, -100000, portraitFrame, landscape);
    const crop = viewToCrop(shoved, portraitFrame, landscape);
    expect(crop.left + crop.width).toBeLessThanOrEqual(landscape.width);
    expect(crop.top + crop.height).toBeLessThanOrEqual(landscape.height);
  });

  it("does not move on an axis that has no freedom", () => {
    const start = clampView(DEFAULT_CROP_VIEW, portraitFrame, landscape);
    const moved = panBy(start, 0, 500, portraitFrame, landscape);
    expect(moved.centerY).toBeCloseTo(0.5, 6);
  });
});

describe("zoomAt", () => {
  it("does not accumulate centre drift across repeated centred zooms", () => {
    const start = clampView(
      { zoom: 2.3, centerX: 0.42, centerY: 0.55 },
      portraitFrame,
      landscape,
    );
    const anchor = {
      x: portraitFrame.width / 2,
      y: portraitFrame.height / 2,
    };

    let zoomed = start;
    for (let index = 0; index < 40; index += 1) {
      zoomed = zoomAt(
        zoomed,
        zoomed.zoom * 1.01,
        anchor,
        portraitFrame,
        landscape,
      );
    }

    expect(zoomed.centerX).toBeCloseTo(start.centerX, 10);
    expect(zoomed.centerY).toBeCloseTo(start.centerY, 10);
  });

  it("keeps the source pixel under the anchor in place", () => {
    const frame = portraitFrame;
    const source = landscape;
    const start = clampView(
      { zoom: 1.5, centerX: 0.5, centerY: 0.5 },
      frame,
      source,
    );
    const anchor = { x: 200, y: 400 };

    const cropBefore = viewToCrop(start, frame, source);
    const scaleBefore = frame.width / cropBefore.width;
    const sourceUnderAnchor = {
      x: cropBefore.left + anchor.x / scaleBefore,
      y: cropBefore.top + anchor.y / scaleBefore,
    };

    const zoomed = zoomAt(start, 3, anchor, frame, source);
    const cropAfter = viewToCrop(zoomed, frame, source);
    const scaleAfter = frame.width / cropAfter.width;
    const sourceUnderAnchorAfter = {
      x: cropAfter.left + anchor.x / scaleAfter,
      y: cropAfter.top + anchor.y / scaleAfter,
    };

    // Within a source pixel — integer rounding of the crop rect moves it slightly.
    expect(sourceUnderAnchorAfter.x).toBeCloseTo(sourceUnderAnchor.x, 0);
    expect(sourceUnderAnchorAfter.y).toBeCloseTo(sourceUnderAnchor.y, 0);
  });

  it("clamps the requested zoom", () => {
    const start = clampView(DEFAULT_CROP_VIEW, portraitFrame, landscape);
    const anchor = { x: 0, y: 0 };
    expect(zoomAt(start, 0.1, anchor, portraitFrame, landscape).zoom).toBe(
      MIN_ZOOM,
    );
    expect(zoomAt(start, 999, anchor, portraitFrame, landscape).zoom).toBe(
      MAX_ZOOM,
    );
  });

  it("re-centres when zooming back out to 1", () => {
    const start = clampView(
      { zoom: 4, centerX: 0.2, centerY: 0.8 },
      portraitFrame,
      landscape,
    );
    const out = zoomAt(start, 1, { x: 540, y: 960 }, portraitFrame, landscape);
    // At zoom 1 the vertical axis has no freedom, so it must land back at 0.5.
    expect(out.centerY).toBeCloseTo(0.5, 6);
  });
});

describe("viewToEditorLayout", () => {
  const editor = { width: 640, height: 420 };

  it("shows the real video boundary around a centred output frame", () => {
    const layout = viewToEditorLayout(
      DEFAULT_CROP_VIEW,
      portraitFrame,
      landscape,
      editor,
    );

    expect(layout.frame.left + layout.frame.width / 2).toBeCloseTo(
      editor.width / 2,
      6,
    );
    expect(layout.frame.top + layout.frame.height / 2).toBeCloseTo(
      editor.height / 2,
      6,
    );
    expect(layout.video.width).toBeGreaterThan(layout.frame.width);
    expect(layout.video.left).toBeGreaterThanOrEqual(0);
    expect(layout.video.left + layout.video.width).toBeLessThanOrEqual(
      editor.width,
    );
  });

  it("keeps a fixed editor camera while the video is resized", () => {
    const initial = viewToEditorLayout(
      DEFAULT_CROP_VIEW,
      portraitFrame,
      landscape,
      editor,
    );
    const zoomed = viewToEditorLayout(
      { ...DEFAULT_CROP_VIEW, zoom: 2 },
      portraitFrame,
      landscape,
      editor,
    );

    expect(zoomed.scale).toBeCloseTo(initial.scale, 10);
    expect(zoomed.frame).toEqual(initial.frame);
    expect(zoomed.video.width).toBeCloseTo(initial.video.width * 2, 6);
  });

  it("zooms around the actual video centre without visual drift", () => {
    const start = clampView(
      { zoom: 2, centerX: 0.42, centerY: 0.55 },
      portraitFrame,
      landscape,
    );
    const anchor = videoCenterAnchor(start, portraitFrame, landscape);
    const before = viewToEditorLayout(start, portraitFrame, landscape, editor);
    const next = zoomAt(
      start,
      start.zoom * 1.2,
      anchor,
      portraitFrame,
      landscape,
    );
    const after = viewToEditorLayout(next, portraitFrame, landscape, editor);

    expect(after.video.left + after.video.width / 2).toBeCloseTo(
      before.video.left + before.video.width / 2,
      6,
    );
    expect(after.video.top + after.video.height / 2).toBeCloseTo(
      before.video.top + before.video.height / 2,
      6,
    );
  });
});

describe("viewToCrop: extreme aspect ratios never round a dimension to 0", () => {
  // An "exact" frame of 2×7680 against a 1920×1080 source (both dimensions
  // individually valid per frameSettingsError) is extreme enough that the
  // limiting side's crop dimension rounds to 0 without a floor: coverScale
  // is set by height (7680/1080 ≈ 7.11), so the unclamped crop width would
  // be 2/7.11 ≈ 0.28 → Math.round → 0. A 0-width crop makes
  // viewToLayout's frame.width / crop.width divide by zero (Infinity), and
  // would make mediabunny's own crop validation throw at export time.
  const tallNarrowFrame: Size = { width: 2, height: 7680 };

  it("clamps the crop's limiting dimension to at least 1px instead of 0", () => {
    const crop = viewToCrop(DEFAULT_CROP_VIEW, tallNarrowFrame, landscape);
    expect(crop.width).toBeGreaterThanOrEqual(1);
    expect(crop.height).toBeGreaterThanOrEqual(1);
  });

  it("keeps viewToLayout finite for the same extreme frame", () => {
    const layout = viewToLayout(DEFAULT_CROP_VIEW, tallNarrowFrame, landscape);
    expect(Number.isFinite(layout.width)).toBe(true);
    expect(Number.isFinite(layout.height)).toBe(true);
    expect(Number.isFinite(layout.left)).toBe(true);
    expect(Number.isFinite(layout.top)).toBe(true);
  });
});
