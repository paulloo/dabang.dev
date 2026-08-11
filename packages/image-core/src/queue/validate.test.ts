import { describe, expect, it } from "vitest";
import {
  MAX_IMAGE_BYTES,
  WEB_RASTER,
  WIDE_RASTER,
  createFileValidator,
} from "./validate";

function fakeFile(name: string, type: string, size = 1024): File {
  const file = new File([new Uint8Array(1)], name, { type });
  // File.size is read-only, and allocating a 100MB buffer per case is wasteful.
  Object.defineProperty(file, "size", { value: size });
  return file;
}

describe("createFileValidator", () => {
  const validateWeb = createFileValidator(WEB_RASTER);
  const validateWide = createFileValidator(WIDE_RASTER);

  it("accepts a file whose MIME type is allowed", () => {
    expect(validateWeb(fakeFile("a.png", "image/png"))).toBeNull();
  });

  it("falls back to the extension when the OS gave no MIME type", () => {
    expect(validateWeb(fakeFile("a.jpeg", ""))).toBeNull();
    expect(validateWeb(fakeFile("a.JPG", ""))).toBeNull();
  });

  it("rejects an unsupported format with the configured message", () => {
    expect(validateWeb(fakeFile("a.gif", "image/gif"))).toBe(
      "仅支持 JPEG、PNG、WebP",
    );
    expect(validateWide(fakeFile("a.psd", "image/vnd.adobe.photoshop"))).toBe(
      "格式不支持",
    );
  });

  it("accepts in WIDE_RASTER the formats WEB_RASTER turns away", () => {
    for (const [name, type] of [
      ["a.gif", "image/gif"],
      ["a.bmp", "image/bmp"],
      ["a.tiff", "image/tiff"],
      ["a.ico", "image/x-icon"],
    ]) {
      expect(validateWide(fakeFile(name, type))).toBeNull();
    }
  });

  it("rejects oversize files only after the format passes", () => {
    expect(validateWeb(fakeFile("a.png", "image/png", MAX_IMAGE_BYTES + 1))).toBe(
      "文件超过 100MB 上限",
    );
    expect(validateWide(fakeFile("a.png", "image/png", MAX_IMAGE_BYTES + 1))).toBe(
      "超过 100 MB",
    );
    // A file that is both wrong-format and oversize reports the format first.
    expect(validateWeb(fakeFile("a.psd", "", MAX_IMAGE_BYTES + 1))).toBe(
      "仅支持 JPEG、PNG、WebP",
    );
  });

  it("accepts a file sitting exactly on the cap", () => {
    expect(validateWeb(fakeFile("a.png", "image/png", MAX_IMAGE_BYTES))).toBeNull();
  });
});
