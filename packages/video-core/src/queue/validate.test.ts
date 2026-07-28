import { describe, expect, it } from "vitest";
import { validateFile } from "./validate";

function fakeFile(name: string, type: string, size: number): File {
  return new File([new Uint8Array(size)], name, { type });
}

describe("validateFile", () => {
  it("accepts a supported MP4 by mime type", () => {
    expect(validateFile(fakeFile("a.mp4", "video/mp4", 1024))).toBeNull();
  });

  it("accepts a supported file by extension when the mime is empty", () => {
    expect(validateFile(fakeFile("a.mkv", "", 1024))).toBeNull();
  });

  it("rejects an unsupported type and extension", () => {
    expect(validateFile(fakeFile("a.txt", "text/plain", 1024))).toBe(
      "格式不支持",
    );
  });

  it("rejects a file over 2 GB", () => {
    expect(
      validateFile(fakeFile("a.mp4", "video/mp4", 2 * 1024 * 1024 * 1024 + 1)),
    ).toBe("超过 2 GB");
  });
});
