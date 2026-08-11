import {
  WIDE_RASTER,
  buildOutputName as buildName,
  buildSummary as summarise,
  createFileValidator,
  formatBytes as sharedFormatBytes,
  uniqueName as sharedUniqueName,
  type BatchSummary,
  type ImageDimensions,
  type QueueItem as CoreQueueItem,
} from "@repo/image-core";

/**
 * Plugin-local policy over the shared queue primitives in @repo/image-core.
 * This tool accepts a wider set of inputs than it emits, because the Rust
 * decoder handles more formats than the WebP encoder produces.
 */

export type ImageDetails = ImageDimensions;

export type ProcessedResult = {
  url: string;
  bytes: Uint8Array;
  size: number;
  filename: string;
  dimensions: ImageDetails;
  durationMs: number;
};

export type QueueStatus = "pending" | "processing" | "done" | "error";

export type QueueItem = CoreQueueItem<ProcessedResult, QueueStatus> & {
  sourceDimensions: ImageDetails | null;
};

export type { BatchSummary };

export const validateFile = createFileValidator(WIDE_RASTER);

export function buildOutputName(filename: string, width: number): string {
  return buildName(filename, {
    suffix: `-${width}w`,
    extension: "webp",
    sanitize: true,
  });
}

export const uniqueName = sharedUniqueName;
export const formatBytes = sharedFormatBytes;

export function buildSummary(items: readonly QueueItem[]): BatchSummary {
  return summarise(items);
}
