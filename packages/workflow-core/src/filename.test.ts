import { describe, expect, it } from "vitest";
import { baseName, withExtension } from "./filename";

describe("filename", () => {
  it.each([
    ["a.jpg", "a"],
    ["a.b.png", "a.b"],
    ["noext", "noext"],
    [".hidden", ".hidden"],
  ])("baseName(%s)", (name, base) => {
    expect(baseName(name)).toBe(base);
  });

  it("swaps the extension", () => {
    expect(withExtension("photo.HEIC.jpeg", "webp")).toBe("photo.HEIC.webp");
  });
});
