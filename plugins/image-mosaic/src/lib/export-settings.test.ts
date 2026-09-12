import { describe, expect, it } from "vitest";
import { buildMosaicOutputName } from "./export-settings";

describe("buildMosaicOutputName", () => {
  it("appends the mosaic suffix and keeps the chosen format's extension", () => {
    expect(buildMosaicOutputName("photo.jpg", "png")).toBe("photo-mosaic.png");
  });

  it("swaps the extension to match the chosen format regardless of the source extension", () => {
    expect(buildMosaicOutputName("photo.png", "jpeg")).toBe("photo-mosaic.jpg");
    expect(buildMosaicOutputName("photo.png", "webp")).toBe("photo-mosaic.webp");
  });

  it("keeps a CJK filename intact", () => {
    expect(buildMosaicOutputName("证件照.png", "png")).toBe("证件照-mosaic.png");
  });

  it("strips only the last extension, leaving embedded dots in the base alone", () => {
    expect(buildMosaicOutputName("v1.2.photo.png", "png")).toBe("v1.2.photo-mosaic.png");
  });
});
