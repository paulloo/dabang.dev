import { describe, expect, it } from "vitest";
import { buildConvertOutputName, validateFile } from "./convert-batch";

describe("validateFile", () => {
  it("accepts common raster formats by MIME or extension", () => {
    const png = new File([new Uint8Array(8)], "logo.png", {
      type: "image/png",
    });
    const avif = new File([new Uint8Array(8)], "photo.avif", { type: "" });
    const ico = new File([new Uint8Array(8)], "favicon.ico", {
      type: "image/x-icon",
    });

    expect(validateFile(png)).toBeNull();
    expect(validateFile(avif)).toBeNull();
    expect(validateFile(ico)).toBeNull();
  });

  it("rejects non-image files", () => {
    const pdf = new File([new Uint8Array(8)], "doc.pdf", {
      type: "application/pdf",
    });
    expect(validateFile(pdf)).not.toBeNull();
  });
});

describe("buildConvertOutputName", () => {
  it("replaces extension with target format extension and sanitizes unsafe characters", () => {
    expect(buildConvertOutputName("hero banner!.png", "webp")).toBe(
      "hero-banner.webp",
    );
    expect(buildConvertOutputName("avatar.webp", "jpeg")).toBe("avatar.jpg");
    expect(buildConvertOutputName("app-icon.png", "ico")).toBe("app-icon.ico");
    expect(buildConvertOutputName("bitmap.jpg", "bmp")).toBe("bitmap.bmp");
  });
});
