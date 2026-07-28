import { describe, expect, it } from "vitest";
import { buildOutputName, formatBytes, uniqueName } from "./format";

describe("buildOutputName", () => {
  it("swaps the extension for the requested one and sanitizes the base", () => {
    expect(buildOutputName("My Clip.mov", "webm")).toBe("My-Clip.webm");
    expect(buildOutputName("My Clip.mov", "mp4")).toBe("My-Clip.mp4");
  });

  it("keeps CJK characters in the base name", () => {
    expect(buildOutputName("我的视频.mov", "mp4")).toBe("我的视频.mp4");
  });

  it("falls back to a default base name for fully-stripped input", () => {
    expect(buildOutputName("!!!.mp4", "webm")).toBe("dabang-video.webm");
  });
});

describe("uniqueName", () => {
  it("returns the name unchanged when not already used", () => {
    expect(uniqueName("a.webm", new Set())).toBe("a.webm");
  });

  it("appends a counter suffix on collision", () => {
    expect(uniqueName("a.webm", new Set(["a.webm"]))).toBe("a-2.webm");
    expect(uniqueName("a.webm", new Set(["a.webm", "a-2.webm"]))).toBe(
      "a-3.webm",
    );
  });
});

describe("formatBytes", () => {
  it("formats bytes, kilobytes, and megabytes", () => {
    expect(formatBytes(500)).toBe("500 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(3 * 1024 * 1024)).toBe("3.00 MB");
  });
});
