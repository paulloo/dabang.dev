// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  dedupeZipEntries,
  extensionForMime,
  outputFilename,
  slugName,
  zipName,
} from "./filenames";

describe("filenames", () => {
  it("maps output MIME types to extensions", () => {
    expect(extensionForMime("image/jpeg")).toBe("jpg");
    expect(extensionForMime("image/png")).toBe("png");
    expect(extensionForMime("image/webp")).toBe("webp");
    expect(extensionForMime("IMAGE/JPEG; charset=binary")).toBe("jpg");
    expect(extensionForMime("application/octet-stream")).toBeNull();
  });

  it("derives slugged output names while preserving or aligning extensions", () => {
    expect(slugName("shoe.jpg", "amazon")).toBe("shoe-amazon.jpg");
    expect(slugName("noext", "x")).toBe("noext-x");
    expect(outputFilename("shoe.HEIC", "amazon", "image/jpeg")).toBe(
      "shoe-amazon.jpg",
    );
    expect(outputFilename("shot.png", "youtube", "image/webp")).toBe(
      "shot-youtube.webp",
    );
    expect(outputFilename(".hidden", "shopify", "image/png")).toBe(
      ".hidden-shopify.png",
    );
    expect(outputFilename("noext", "x")).toBe("noext-x");
  });

  it("formats timestamped ZIP filenames", () => {
    expect(zipName("amazon", new Date(2026, 9, 2, 9, 5))).toBe(
      "amazon-20261002-0905.zip",
    );
  });

  it("disambiguates colliding filenames for ZIP export", () => {
    const bytes = new Uint8Array([1]);
    const result = dedupeZipEntries([
      { filename: "shoe-amazon.jpg", bytes },
      { filename: "shoe-amazon.jpg", bytes },
      { filename: "shoe-amazon.jpg", bytes },
      { filename: "bag-amazon.jpg", bytes },
    ]);
    expect(result.map((entry) => entry.filename)).toEqual([
      "shoe-amazon.jpg",
      "shoe-amazon-2.jpg",
      "shoe-amazon-3.jpg",
      "bag-amazon.jpg",
    ]);
  });
});
