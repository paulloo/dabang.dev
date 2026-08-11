import { zipSync } from "fflate";
import { uniqueName } from "../queue/format";

/**
 * Hands a blob to the browser's downloader.
 *
 * Two details that are easy to get wrong and only fail on large files:
 * the anchor must be in the document for the click to reliably start a download,
 * and the object URL must outlive the click — revoking synchronously races the
 * download in Firefox and Safari, so it happens on the next tick.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    try {
      anchor.click();
    } finally {
      document.body.removeChild(anchor);
    }
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

export type ZipEntry = {
  filename: string;
  bytes: Uint8Array;
};

/**
 * Packs entries into a ZIP, de-duplicating names as it goes — inputs from
 * different folders routinely collide once flattened.
 *
 * Defaults to store-only (level 0): image and video payloads are already
 * compressed, so deflating them burns CPU for no size win.
 */
export function buildZip(
  entries: readonly ZipEntry[],
  level: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 = 0,
): Blob {
  const used = new Set<string>();
  const files: Record<string, Uint8Array> = {};

  for (const entry of entries) {
    const name = uniqueName(entry.filename, used);
    used.add(name);
    files[name] = entry.bytes;
  }

  const zipped = zipSync(files, { level });
  return new Blob([zipped as BlobPart], { type: "application/zip" });
}

/** Packs entries into a ZIP and downloads it in one step. */
export function downloadZip(
  entries: readonly ZipEntry[],
  filename: string,
  level: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 = 0,
): void {
  if (entries.length === 0) return;
  downloadBlob(buildZip(entries, level), filename);
}
