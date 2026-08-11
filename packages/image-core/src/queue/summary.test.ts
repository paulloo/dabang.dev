import { describe, expect, it } from "vitest";
import { buildSummary } from "./summary";
import type { QueueItem } from "./types";

type Result = { size: number };
type Item = QueueItem<Result, "pending" | "processing" | "done" | "error">;

function item(partial: Partial<Item> & { status: Item["status"] }): Item {
  const { file: overrideFile, ...rest } = partial;
  const file = new File([new Uint8Array(1)], "a.png", { type: "image/png" });
  Object.defineProperty(file, "size", { value: overrideFile?.size ?? 1000 });
  return {
    id: "id",
    file,
    sourceUrl: "blob:src",
    result: null,
    error: null,
    ...rest,
  };
}

function sized(size: number): Result {
  return { size };
}

describe("buildSummary", () => {
  it("returns zeroed totals and null savings for an empty queue", () => {
    expect(buildSummary([])).toEqual({
      pendingCount: 0,
      doneCount: 0,
      errorCount: 0,
      totalBefore: 0,
      totalAfter: 0,
      savings: null,
    });
  });

  it("sums only completed items into the size totals", () => {
    const summary = buildSummary([
      item({ status: "done", result: sized(400) }),
      item({ status: "done", result: sized(600) }),
      item({ status: "pending" }),
      item({ status: "error", error: "boom" }),
    ]);

    expect(summary.doneCount).toBe(2);
    expect(summary.errorCount).toBe(1);
    expect(summary.totalBefore).toBe(2000);
    expect(summary.totalAfter).toBe(1000);
    expect(summary.savings).toBe(50);
  });

  it("counts every non-terminal status as pending, whatever it is called", () => {
    type WideStatus = "reading" | "ready" | "cleaning" | "done" | "error";
    const items = [
      { status: "reading" },
      { status: "ready" },
      { status: "cleaning" },
      { status: "done", result: sized(1) },
      { status: "error" },
    ].map((partial) =>
      item(partial as Partial<Item> & { status: Item["status"] }),
    ) as unknown as QueueItem<Result, WideStatus>[];

    const summary = buildSummary(items);
    expect(summary.pendingCount).toBe(3);
    expect(summary.doneCount).toBe(1);
    expect(summary.errorCount).toBe(1);
  });

  it("ignores a done item with no result rather than skewing the ratio", () => {
    const summary = buildSummary([
      item({ status: "done", result: null }),
      item({ status: "done", result: sized(500) }),
    ]);

    expect(summary.doneCount).toBe(1);
    expect(summary.totalBefore).toBe(1000);
    expect(summary.totalAfter).toBe(500);
    // The resultless row is neither done nor errored, so it lands in pending.
    expect(summary.pendingCount).toBe(1);
  });

  it("reports negative savings when output grew", () => {
    const summary = buildSummary([item({ status: "done", result: sized(2000) })]);
    expect(summary.savings).toBe(-100);
  });
});
