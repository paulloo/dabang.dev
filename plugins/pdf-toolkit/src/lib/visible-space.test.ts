import { describe, expect, it } from "vitest";
import type { Quarter } from "../protocol";
import { toPagePlacement, visibleSize, type Box } from "./visible-space";

// A viewer shows page content rotated clockwise by /Rotate. Written out here
// independently of the implementation so the test checks the inverse, not the
// same formula twice.
function pageToVisible(crop: Box, rotation: Quarter, px: number, py: number) {
  const dx = px - crop.x;
  const dy = py - crop.y;
  switch (rotation) {
    case 0:
      return { u: dx, v: dy };
    case 90:
      return { u: dy, v: crop.width - dx };
    case 180:
      return { u: crop.width - dx, v: crop.height - dy };
    case 270:
      return { u: crop.height - dy, v: dx };
  }
}

const CROP: Box = { x: 18, y: 36, width: 600, height: 800 };
const ROTATIONS: Quarter[] = [0, 90, 180, 270];

describe("visibleSize", () => {
  it("swaps width and height for quarter turns", () => {
    expect(visibleSize(CROP, 0)).toEqual({ width: 600, height: 800 });
    expect(visibleSize(CROP, 90)).toEqual({ width: 800, height: 600 });
    expect(visibleSize(CROP, 180)).toEqual({ width: 600, height: 800 });
    expect(visibleSize(CROP, 270)).toEqual({ width: 800, height: 600 });
  });
});

describe("toPagePlacement", () => {
  it.each(ROTATIONS)(
    "maps visible points back to themselves at /Rotate %i",
    (rotation) => {
      const { width, height } = visibleSize(CROP, rotation);
      const points = [
        [0, 0],
        [width, 0],
        [0, height],
        [width, height],
        [123.5, 77.25],
      ];
      for (const [u, v] of points) {
        const placement = toPagePlacement(CROP, rotation, u, v);
        const back = pageToVisible(CROP, rotation, placement.x, placement.y);
        expect(back.u).toBeCloseTo(u);
        expect(back.v).toBeCloseTo(v);
      }
    },
  );

  it.each(ROTATIONS)(
    "rotates drawn objects by the page rotation at /Rotate %i",
    (rotation) => {
      expect(toPagePlacement(CROP, rotation, 10, 20).rotate).toBe(rotation);
    },
  );

  it("places a full-page overlay at the corner that becomes the visible origin", () => {
    expect(toPagePlacement(CROP, 0, 0, 0)).toEqual({ x: 18, y: 36, rotate: 0 });
    expect(toPagePlacement(CROP, 90, 0, 0)).toEqual({
      x: 618,
      y: 36,
      rotate: 90,
    });
    expect(toPagePlacement(CROP, 180, 0, 0)).toEqual({
      x: 618,
      y: 836,
      rotate: 180,
    });
    expect(toPagePlacement(CROP, 270, 0, 0)).toEqual({
      x: 18,
      y: 836,
      rotate: 270,
    });
  });
});
