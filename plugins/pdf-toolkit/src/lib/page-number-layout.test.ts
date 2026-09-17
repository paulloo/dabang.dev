import { describe, expect, it } from "vitest";
import { NUMBER_POSITIONS } from "./page-number-options";
import { pageNumberOrigin } from "./page-number-layout";

const PAGE = { width: 600, height: 800 };
const TEXT = { width: 40, height: 10 };

describe("pageNumberOrigin", () => {
  it("keeps the text box margin away from the nearest edges", () => {
    const margin = 24;
    const expected = {
      tl: { u: 24, v: 766 },
      tc: { u: 280, v: 766 },
      tr: { u: 536, v: 766 },
      bl: { u: 24, v: 24 },
      bc: { u: 280, v: 24 },
      br: { u: 536, v: 24 },
    };
    for (const position of NUMBER_POSITIONS) {
      expect(pageNumberOrigin(position, PAGE, TEXT, margin)).toEqual(
        expected[position],
      );
    }
  });

  it("stays inside the page for every position", () => {
    for (const position of NUMBER_POSITIONS) {
      const { u, v } = pageNumberOrigin(position, PAGE, TEXT, 0);
      expect(u).toBeGreaterThanOrEqual(0);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(u + TEXT.width).toBeLessThanOrEqual(PAGE.width);
      expect(v + TEXT.height).toBeLessThanOrEqual(PAGE.height);
    }
  });
});
