import {
  WEB_RASTER,
  buildOutputName as buildName,
  buildSummary as summarise,
  createFileValidator,
  type BatchSummary,
  type QueueItem as CoreQueueItem,
} from "@repo/image-core";

/**
 * Plugin-local policy over the shared queue primitives in @repo/image-core.
 * Only the parts that differ per plugin live here: the output-name suffix and
 * the extra `processing` phase this tool needs.
 */

export const SUPPORTED_MIME_TYPES = WEB_RASTER.mimeTypes;

export type QueueStatus = "ready" | "processing" | "done" | "error";

export type RemoveResult = {
  url: string;
  size: number;
  bytes: Uint8Array;
  name: string;
};

export type QueueItem = CoreQueueItem<RemoveResult, QueueStatus>;

export const validateFile = createFileValidator(WEB_RASTER);

/** `suffix` comes from the message catalog so the filename follows the UI locale. */
export function buildOutputName(
  name: string,
  ext: "png" | "jpg",
  suffix: string,
): string {
  return buildName(name, { suffix, extension: ext });
}

export function buildSummary(items: readonly QueueItem[]): BatchSummary {
  return summarise(items);
}
