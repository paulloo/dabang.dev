import {
  WEB_RASTER,
  buildOutputName as buildName,
  buildSummary as summarise,
  createFileValidator,
  type BatchSummary,
  type QueueItem as CoreQueueItem,
} from "@repo/image-core";
import type { MetadataReport } from "./metadata";

/**
 * Plugin-local policy over the shared queue primitives in @repo/image-core.
 * This tool reads metadata before it can act, so it carries two extra phases and
 * a per-item report alongside the shared fields.
 */

export const SUPPORTED_MIME_TYPES = WEB_RASTER.mimeTypes;

export type QueueStatus = "reading" | "ready" | "cleaning" | "done" | "error";

export type CleanResult = { bytes: Uint8Array; url: string; size: number };

export type QueueItem = CoreQueueItem<CleanResult, QueueStatus> & {
  report: MetadataReport | null;
};

/**
 * The shared size/outcome figures plus the two this tool needs.
 *
 * `readyCount` is deliberately not the shared `pendingCount`: it must count only
 * files whose metadata has been read and are awaiting the strip, otherwise the
 * "clean all" button would light up while files are still being parsed.
 */
export type PrivacySummary = BatchSummary & {
  readyCount: number;
  gpsCount: number;
};

export const validateFile = createFileValidator(WEB_RASTER);

export function buildOutputName(name: string): string {
  return buildName(name, { suffix: "-clean" });
}

export function buildSummary(items: readonly QueueItem[]): PrivacySummary {
  let readyCount = 0;
  let gpsCount = 0;
  for (const item of items) {
    if (item.status === "ready") readyCount += 1;
    if (item.report?.hasGps) gpsCount += 1;
  }
  return { ...summarise(items), readyCount, gpsCount };
}
