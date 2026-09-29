import type { ZodType } from "zod";
import type { MigrateFn } from "./types";

// Invalid or future-version presets are skipped, never deleted: rolling a
// plugin back must not destroy data a newer build wrote.
export function readPresetOptions<T>(
  input: { options: unknown; optionsVersion: number },
  schema: ZodType<T>,
  optionsVersion: number,
  migrate?: MigrateFn,
): T | null {
  let candidate = input.options;
  if (input.optionsVersion !== optionsVersion) {
    if (!migrate || input.optionsVersion > optionsVersion) return null;
    try {
      candidate = migrate(candidate, input.optionsVersion);
    } catch {
      return null;
    }
  }
  const parsed = schema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}
