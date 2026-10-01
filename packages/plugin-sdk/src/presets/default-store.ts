import { createIdbPresetStore } from "./idb-store";
import { createMemoryPresetStore } from "./memory-store";
import type { PresetStore } from "./types";

let defaultStore: Promise<PresetStore> | null = null;

async function openDefaultStore(): Promise<PresetStore> {
  try {
    if (typeof indexedDB === "undefined") return createMemoryPresetStore();
    const store = createIdbPresetStore(indexedDB);
    // Private modes may expose indexedDB but fail on open; probe once.
    await store.list("__probe__");
    return store;
  } catch {
    return createMemoryPresetStore();
  }
}

export function getDefaultPresetStore(): Promise<PresetStore> {
  defaultStore ??= openDefaultStore();
  return defaultStore;
}
