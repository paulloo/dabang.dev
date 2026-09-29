import { byCreatedAt, presetRecordSchema, type PresetRecord, type PresetStore } from "./types";

const DB_NAME = "dabang-presets";
const STORE = "presets";
const NAMESPACE_INDEX = "namespace";

function settle<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function openDb(factory: IDBFactory): Promise<IDBDatabase> {
  const request = factory.open(DB_NAME, 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore(STORE, { keyPath: "id" }).createIndex(NAMESPACE_INDEX, "namespace");
  };
  return settle(request);
}

export function createIdbPresetStore(factory: IDBFactory): PresetStore {
  const db = openDb(factory);

  async function write(action: (store: IDBObjectStore) => void): Promise<void> {
    const tx = (await db).transaction(STORE, "readwrite");
    action(tx.objectStore(STORE));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  return {
    persistent: true,
    async list(namespace) {
      const store = (await db).transaction(STORE, "readonly").objectStore(STORE);
      const rows: unknown[] = await settle(store.index(NAMESPACE_INDEX).getAll(namespace));
      // Rows are external data (devtools edits, older builds): validate each.
      return rows
        .flatMap((row) => {
          const parsed = presetRecordSchema.safeParse(row);
          return parsed.success ? [parsed.data] : [];
        })
        .sort(byCreatedAt);
    },
    put: (record: PresetRecord) => write((store) => void store.put(record)),
    remove: (id: string) => write((store) => void store.delete(id)),
  };
}
