import { describe, expect, it } from "vitest";
import { buildResizeOutputName, validateFile } from "./resize-batch";

describe("validateFile", () => {
  it("accepts supported raster images by MIME or extension", () => {
    const jpg = new File([new Uint8Array(8)], "photo.jpg", {
      type: "image/jpeg",
    });
    const avif = new File([new Uint8Array(8)], "hero.avif", { type: "" });
    expect(validateFile(jpg)).toBeNull();
    expect(validateFile(avif)).toBeNull();
  });

  it("rejects non-image files", () => {
    const txt = new File([new Uint8Array(8)], "notes.txt", {
      type: "text/plain",
    });
    expect(validateFile(txt)).not.toBeNull();
  });
});

describe("buildResizeOutputName", () => {
  it("appends output dimensions suffix and target extension", () => {
    expect(buildResizeOutputName("hero banner!.png", 1080, 720, "jpeg")).toBe(
      "hero-banner-1080x720.jpg",
    );
    expect(buildResizeOutputName("avatar.webp", 512, 512, "webp")).toBe(
      "avatar-512x512.webp",
    );
  });
});
