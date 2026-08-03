import { describe, expect, it } from "vitest";
import {
  buildOutputName,
  buildSummary,
  validateFile,
  type QueueItem,
} from "./batch";

function file(name: string, type: string, size = 1): File {
  const value = new File([new Uint8Array(1)], name, { type });
  Object.defineProperty(value, "size", { value: size });
  return value;
}

describe("background remover batch", () => {
  it("accepts supported formats and rejects invalid or oversized files", () => {
    for (const [name, type] of [
      ["a.jpg", "image/jpeg"],
      ["a.png", "image/png"],
      ["a.webp", "image/webp"],
    ])
      expect(validateFile(file(name, type))).toBeNull();
    expect(validateFile(file("a.gif", "image/gif"))).toBe(
      "仅支持 JPEG、PNG、WebP",
    );
    expect(validateFile(file("a.jpg", "image/jpeg", 101 * 1024 * 1024))).toBe(
      "文件超过 100MB 上限",
    );
  });
  it("builds output names and summaries", () => {
    expect(buildOutputName("a.jpg", "png")).toBe("a-无背景.png");
    const items = [
      { status: "ready" },
      { status: "done" },
      { status: "error" },
    ] as QueueItem[];
    expect(buildSummary(items)).toEqual({
      readyCount: 1,
      doneCount: 1,
      errorCount: 1,
    });
  });
});
