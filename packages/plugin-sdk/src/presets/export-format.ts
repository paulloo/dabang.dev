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

export function uniqueName(name: string, existing: readonly string[]): string {
  if (!existing.includes(name)) return name;
  let n = 2;
  while (existing.includes(`${name} (${n})`)) n += 1;
  return `${name} (${n})`;
}
