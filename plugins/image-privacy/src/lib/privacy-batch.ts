import type { MetadataReport } from "./metadata";

const MAX_FILE_BYTES = 100 * 1024 * 1024; // 100MB (matches image-optimize)

export const SUPPORTED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type QueueStatus = "reading" | "ready" | "cleaning" | "done" | "error";

export type CleanResult = { bytes: Uint8Array; url: string; size: number };

export type QueueItem = {
  id: string;
  file: File;
  sourceUrl: string;
  report: MetadataReport | null;
  status: QueueStatus;
  clean: CleanResult | null;
  error: string | null;
};

export type BatchSummary = {
  readyCount: number;
  doneCount: number;
  errorCount: number;
  gpsCount: number;
};

const SUPPORTED_EXTENSION_PATTERN = /\.(jpe?g|png|webp)$/i;

export function validateFile(file: File): string | null {
  const hasSupportedType = SUPPORTED_MIME_TYPES.includes(
    file.type as (typeof SUPPORTED_MIME_TYPES)[number],
  );
  const hasSupportedExtension = SUPPORTED_EXTENSION_PATTERN.test(file.name);
  if (!hasSupportedType && !hasSupportedExtension) {
    return "仅支持 JPEG、PNG、WebP";
  }
  if (file.size > MAX_FILE_BYTES) {
    return "文件超过 100MB 上限";
  }
  return null;
}

export function buildOutputName(name: string): string {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return `${name}-clean`;
  return `${name.slice(0, dot)}-clean${name.slice(dot)}`;
}

export function buildSummary(items: QueueItem[]): BatchSummary {
  let readyCount = 0;
  let doneCount = 0;
  let errorCount = 0;
  let gpsCount = 0;
  for (const item of items) {
    if (item.status === "ready") readyCount += 1;
    if (item.status === "done") doneCount += 1;
    if (item.status === "error") errorCount += 1;
    if (item.report?.hasGps) gpsCount += 1;
  }
  return { readyCount, doneCount, errorCount, gpsCount };
}
