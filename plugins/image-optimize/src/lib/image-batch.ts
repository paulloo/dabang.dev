const MAX_FILE_BYTES = 100 * 1024 * 1024;

export type ImageDetails = {
  width: number;
  height: number;
};

export type ProcessedResult = {
  url: string;
  bytes: Uint8Array;
  size: number;
  filename: string;
  dimensions: ImageDetails;
  durationMs: number;
};

export type QueueStatus = "pending" | "processing" | "done" | "error";

export type QueueItem = {
  id: string;
  file: File;
  sourceUrl: string;
  sourceDimensions: ImageDetails | null;
  status: QueueStatus;
  result: ProcessedResult | null;
  error: string | null;
};

export type BatchSummary = {
  doneCount: number;
  errorCount: number;
  totalBefore: number;
  totalAfter: number;
  savings: number | null;
};

const SUPPORTED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/bmp",
  "image/webp",
  "image/gif",
  "image/tiff",
  "image/x-icon",
  "image/vnd.microsoft.icon",
];

const SUPPORTED_EXTENSION_PATTERN = /\.(jpe?g|png|bmp|webp|gif|tiff?|ico)$/i;

export function validateFile(file: File): string | null {
  const hasSupportedType = SUPPORTED_MIME_TYPES.includes(file.type);
  const hasSupportedExtension = SUPPORTED_EXTENSION_PATTERN.test(file.name);
  if (!hasSupportedType && !hasSupportedExtension) {
    return "格式不支持";
  }
  if (file.size > MAX_FILE_BYTES) {
    return "超过 100 MB";
  }
  return null;
}

export function buildOutputName(filename: string, width: number): string {
  const base = filename
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-zA-Z0-9一-鿿_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${base || "dabang-image"}-${width}w.webp`;
}

export function uniqueName(name: string, used: Set<string>): string {
  if (!used.has(name)) return name;
  const dot = name.lastIndexOf(".");
  const base = dot === -1 ? name : name.slice(0, dot);
  const ext = dot === -1 ? "" : name.slice(dot);
  let counter = 2;
  let candidate = `${base}-${counter}${ext}`;
  while (used.has(candidate)) {
    counter += 1;
    candidate = `${base}-${counter}${ext}`;
  }
  return candidate;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function buildSummary(items: QueueItem[]): BatchSummary {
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
  const savings =
    totalBefore > 0 ? (1 - totalAfter / totalBefore) * 100 : null;
  return { doneCount, errorCount, totalBefore, totalAfter, savings };
}
