import type { WatermarkSettings } from "@repo/watermark-core/render";

export type LegacyMigrationOutcome = "imported" | "none" | "failed" | "skipped";

export type LegacyMigrationDeps = {
  loadLegacy: () => WatermarkSettings | null;
  saveAs: (name: string, options: WatermarkSettings) => Promise<unknown | null>;
  persistent: boolean;
  hasMigrated: () => boolean;
  markMigrated: () => void;
  name: string;
};

// The flag is only written after a definite outcome, so a transient save
// failure leaves the legacy preset importable on the next visit.
export async function migrateLegacyPreset(
  deps: LegacyMigrationDeps,
): Promise<LegacyMigrationOutcome> {
  if (deps.hasMigrated()) return "skipped";
  const legacy = deps.loadLegacy();
  if (legacy) {
    const saved = await deps.saveAs(deps.name, legacy);
    if (saved === null) return "failed";
  }
  if (deps.persistent) deps.markMigrated();
  return legacy ? "imported" : "none";
}
