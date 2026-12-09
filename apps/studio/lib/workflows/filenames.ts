import { uniqueName, type ZipEntry } from "@repo/image-core";
import { FORMAT_INFO, baseName } from "@repo/workflow-core";

const MIME_TO_EXT: ReadonlyMap<string, string> = new Map(
  Object.values(FORMAT_INFO).map(({ mime, ext }) => [mime, ext]),
);

/** Returns the standard file extension for a supported output MIME type. */
export function extensionForMime(mime: string): string | null {
  const normalized = mime.toLowerCase().split(";")[0]?.trim() ?? "";
  return MIME_TO_EXT.get(normalized) ?? null;
}

/** Appends `-{slug}` before the existing extension of `resultName`. */
export function slugName(resultName: string, slug: string): string {
  const dot = resultName.lastIndexOf(".");
  const ext = dot > 0 ? resultName.slice(dot) : "";
  const stem = baseName(resultName);
  return slug ? `${stem}-${slug}${ext}` : resultName;
}

/**
 * Derives an output filename with `-{slug}` and an extension matching `outputMime`.
 * Falls back to the extension on `sourceName` when `outputMime` is omitted or unknown.
 */
export function outputFilename(
  sourceName: string,
  slug: string,
  outputMime?: string,
): string {
  const ext = outputMime ? extensionForMime(outputMime) : null;
  if (!ext) return slugName(sourceName, slug);
  const stem = baseName(sourceName);
  return slug ? `${stem}-${slug}.${ext}` : `${stem}.${ext}`;
}

/** Formats the batch ZIP filename as `{slug}-YYYYMMDD-HHmm.zip`. */
export function zipName(slug: string, now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
    `${pad(now.getHours())}${pad(now.getMinutes())}`;
  return `${slug}-${stamp}.zip`;
}

/** Disambiguates duplicate output filenames before packing them into a ZIP. */
export function dedupeZipEntries(entries: readonly ZipEntry[]): ZipEntry[] {
  const used = new Set<string>();
  return entries.map((entry) => {
    const filename = uniqueName(entry.filename, used);
    used.add(filename);
    return filename === entry.filename ? entry : { ...entry, filename };
  });
}
