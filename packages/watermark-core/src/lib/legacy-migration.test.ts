import { describe, expect, it } from "vitest";
import { LEGACY_MIGRATED_KEY, hasMigratedLegacy, markLegacyMigrated } from "./legacy-migration";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe("legacy migration flag", () => {
  it("is false until marked", () => {
    const storage = memoryStorage();
    expect(hasMigratedLegacy(storage)).toBe(false);
    markLegacyMigrated(storage);
    expect(hasMigratedLegacy(storage)).toBe(true);
    expect(storage.getItem(LEGACY_MIGRATED_KEY)).toBe("1");
  });
  it("treats a throwing storage as already migrated (never loops)", () => {
    const throwing = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); }, removeItem: () => {} };
    expect(hasMigratedLegacy(throwing)).toBe(true);
    expect(() => markLegacyMigrated(throwing)).not.toThrow();
  });
});
