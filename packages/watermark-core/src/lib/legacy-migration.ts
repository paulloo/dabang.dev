// The pre-017 single preset (PRESET_KEY) is imported into the new preset
// store once. The flag stops re-imports after the user deletes all presets.
export const LEGACY_MIGRATED_KEY = "dabang.watermark.preset.migrated.v1";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function resolve(storage?: StorageLike): StorageLike | null {
  if (storage) return storage;
  try {
    return typeof globalThis.localStorage === "undefined" ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

export function hasMigratedLegacy(storage?: StorageLike): boolean {
  const target = resolve(storage);
  if (!target) return true;
  try {
    return target.getItem(LEGACY_MIGRATED_KEY) === "1";
  } catch {
    return true;
  }
}

export function markLegacyMigrated(storage?: StorageLike): void {
  try {
    resolve(storage)?.setItem(LEGACY_MIGRATED_KEY, "1");
  } catch {
    // Non-fatal: worst case the legacy preset is offered once more.
  }
}
