import { setLocale } from "@repo/i18n";
import { beforeEach, describe, expect, it } from "vitest";
import { validateFile } from "./validate";

function fakeFile(name: string, type: string, size: number): File {
  return new File([new Uint8Array(size)], name, { type });
}

describe("validateFile", () => {
  beforeEach(() => setLocale("en"));

  it("accepts a supported MP4 by mime type", () => {
    expect(validateFile(fakeFile("a.mp4", "video/mp4", 1024))).toBeNull();
  });

  it("accepts a supported file by extension when the mime is empty", () => {
    expect(validateFile(fakeFile("a.mkv", "", 1024))).toBeNull();
  });

  it("rejects an unsupported type and extension", () => {
    expect(validateFile(fakeFile("a.txt", "text/plain", 1024))).toBe(
      "unsupported format",
    );
  });

  it("returns the Chinese reason when the locale is zh", () => {
    setLocale("zh");
    expect(validateFile(fakeFile("a.txt", "text/plain", 1024))).toBe(
      "格式不支持",
    );
  });

  it("rejects a file over 2 GB", () => {
    // Fake the size rather than allocating a real 2 GB buffer, which times out.
    const file = fakeFile("a.mp4", "video/mp4", 1);
    Object.defineProperty(file, "size", { value: 2 * 1024 * 1024 * 1024 + 1 });
    expect(validateFile(file)).toBe("over 2 GB");
  });
});
