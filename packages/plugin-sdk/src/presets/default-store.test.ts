import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The resolver memoises at module level, so load a fresh copy per test.
async function loadResolver() {
  const { getDefaultPresetStore } = await import("./default-store");
  return getDefaultPresetStore;
}

describe("getDefaultPresetStore", () => {
  beforeEach(() => {
    vi.resetModules();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("falls back to memory when indexedDB is undefined", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const store = await (await loadResolver())();
    expect(store.persistent).toBe(false);
  });

  it("falls back to memory when open throws synchronously", async () => {
    vi.stubGlobal("indexedDB", {
      open: () => {
        throw new Error("blocked");
      },
    });
    const store = await (await loadResolver())();
    expect(store.persistent).toBe(false);
  });

  it("uses IndexedDB when it works", async () => {
    vi.stubGlobal("indexedDB", new IDBFactory());
    const store = await (await loadResolver())();
    expect(store.persistent).toBe(true);
  });
});
