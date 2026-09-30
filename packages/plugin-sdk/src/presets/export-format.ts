import { z } from "zod";

export const PRESET_EXPORT_FORMAT = "dabang-presets";
export const MAX_IMPORT_BYTES = 1_000_000;

const exportSchema = z.object({
  format: z.literal(PRESET_EXPORT_FORMAT),
  version: z.literal(1),
  namespace: z.string(),
  optionsVersion: z.number().int().positive(),
  presets: z.array(z.object({ name: z.string().trim().min(1).max(80), options: z.unknown() })).max(500),
});

export type ExportEntry = { name: string; options: unknown };
export type ParsedExport =
  | { ok: true; optionsVersion: number; presets: ExportEntry[] }
  | { ok: false; error: "invalid_file" | "wrong_namespace" | "too_large" };

export function buildPresetExport(namespace: string, optionsVersion: number, presets: readonly ExportEntry[]): string {
  return JSON.stringify({ format: PRESET_EXPORT_FORMAT, version: 1, namespace, optionsVersion, presets }, null, 2);
}

export function parsePresetExport(text: string, namespace: string): ParsedExport {
  if (new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) return { ok: false, error: "too_large" };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: "invalid_file" };
  }
  const parsed = exportSchema.safeParse(json);
  if (!parsed.success) return { ok: false, error: "invalid_file" };
  if (parsed.data.namespace !== namespace) return { ok: false, error: "wrong_namespace" };
  return { ok: true, optionsVersion: parsed.data.optionsVersion, presets: parsed.data.presets };
}

export const MAX_PRESET_NAME = 80;

// The suffix is budgeted inside the cap so the store's max(80) never rejects the result.
export function uniqueName(name: string, existing: readonly string[]): string {
  const base = name.slice(0, MAX_PRESET_NAME);
  if (!existing.includes(base)) return base;
  let n = 2;
  for (;;) {
    const suffix = ` (${n})`;
    const candidate = `${base.slice(0, MAX_PRESET_NAME - suffix.length)}${suffix}`;
    if (!existing.includes(candidate)) return candidate;
    n += 1;
  }
}
