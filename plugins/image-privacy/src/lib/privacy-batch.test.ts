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
  it("counts statuses and gps hits", () => {
    const items = [
      { status: "done", report: { hasGps: true } },
      { status: "done", report: { hasGps: false } },
      { status: "error", report: null },
      { status: "ready", report: { hasGps: true } },
    ] as unknown as QueueItem[];
    const s = buildSummary(items);
    expect(s.doneCount).toBe(2);
    expect(s.errorCount).toBe(1);
    expect(s.readyCount).toBe(1);
    expect(s.gpsCount).toBe(2);
  });
});
