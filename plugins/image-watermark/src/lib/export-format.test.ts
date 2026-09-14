import { describe, expect, it } from "vitest";
import {
  buildWatermarkOutputName,
  resolveExportFormat,
  resolveSourceFormat,
} from "./export-format";

describe("resolveSourceFormat", () => {
  it("maps each supported MIME type to its matching format", () => {
    expect(resolveSourceFormat("image/jpeg")).toBe("jpeg");
    expect(resolveSourceFormat("image/png")).toBe("png");
    expect(resolveSourceFormat("image/webp")).toBe("webp");
  });

  it("falls back to png for a MIME type outside the supported set", () => {
    expect(resolveSourceFormat("image/gif")).toBe("png");
    expect(resolveSourceFormat("image/tiff")).toBe("png");
    expect(resolveSourceFormat("")).toBe("png");
  });
});

describe("resolveExportFormat", () => {
  it("resolves per-source when the choice is 'source'", () => {
    expect(resolveExportFormat("source", "image/jpeg")).toBe("jpeg");
    expect(resolveExportFormat("source", "image/png")).toBe("png");
    expect(resolveExportFormat("source", "image/gif")).toBe("png");
  });

  it("ignores the source MIME type when a specific format is chosen", () => {
    expect(resolveExportFormat("webp", "image/png")).toBe("webp");
    expect(resolveExportFormat("png", "image/jpeg")).toBe("png");
  });
});

describe("buildWatermarkOutputName", () => {
  it("appends the watermark suffix and the target extension", () => {
    expect(buildWatermarkOutputName("photo.jpg", "png", new Set())).toBe(
      "photo-watermark.png",
    );
  });

  it("swaps the extension to match the chosen format regardless of the source extension", () => {
    expect(buildWatermarkOutputName("photo.png", "jpeg", new Set())).toBe(
      "photo-watermark.jpg",
    );
  });

  it("de-duplicates against names already used in the batch", () => {
    const used = new Set(["photo-watermark.png"]);
    expect(buildWatermarkOutputName("photo.jpg", "png", used)).toBe(
      "photo-watermark-2.png",
    );
  });

  it("sanitizes characters that would be unsafe as a zip entry name", () => {
    expect(buildWatermarkOutputName("My Photo!.png", "png", new Set())).toBe(
      "My-Photo-watermark.png",
    );
  });

  it("keeps a CJK filename intact", () => {
    expect(buildWatermarkOutputName("产品图.png", "png", new Set())).toBe(
      "产品图-watermark.png",
    );
  });
});
