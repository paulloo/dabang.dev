import type { BatchSummary, QueueItem } from "./types";

export function buildSummary(items: readonly QueueItem[]): BatchSummary {
  let doneCount = 0;
  let errorCount = 0;
  let totalBefore = 0;
  let totalAfter = 0;
  for (const item of items) {
    if (item.status === "error") errorCount += 1;
    if (item.status === "done" && item.result) {
      doneCount += 1;
      totalBefore += item.file.size;
      totalAfter += item.result.size;
    }
  }
  const savings = totalBefore > 0 ? (1 - totalAfter / totalBefore) * 100 : null;
  return { doneCount, errorCount, totalBefore, totalAfter, savings };
}
