import { beforeEach, describe, expect, it } from "vitest";
import { setLocale } from "@repo/i18n";
import { imageCoreMessages } from "@repo/image-core";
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

beforeEach(() => {
  setLocale("en");
});

describe("background remover batch", () => {
  it("accepts supported formats and rejects invalid or oversized files", () => {
    for (const [name, type] of [
      ["a.jpg", "image/jpeg"],
      ["a.png", "image/png"],
      ["a.webp", "image/webp"],
    ])
      expect(validateFile(file(name, type))).toBeNull();
    expect(validateFile(file("a.gif", "image/gif"))).toBe(
      imageCoreMessages.en.validation.webType,
    );
    expect(validateFile(file("a.jpg", "image/jpeg", 101 * 1024 * 1024))).toBe(
      imageCoreMessages.en.validation.webSize,
    );
  });
  it("builds output names", () => {
    expect(buildOutputName("a.jpg", "png", "-no-bg")).toBe("a-no-bg.png");
    expect(buildOutputName("a.png", "jpg", "-无背景")).toBe("a-无背景.jpg");
  });

  it("summarises the queue", () => {
    const items = [
      {
        status: "ready",
        file: file("a.jpg", "image/jpeg", 1000),
        result: null,
      },
      {
        status: "done",
        file: file("b.jpg", "image/jpeg", 1000),
        result: { size: 400 },
      },
      {
        status: "error",
        file: file("c.jpg", "image/jpeg", 1000),
        result: null,
      },
    ] as QueueItem[];

    const summary = buildSummary(items);
    expect(summary.pendingCount).toBe(1);
    expect(summary.doneCount).toBe(1);
    expect(summary.errorCount).toBe(1);
    expect(summary.savings).toBe(60);
  });
});
