import { describe, expect, it } from "vitest";
import {
  buildOutputName,
  formatBytes,
  splitExtension,
  uniqueName,
} from "./format";

describe("splitExtension", () => {
  it("splits on the last dot", () => {
    expect(splitExtension("a.b.png")).toEqual({ base: "a.b", ext: "png" });
  });

  it("treats a name without a dot as extensionless", () => {
    expect(splitExtension("photo")).toEqual({ base: "photo", ext: "" });
  });

  it("keeps a leading dot as part of the name, not as an extension", () => {
    expect(splitExtension(".gitignore")).toEqual({
      base: ".gitignore",
      ext: "",
    });
  });
});

describe("buildOutputName", () => {
  it("keeps the original extension when none is given", () => {
    expect(buildOutputName("photo.jpg", { suffix: "-clean" })).toBe(
      "photo-clean.jpg",
    );
  });

  it("replaces the extension when one is given", () => {
    expect(
      buildOutputName("photo.jpg", { suffix: "-800w", extension: "webp" }),
    ).toBe("photo-800w.webp");
  });

  it("omits the dot entirely for extensionless input", () => {
    expect(buildOutputName("photo", { suffix: "-clean" })).toBe("photo-clean");
  });

  it("collapses unsafe characters only when asked to sanitize", () => {
    const messy = "my photo (final)!.jpg";
    expect(buildOutputName(messy, { extension: "webp" })).toBe(
      "my photo (final)!.webp",
    );
    expect(buildOutputName(messy, { extension: "webp", sanitize: true })).toBe(
      "my-photo-final.webp",
    );
  });

  it("preserves CJK characters while sanitizing", () => {
    expect(
      buildOutputName("照片 001.png", { extension: "webp", sanitize: true }),
    ).toBe("照片-001.webp");
  });

  it("falls back when sanitizing removes everything", () => {
    expect(buildOutputName("!!!.png", { extension: "webp", sanitize: true })).toBe(
      "dabang-image.webp",
    );
    expect(
      buildOutputName("!!!.png", {
        extension: "webp",
        sanitize: true,
        fallback: "custom",
      }),
    ).toBe("custom.webp");
  });

  it("is a pure rename with no options", () => {
    expect(buildOutputName("photo.jpg")).toBe("photo.jpg");
  });
});

describe("uniqueName", () => {
  it("returns the name untouched when it is free", () => {
    expect(uniqueName("a.png", new Set())).toBe("a.png");
  });

  it("suffixes a counter before the extension on collision", () => {
    expect(uniqueName("a.png", new Set(["a.png"]))).toBe("a-2.png");
  });

  it("keeps counting past consecutive collisions", () => {
    expect(uniqueName("a.png", new Set(["a.png", "a-2.png", "a-3.png"]))).toBe(
      "a-4.png",
    );
  });

  it("appends the counter at the end for extensionless names", () => {
    expect(uniqueName("a", new Set(["a"]))).toBe("a-2");
  });

  it("keeps a dotfile's name intact", () => {
    expect(uniqueName(".gitignore", new Set([".gitignore"]))).toBe(
      ".gitignore-2",
    );
  });
});

describe("formatBytes", () => {
  it("uses bytes below 1 KiB", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1023)).toBe("1023 B");
  });

  it("uses KB below 1 MiB", () => {
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(1536)).toBe("1.5 KB");
  });

  it("uses MB at and above 1 MiB", () => {
    expect(formatBytes(1024 * 1024)).toBe("1.00 MB");
  });
});
