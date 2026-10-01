import { byCreatedAt, type PresetRecord, type PresetStore } from "./types";

export function createMemoryPresetStore(persistent = false): PresetStore {
  let rows: readonly PresetRecord[] = [];
  return {
    persistent,
    async list(namespace) {
      return rows.filter((row) => row.namespace === namespace).map((row) => structuredClone(row)).sort(byCreatedAt);
    },
    async put(record) {
      rows = [...rows.filter((row) => row.id !== record.id), structuredClone(record)];
    },
    async remove(id) {
      rows = rows.filter((row) => row.id !== id);
    },
  };
}
