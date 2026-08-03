const MAX_FILE_BYTES = 100 * 1024 * 1024;
export const SUPPORTED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export type QueueStatus = "ready" | "processing" | "done" | "error";
export type QueueItem = {
  id: string;
  file: File;
  sourceUrl: string;
  status: QueueStatus;
  result: { url: string; size: number; bytes: Uint8Array; name: string } | null;
  error: string | null;
};

export function validateFile(file: File): string | null {
  const typeOk = SUPPORTED_MIME_TYPES.includes(
    file.type as (typeof SUPPORTED_MIME_TYPES)[number],
  );
  const extensionOk = /\.(jpe?g|png|webp)$/i.test(file.name);
  if (!typeOk && !extensionOk) return "仅支持 JPEG、PNG、WebP";
  return file.size > MAX_FILE_BYTES ? "文件超过 100MB 上限" : null;
}

export function buildOutputName(name: string, ext: "png" | "jpg"): string {
  const base = name.replace(/\.[^.]+$/, "");
  return `${base}-无背景.${ext}`;
}

export function buildSummary(items: QueueItem[]) {
  return {
    readyCount: items.filter(({ status }) => status === "ready").length,
    doneCount: items.filter(({ status }) => status === "done").length,
    errorCount: items.filter(({ status }) => status === "error").length,
  };
}
