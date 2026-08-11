const DEFAULT_FALLBACK = "dabang-image";

/**
 * Splits on the LAST dot, but treats a leading dot as part of the name so
 * dotfiles keep their identity instead of collapsing to an empty base.
 * Returned `ext` carries no dot.
 */
export function splitExtension(filename: string): { base: string; ext: string } {
  const dot = filename.lastIndexOf(".");
  if (dot <= 0) return { base: filename, ext: "" };
  return { base: filename.slice(0, dot), ext: filename.slice(dot + 1) };
}

export type OutputNameOptions = {
  /** Appended to the base, before the extension. e.g. `-clean`, `-800w`. */
  suffix?: string;
  /** Replaces the input extension. Omit to keep whatever the input had. */
  extension?: string;
  /**
   * Collapse anything outside [alnum, CJK, _, -] into a dash. Needed when the
   * name will end up as a ZIP entry; skipped when we only add a suffix.
   */
  sanitize?: boolean;
  /** Used when sanitizing leaves nothing behind. */
  fallback?: string;
};

/**
 * The one name builder for every image plugin. Each plugin keeps a one-line
 * wrapper that pins its own suffix/extension policy.
 */
export function buildOutputName(
  filename: string,
  options: OutputNameOptions = {},
): string {
  const { base, ext } = splitExtension(filename);
  const cleaned = options.sanitize
    ? sanitizeBase(base) || (options.fallback ?? DEFAULT_FALLBACK)
    : base;

  const stem = `${cleaned}${options.suffix ?? ""}`;
  const finalExt = options.extension ?? ext;
  return finalExt ? `${stem}.${finalExt}` : stem;
}

function sanitizeBase(base: string): string {
  return base
    .replace(/[^a-zA-Z0-9一-鿿_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Disambiguates a filename against names already claimed in the same batch —
 * two inputs from different folders routinely collide once flattened into a ZIP.
 */
export function uniqueName(name: string, used: ReadonlySet<string>): string {
  if (!used.has(name)) return name;

  // `dot > 0` rather than `!== -1` so a dotfile keeps its name and gains the
  // counter at the end, instead of being read as an empty base plus extension.
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";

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
