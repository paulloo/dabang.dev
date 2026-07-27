import { describe, expect, it } from "vitest";
import { buildSummary } from "./summary";
import type { QueueItem } from "./types";

function fakeFile(name: string, type: string, size: number): File {
  return new File([new Uint8Array(size)], name, { type });
}

describe("buildSummary", () => {
  it("aggregates done/error counts and byte savings", () => {
    const items: QueueItem[] = [
      {
        id: "1",
        file: fakeFile("a.mp4", "video/mp4", 1000),
        status: "done",
        progress: 1,
        source: null,
        result: {
          url: "blob:a-out",
          bytes: new Uint8Array(400),
          size: 400,
          filename: "a.webm",
          mimeType: "video/webm",
          durationMs: 1200,
        },
        error: null,
      },
      {
        id: "2",
        file: fakeFile("b.mp4", "video/mp4", 1000),
        status: "error",
        progress: 0,
        source: null,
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

  it("reports null savings when nothing has completed", () => {
    expect(buildSummary([]).savings).toBeNull();
  });
});
