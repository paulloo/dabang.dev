import { setLocale } from "@repo/i18n";
import { beforeEach, describe, expect, it } from "vitest";
import {
  buildOutputName,
  buildSummary,
  formatBytes,
  uniqueName,
  validateFile,
  type QueueItem,
} from "./image-batch";

function fakeFile(name: string, type: string, size: number): File {
  return new File([new Uint8Array(size)], name, { type });
}

describe("validateFile", () => {
  beforeEach(() => setLocale("en"));

  it("accepts a supported JPEG", () => {
    expect(validateFile(fakeFile("a.jpg", "image/jpeg", 1024))).toBeNull();
  });

  it("rejects an unsupported type and extension", () => {
    expect(validateFile(fakeFile("a.txt", "text/plain", 1024))).toBe(
      "Unsupported format",
    );
  });

  it("rejects a file over 100 MB", () => {
    expect(
      validateFile(fakeFile("a.png", "image/png", 100 * 1024 * 1024 + 1)),
    ).toBe("Over 100 MB");
  });

  it("reports the reason in Chinese when the locale is zh", () => {
    setLocale("zh");
    expect(validateFile(fakeFile("a.txt", "text/plain", 1024))).toBe(
      "格式不支持",
    );
  });
});

describe("buildOutputName", () => {
  it("appends the target width and forces a .webp extension", () => {
    expect(buildOutputName("product photo.jpg", 1200)).toBe(
      "product-photo-1200w.webp",
    );
  });

  it("falls back to a default base name for fully-stripped input", () => {
    expect(buildOutputName("!!!.png", 800)).toBe("dabang-image-800w.webp");
  });
});

describe("uniqueName", () => {
  it("returns the name unchanged when not already used", () => {
    expect(uniqueName("a.webp", new Set())).toBe("a.webp");
  });

  it("appends a counter suffix on collision", () => {
    expect(uniqueName("a.webp", new Set(["a.webp"]))).toBe("a-2.webp");
    expect(uniqueName("a.webp", new Set(["a.webp", "a-2.webp"]))).toBe(
      "a-3.webp",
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

describe("buildSummary", () => {
  it("aggregates done/error counts and byte savings", () => {
    const items: QueueItem[] = [
      {
        id: "1",
        file: fakeFile("a.jpg", "image/jpeg", 1000),
        sourceUrl: "blob:a",
        sourceDimensions: null,
        status: "done",
        result: {
          url: "blob:a-out",
          bytes: new Uint8Array(500),
          size: 500,
          filename: "a-1200w.webp",
          dimensions: { width: 100, height: 50 },
          durationMs: 12,
        },
        error: null,
      },
      {
        id: "2",
        file: fakeFile("b.jpg", "image/jpeg", 1000),
        sourceUrl: "blob:b",
        sourceDimensions: null,
        status: "error",
        result: null,
        error: "boom",
      },
    ];
    const summary = buildSummary(items);
    expect(summary.doneCount).toBe(1);
    expect(summary.errorCount).toBe(1);
    expect(summary.totalBefore).toBe(1000);
    expect(summary.totalAfter).toBe(500);
    expect(summary.savings).toBe(50);
  });
});
