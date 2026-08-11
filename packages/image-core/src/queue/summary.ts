import type { BatchSummary, QueueItem, SizedResult } from "./types";

/**
 * Rolls a queue into the size-comparison figures every image plugin shows.
 *
 * `pendingCount` is everything that is neither done nor errored, so plugins with
 * extra phases (`reading`, `cleaning`, …) get a correct count without this
 * package having to know their vocabulary.
 */
export function buildSummary<TResult extends SizedResult, TStatus extends string>(
  items: readonly QueueItem<TResult, TStatus>[],
): BatchSummary {
  let doneCount = 0;
  let errorCount = 0;
  let totalBefore = 0;
  let totalAfter = 0;

  for (const item of items) {
    if (item.status === "error") {
      errorCount += 1;
      continue;
    }
    // A "done" row without a result would silently skew the ratio, so both must
    // be present before the item counts toward the totals.
    if (item.status === "done" && item.result) {
      doneCount += 1;
      totalBefore += item.file.size;
      totalAfter += item.result.size;
    }
  }

  return {
    pendingCount: items.length - doneCount - errorCount,
    doneCount,
    errorCount,
    totalBefore,
    totalAfter,
    savings: totalBefore > 0 ? (1 - totalAfter / totalBefore) * 100 : null,
  };
}
