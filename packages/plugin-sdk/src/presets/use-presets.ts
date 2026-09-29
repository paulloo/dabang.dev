// packages/plugin-sdk/src/presets/use-presets.ts
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ZodType } from "zod";
import { useEntitlement, type Tier } from "../entitlement";
import { getDefaultPresetStore } from "./default-store";
import { buildPresetExport, parsePresetExport, uniqueName } from "./export-format";
import { readPresetOptions } from "./read-preset";
import type { MigrateFn, PresetRecord, PresetStore } from "./types";

export const FREE_PRESET_LIMIT = 1;

export type LoadedPreset<T> = { id: string; name: string; options: T; createdAt: number; updatedAt: number };
export type ImportSummary =
  | { imported: number; skipped: number }
  | { error: "invalid_file" | "wrong_namespace" | "too_large" };

export type PresetsApi<T> = {
  ready: boolean;
  persistent: boolean;
  tier: Tier;
  presets: LoadedPreset<T>[];
  skipped: number;
  limit: number | null;
  canCreate: boolean;
  saveAs(name: string, options: T): Promise<LoadedPreset<T> | null>;
  overwrite(id: string, options: T): Promise<boolean>;
  rename(id: string, name: string): Promise<boolean>;
  remove(id: string): Promise<boolean>;
  exportJson(): string | null;
  importJson(text: string): Promise<ImportSummary | null>;
};

export type UsePresetsOptions<T> = {
  namespace: string;
  /** Must be a module-level constant: it is a memo dependency. */
  schema: ZodType<T>;
  optionsVersion: number;
  migrate?: MigrateFn;
  store?: PresetStore;
  now?: () => number;
  createId?: () => string;
};

function loadAll<T>(records: readonly PresetRecord[], schema: ZodType<T>, version: number, migrate?: MigrateFn) {
  const presets: LoadedPreset<T>[] = [];
  let skipped = 0;
  for (const record of records) {
    const options = readPresetOptions(record, schema, version, migrate);
    if (options === null) skipped += 1;
    else presets.push({ id: record.id, name: record.name, options, createdAt: record.createdAt, updatedAt: record.updatedAt });
  }
  return { presets, skipped };
}

async function attempt(task: () => Promise<void>): Promise<boolean> {
  try {
    await task();
    return true;
  } catch {
    return false;
  }
}

export function usePresets<T>(opts: UsePresetsOptions<T>): PresetsApi<T> {
  const { namespace, schema, optionsVersion, migrate } = opts;
  const now = opts.now ?? Date.now;
  const createId = opts.createId ?? (() => crypto.randomUUID());
  const { tier } = useEntitlement();
  const [store, setStore] = useState<PresetStore | null>(opts.store ?? null);
  const [records, setRecords] = useState<readonly PresetRecord[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (store) return;
    let cancelled = false;
    void getDefaultPresetStore().then((resolved) => {
      if (!cancelled) setStore(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [store]);

  const refresh = useCallback(async () => {
    if (!store) return;
    try {
      setRecords(await store.list(namespace));
    } finally {
      setReady(true);
    }
  }, [store, namespace]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const { presets, skipped } = useMemo(
    () => loadAll(records, schema, optionsVersion, migrate),
    [records, schema, optionsVersion, migrate],
  );
  const limit = tier === "pro" ? null : FREE_PRESET_LIMIT;
  const canCreate = limit === null || presets.length < limit;
  const names = presets.map((preset) => preset.name);

  const recordFor = (id: string) => records.find((record) => record.id === id);

  async function saveAs(name: string, options: T): Promise<LoadedPreset<T> | null> {
    const parsed = schema.safeParse(options);
    if (!store || !canCreate || !parsed.success) return null;
    const timestamp = now();
    const record: PresetRecord = {
      id: createId(),
      namespace,
      name: uniqueName(name.trim().slice(0, 80) || "Preset", names),
      optionsVersion,
      options: parsed.data,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const saved = await attempt(() => store.put(record));
    if (!saved) return null;
    await refresh();
    return { id: record.id, name: record.name, options: parsed.data, createdAt: timestamp, updatedAt: timestamp };
  }

  async function update(id: string, patch: Partial<PresetRecord>): Promise<boolean> {
    const existing = recordFor(id);
    if (!store || !existing) return false;
    const saved = await attempt(() => store.put({ ...existing, ...patch, updatedAt: now() }));
    if (saved) await refresh();
    return saved;
  }

  async function overwrite(id: string, options: T): Promise<boolean> {
    const parsed = schema.safeParse(options);
    return parsed.success ? update(id, { options: parsed.data, optionsVersion }) : false;
  }

  async function rename(id: string, name: string): Promise<boolean> {
    const trimmed = name.trim().slice(0, 80);
    if (!trimmed) return false;
    return update(id, { name: uniqueName(trimmed, names.filter((_, i) => presets[i]?.id !== id)) });
  }

  async function remove(id: string): Promise<boolean> {
    if (!store) return false;
    const removed = await attempt(() => store.remove(id));
    if (removed) await refresh();
    return removed;
  }

  function exportJson(): string | null {
    if (tier !== "pro") return null;
    return buildPresetExport(namespace, optionsVersion, presets.map(({ name, options }) => ({ name, options })));
  }

  async function importJson(text: string): Promise<ImportSummary | null> {
    if (tier !== "pro" || !store) return null;
    const parsed = parsePresetExport(text, namespace);
    if (!parsed.ok) return { error: parsed.error };
    let taken = names;
    let imported = 0;
    let skippedCount = 0;
    for (const entry of parsed.presets) {
      const options = readPresetOptions(
        { options: entry.options, optionsVersion: parsed.optionsVersion },
        schema,
        optionsVersion,
        migrate,
      );
      if (options === null) {
        skippedCount += 1;
        continue;
      }
      const name = uniqueName(entry.name, taken);
      const timestamp = now();
      const ok = await attempt(() =>
        store.put({ id: createId(), namespace, name, optionsVersion, options, createdAt: timestamp, updatedAt: timestamp }),
      );
      if (ok) {
        taken = [...taken, name];
        imported += 1;
      } else {
        skippedCount += 1;
      }
    }
    await refresh();
    return { imported, skipped: skippedCount };
  }

  return {
    ready,
    persistent: store?.persistent ?? true,
    tier,
    presets,
    skipped,
    limit,
    canCreate,
    saveAs,
    overwrite,
    rename,
    remove,
    exportJson,
    importJson,
  };
}
