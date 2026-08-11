import { describe, expect, it } from "vitest";
import {
  buildOutputName,
  buildSummary,
  validateFile,
  type QueueItem,
} from "./privacy-batch";

function file(name: string, type: string, size: number): File {
  const blob = new Blob([new Uint8Array(Math.min(size, 8))], { type });
  const f = new File([blob], name, { type });
  Object.defineProperty(f, "size", { value: size });
  return f;
}

describe("validateFile", () => {
  it("accepts supported image types", () => {
    expect(validateFile(file("a.jpg", "image/jpeg", 1000))).toBeNull();
    expect(validateFile(file("a.png", "image/png", 1000))).toBeNull();
    expect(validateFile(file("a.webp", "image/webp", 1000))).toBeNull();
  });

  it("rejects unsupported types", () => {
    expect(validateFile(file("a.gif", "image/gif", 1000))).not.toBeNull();
  });

  it("rejects files over 100MB", () => {
    expect(validateFile(file("a.jpg", "image/jpeg", 101 * 1024 * 1024))).not.toBeNull();
  });

  it("accepts a supported extension even when MIME type is empty", () => {
    expect(validateFile(file("a.jpg", "", 1000))).toBeNull();
    expect(validateFile(file("a.PNG", "", 1000))).toBeNull();
  });

  it("rejects files with unsupported type AND unsupported extension", () => {
    expect(validateFile(file("a.gif", "image/gif", 1000))).not.toBeNull();
    expect(validateFile(file("a.txt", "", 1000))).not.toBeNull();
  });
});

describe("buildOutputName", () => {
  it("inserts -clean before the extension", () => {
    expect(buildOutputName("photo.jpg")).toBe("photo-clean.jpg");
    expect(buildOutputName("no-ext")).toBe("no-ext-clean");
  });
});

describe("buildSummary", () => {
  function item(
    status: string,
    hasGps: boolean | null,
    size: number | null,
  ): QueueItem {
    return {
      status,
      report: hasGps === null ? null : { hasGps },
      file: file("a.jpg", "image/jpeg", 1000),
      result: size === null ? null : { size },
    } as unknown as QueueItem;
  }

  it("counts statuses and gps hits", () => {
    const s = buildSummary([
      item("done", true, 400),
      item("done", false, 600),
      item("error", null, null),
      item("ready", true, null),
    ]);

    expect(s.doneCount).toBe(2);
    expect(s.errorCount).toBe(1);
    expect(s.readyCount).toBe(1);
    expect(s.gpsCount).toBe(2);
  });

  it("counts only 'ready' as ready, not every unfinished phase", () => {
    // The clean-all button keys off readyCount; counting files still being read
    // would offer to strip data that has not been parsed yet.
    const s = buildSummary([
      item("reading", null, null),
      item("cleaning", null, null),
      item("ready", null, null),
    ]);

    expect(s.readyCount).toBe(1);
    expect(s.pendingCount).toBe(3);
  });

  it("carries the shared size figures through", () => {
    const s = buildSummary([item("done", false, 400)]);
    expect(s.totalBefore).toBe(1000);
    expect(s.totalAfter).toBe(400);
    expect(s.savings).toBe(60);
  });
});
