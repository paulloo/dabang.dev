import { describe, expect, it } from "vitest";
import { THUMBNAIL_LONG_SIDE, thumbnailScale } from "./thumbnail-size";

describe("thumbnailScale", () => {
  it("fits the long side to 240 CSS px at 1x", () => {
    expect(thumbnailScale(612, 792, 1) * 792).toBeCloseTo(THUMBNAIL_LONG_SIDE);
    expect(thumbnailScale(792, 612, 1) * 792).toBeCloseTo(THUMBNAIL_LONG_SIDE);
  });
  it("doubles for retina and caps at 2x", () => {
    expect(thumbnailScale(600, 600, 2) * 600).toBeCloseTo(480);
    expect(thumbnailScale(600, 600, 3) * 600).toBeCloseTo(480);
  });
  it("never goes below 1x", () => {
    expect(thumbnailScale(600, 600, 0.5) * 600).toBeCloseTo(240);
  });
});
