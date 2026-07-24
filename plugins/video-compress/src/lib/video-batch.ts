// Pure, framework-free helpers for the video-compress queue. Kept free of any
// codec / DOM imports so they are trivially unit-testable.

// Mediabunny reads the input lazily from the Blob and streams frames through the
// hardware codecs, so we are not bound by a wasm heap the way the old
// ffmpeg.wasm pipeline was. This cap is just a sanity guard.
const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;

export type QualityLevel = "low" | "medium" | "high";

export type CompressSettings = {
  // Subjective target quality, mapped to mediabunny's QUALITY_* constants.
  quality: QualityLevel;
  // Downscale so the LONGEST side is at most this many px. 0 = keep source size.
  maxWidth: number;
};

export type CompressedResult = {
  url: string;
  bytes: Uint8Array;
  size: number;
  filename: string;
  durationMs: number;
};

export type QueueStatus = "pending" | "processing" | "done" | "error";

export type QueueItem = {
  id: string;
  file: File;
  status: QueueStatus;
  progress: number; // 0–1, only meaningful while `processing`
  result: CompressedResult | null;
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
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-msvideo",
  "video/x-matroska",
  "video/mpeg",
  "video/ogg",
  "video/3gpp",
  "video/x-flv",
];

const SUPPORTED_EXTENSION_PATTERN =
  /\.(mp4|m4v|mov|webm|avi|mkv|mpe?g|ogv|3gp|flv|wmv)$/i;

export function validateFile(file: File): string | null {
  const hasSupportedType = SUPPORTED_MIME_TYPES.includes(file.type);
  const hasSupportedExtension = SUPPORTED_EXTENSION_PATTERN.test(file.name);
  if (!hasSupportedType && !hasSupportedExtension) {
    return "格式不支持";
  }
  if (file.size > MAX_FILE_BYTES) {
    return "超过 2 GB";
  }
  return null;
}

export function buildOutputName(filename: string): string {
  const base = filename
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-zA-Z0-9一-鿿_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${base || "dabang-video"}.webm`;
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

export function settingsError(settings: CompressSettings): string | null {
  if (!Number.isInteger(settings.maxWidth) || settings.maxWidth < 0) {
    return "分辨率设置无效。";
  }
  return null;
}

// Video encoders want even dimensions; never go below 2px.
function toEven(value: number): number {
  return Math.max(2, value - (value % 2));
}

// Fit the source inside a `cap × cap` box, preserving aspect ratio and NEVER
// upscaling. Returns null when no resize is needed, so the caller can omit the
// resize options entirely and let mediabunny copy/encode at native size.
export function fitWithin(
  width: number,
  height: number,
  cap: number,
): { width: number; height: number } | null {
  if (cap <= 0 || width <= 0 || height <= 0) return null;
  const longest = Math.max(width, height);
  if (longest <= cap) return null;
  const scale = cap / longest;
  return {
    width: toEven(Math.round(width * scale)),
    height: toEven(Math.round(height * scale)),
  };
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
  const savings = totalBefore > 0 ? (1 - totalAfter / totalBefore) * 100 : null;
  return { doneCount, errorCount, totalBefore, totalAfter, savings };
}
