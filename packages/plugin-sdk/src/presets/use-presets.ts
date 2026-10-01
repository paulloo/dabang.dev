// packages/plugin-sdk/src/presets/use-presets.ts
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ZodType } from "zod";
import { useEntitlement, type Tier } from "../entitlement";
import { getDefaultPresetStore } from "./default-store";
import { buildPresetExport, parsePresetExport, uniqueName } from "./export-format";
import { readPresetOptions } from "./read-preset";
import { byCreatedAt, type MigrateFn, type PresetRecord, type PresetStore } from "./types";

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

const noop = () => undefined;

async function attempt(task: () => Promise<void>): Promise<boolean> {
  try {
    await task();
    return true;
  } catch {
    return false;
  }
}

const upsert = (records: readonly PresetRecord[], record: PresetRecord) =>
  [...records.filter((r) => r.id !== record.id), record].sort(byCreatedAt);

export function usePresets<T>(opts: UsePresetsOptions<T>): PresetsApi<T> {
  const { namespace, schema, optionsVersion, migrate } = opts;
  const now = opts.now ?? Date.now;
  const createId = opts.createId ?? (() => crypto.randomUUID());
  const { tier } = useEntitlement();
  const [store, setStore] = useState<PresetStore | null>(opts.store ?? null);
  const [records, setRecords] = useState<readonly PresetRecord[]>([]);
  const [ready, setReady] = useState(false);
  const readyRef = useRef(false);
  // Refs hold the latest state so queued writes never act on stale render closures.
  const recordsRef = useRef<readonly PresetRecord[]>([]);
  const tierRef = useRef<Tier>(tier);
  tierRef.current = tier;
  const requestRef = useRef(0);
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());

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

  const applyRecords = useCallback((next: readonly PresetRecord[]) => {
    recordsRef.current = next;
    setRecords(next);
  }, []);

  // Local edits invalidate any in-flight list() so it cannot overwrite them.
  const applyLocal = useCallback(
    (next: readonly PresetRecord[]) => {
      requestRef.current += 1;
      applyRecords(next);
    },
    [applyRecords],
  );

  // Never rejects: a failed list() keeps the previous records.
  const refresh = useCallback(async () => {
    if (!store) return;
    requestRef.current += 1;
    const requestId = requestRef.current;
    try {
      const next = await store.list(namespace);
      if (requestId === requestRef.current) applyRecords(next);
    } catch {
      // keep previous records
    } finally {
      if (requestId === requestRef.current) {
        readyRef.current = true;
        setReady(true);
      }
    }
  }, [store, namespace, applyRecords]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const { presets, skipped } = useMemo(
    () => loadAll(records, schema, optionsVersion, migrate),
    [records, schema, optionsVersion, migrate],
  );
  const limit = tier === "pro" ? null : FREE_PRESET_LIMIT;
  const canCreate = limit === null || presets.length < limit;

  const enqueue = <R,>(task: () => Promise<R>): Promise<R> => {
    const run = queueRef.current.then(task, task);
    queueRef.current = run.then(noop, noop);
    return run;
  };
  const latest = () => loadAll(recordsRef.current, schema, optionsVersion, migrate).presets;
  const latestLimit = () => (tierRef.current === "pro" ? null : FREE_PRESET_LIMIT);

  const persist = async (record: PresetRecord): Promise<boolean> => {
    if (!store) return false;
    const saved = await attempt(() => store.put(record));
    if (saved) {
      applyLocal(upsert(recordsRef.current, record));
      await refresh();
    }
    return saved;
  };

  const update = async (id: string, patch: (existing: PresetRecord) => Partial<PresetRecord>) => {
    const existing = recordsRef.current.find((record) => record.id === id);
    return existing ? persist({ ...existing, ...patch(existing), updatedAt: now() }) : false;
  };

  const saveAs = (name: string, options: T): Promise<LoadedPreset<T> | null> =>
    enqueue(async () => {
      const parsed = schema.safeParse(options);
      const current = latest();
      const max = latestLimit();
      if (!store || !readyRef.current || !parsed.success || (max !== null && current.length >= max)) return null;
      const timestamp = now();
      const record: PresetRecord = {
        id: createId(),
        namespace,
        name: uniqueName(name.trim().slice(0, 80) || "Preset", current.map((p) => p.name)),
        optionsVersion,
        options: parsed.data,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      if (!(await persist(record))) return null;
      return { id: record.id, name: record.name, options: parsed.data, createdAt: timestamp, updatedAt: timestamp };
    });

  const overwrite = (id: string, options: T): Promise<boolean> =>
    enqueue(async () => {
      const parsed = schema.safeParse(options);
      return parsed.success ? update(id, () => ({ options: parsed.data, optionsVersion })) : false;
    });

  const rename = (id: string, name: string): Promise<boolean> =>
    enqueue(async () => {
      const trimmed = name.trim().slice(0, 80);
      if (!trimmed) return false;
      const others = latest().filter((p) => p.id !== id).map((p) => p.name);
      return update(id, () => ({ name: uniqueName(trimmed, others) }));
    });

  const remove = (id: string): Promise<boolean> =>
    enqueue(async () => {
      if (!store) return false;
      const removed = await attempt(() => store.remove(id));
      if (removed) {
        applyLocal(recordsRef.current.filter((record) => record.id !== id));
        await refresh();
      }
      return removed;
    });

  const exportJson = (): string | null =>
    tier !== "pro" ? null : buildPresetExport(namespace, optionsVersion, presets.map(({ name, options }) => ({ name, options })));

  const importJson = (text: string): Promise<ImportSummary | null> =>
    enqueue(async () => {
      if (tierRef.current !== "pro" || !store || !readyRef.current) return null;
      const parsed = parsePresetExport(text, namespace);
      if (!parsed.ok) return { error: parsed.error };
      let taken = latest().map((p) => p.name);
      let imported = 0;
      let skippedCount = 0;
      for (const entry of parsed.presets) {
        const options = readPresetOptions(
          { options: entry.options, optionsVersion: parsed.optionsVersion },
          schema,
          optionsVersion,
          migrate,
        );
        const name = uniqueName(entry.name, taken);
        const timestamp = now();
        const ok =
          options !== null &&
          (await persist({ id: createId(), namespace, name, optionsVersion, options, createdAt: timestamp, updatedAt: timestamp }));
        if (ok) {
          taken = [...taken, name];
          imported += 1;
        } else {
          skippedCount += 1;
        }
      }
      return { imported, skipped: skippedCount };
    });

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
