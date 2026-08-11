// Framework-free queue types shared by the image plugins. No DOM or codec
// imports, so everything consuming them stays trivially unit-testable.

/**
 * The status vocabulary most image plugins need. Plugins with extra phases
 * (image-privacy reads metadata before it can act) pass their own union as
 * `TStatus` instead of widening this one.
 */
export type QueueStatus = "pending" | "processing" | "done" | "error";

/**
 * One row of an image batch.
 *
 * `TResult` is whatever the plugin produces — the queue never inspects it.
 * `TStatus` is the plugin's phase vocabulary. Extra per-plugin fields go on via
 * an intersection rather than more generics:
 *
 *     type PrivacyItem = QueueItem<CleanResult, PrivacyStatus> & {
 *       report: MetadataReport | null;
 *     };
 */
export type QueueItem<
  TResult,
  TStatus extends string = QueueStatus,
> = {
  id: string;
  file: File;
  /** Object URL for the untouched input. Owned by the queue, revoked on removal. */
  sourceUrl: string;
  status: TStatus;
  result: TResult | null;
  error: string | null;
};

/** Pixel dimensions of a decoded image. */
export type ImageDimensions = {
  width: number;
  height: number;
};

/**
 * The size-comparison core every image plugin displays. Domain-specific counters
 * (image-privacy's `gpsCount`) stay in the plugin — they are three lines each and
 * do not belong in a shared package.
 */
export type BatchSummary = {
  /** Anything neither done nor errored — still queued or mid-flight. */
  pendingCount: number;
  doneCount: number;
  errorCount: number;
  totalBefore: number;
  totalAfter: number;
  /** Percent saved, or null when nothing has completed yet. */
  savings: number | null;
};

/** What a completed item must expose for `buildSummary` to weigh it. */
export type SizedResult = {
  size: number;
};
