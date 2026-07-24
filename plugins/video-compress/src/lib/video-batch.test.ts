import { describe, expect, it } from "vitest";
import {
  buildOutputName,
  buildSummary,
  fitWithin,
  formatBytes,
  settingsError,
  uniqueName,
  validateFile,
  type CompressSettings,
  type QueueItem,
} from "./video-batch";

function fakeFile(name: string, type: string, size: number): File {
  return new File([new Uint8Array(size)], name, { type });
}

const settings: CompressSettings = { quality: "medium", maxWidth: 1280 };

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

describe("buildOutputName", () => {
  it("swaps the extension for .webm and sanitizes the base", () => {
    expect(buildOutputName("My Clip.mov")).toBe("My-Clip.webm");
  });

  it("falls back to a default base name for fully-stripped input", () => {
    expect(buildOutputName("!!!.mp4")).toBe("dabang-video.webm");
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

describe("settingsError", () => {
  it("accepts a valid resolution cap", () => {
    expect(settingsError(settings)).toBeNull();
  });

  it("rejects a negative maxWidth", () => {
    expect(settingsError({ ...settings, maxWidth: -1 })).toBe(
      "分辨率设置无效。",
    );
  });
});

describe("fitWithin", () => {
  it("returns null when the source already fits (never upscales)", () => {
    expect(fitWithin(852, 480, 1280)).toBeNull();
    expect(fitWithin(1280, 720, 1280)).toBeNull();
  });

  it("returns null when no cap is set", () => {
    expect(fitWithin(3840, 2160, 0)).toBeNull();
  });

  it("bounds the LONGEST side for landscape sources", () => {
    expect(fitWithin(3840, 2160, 1280)).toEqual({ width: 1280, height: 720 });
  });

  it("bounds the LONGEST side for portrait sources", () => {
    // The old width-only cap left 4K portrait at 1280x2276; the longest side
    // must be the one that gets clamped.
    expect(fitWithin(2160, 3840, 1280)).toEqual({ width: 720, height: 1280 });
  });

  it("always produces even dimensions", () => {
    const fitted = fitWithin(1001, 1999, 500);
    expect(fitted).not.toBeNull();
    expect(fitted!.width % 2).toBe(0);
    expect(fitted!.height % 2).toBe(0);
  });
});

describe("buildSummary", () => {
  it("aggregates done/error counts and byte savings", () => {
    const items: QueueItem[] = [
      {
        id: "1",
        file: fakeFile("a.mp4", "video/mp4", 1000),
        status: "done",
        progress: 1,
        result: {
          url: "blob:a-out",
          bytes: new Uint8Array(400),
          size: 400,
          filename: "a.webm",
          durationMs: 1200,
        },
        error: null,
      },
      {
        id: "2",
        file: fakeFile("b.mp4", "video/mp4", 1000),
        status: "error",
        progress: 0,
        result: null,
        error: "boom",
      },
    ];
    const summary = buildSummary(items);
    expect(summary.doneCount).toBe(1);
    expect(summary.errorCount).toBe(1);
    expect(summary.totalBefore).toBe(1000);
    expect(summary.totalAfter).toBe(400);
    expect(summary.savings).toBe(60);
  });
});
