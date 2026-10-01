import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "@repo/watermark-core/render";
import { migrateLegacyPreset } from "./legacy-preset-migration";

function setup(over: Partial<Parameters<typeof migrateLegacyPreset>[0]> = {}) {
  const deps = {
    loadLegacy: vi.fn(() => DEFAULT_SETTINGS),
    saveAs: vi.fn(async () => ({ id: "1" })),
    persistent: true,
    hasMigrated: vi.fn(() => false),
    markMigrated: vi.fn(),
    name: "My watermark",
    ...over,
  };
  return deps;
}

describe("migrateLegacyPreset", () => {
  it("imports the legacy preset and marks it migrated", async () => {
    const d = setup();
    expect(await migrateLegacyPreset(d)).toBe("imported");
    expect(d.saveAs).toHaveBeenCalledWith("My watermark", DEFAULT_SETTINGS);
    expect(d.markMigrated).toHaveBeenCalledTimes(1);
  });
  it("does not mark migrated when saveAs returns null", async () => {
    const d = setup({ saveAs: vi.fn(async () => null) });
    expect(await migrateLegacyPreset(d)).toBe("failed");
    expect(d.markMigrated).not.toHaveBeenCalled();
  });
  it("marks migrated when there is no legacy preset", async () => {
    const d = setup({ loadLegacy: vi.fn(() => null) });
    expect(await migrateLegacyPreset(d)).toBe("none");
    expect(d.saveAs).not.toHaveBeenCalled();
    expect(d.markMigrated).toHaveBeenCalledTimes(1);
  });
  it("never marks migrated on a non-persistent store", async () => {
    const a = setup({ persistent: false });
    expect(await migrateLegacyPreset(a)).toBe("imported");
    const b = setup({ persistent: false, loadLegacy: vi.fn(() => null) });
    expect(await migrateLegacyPreset(b)).toBe("none");
    expect(a.markMigrated).not.toHaveBeenCalled();
    expect(b.markMigrated).not.toHaveBeenCalled();
  });
  it("skips when already migrated", async () => {
    const d = setup({ hasMigrated: vi.fn(() => true) });
    expect(await migrateLegacyPreset(d)).toBe("skipped");
    expect(d.saveAs).not.toHaveBeenCalled();
    expect(d.markMigrated).not.toHaveBeenCalled();
  });
});
