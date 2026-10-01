// The activated license lives in localStorage so it survives reloads and
// works offline. Treat the stored value as untrusted: validate before use.
import { z } from "zod";

export const PRO_STORAGE_KEY = "dabang.pro.v1";

const storedSchema = z.object({
  token: z.string().min(1),
  maskedKey: z.string(),
  instanceName: z.string(),
  activatedAt: z.number(),
  lastValidatedAt: z.number(),
});
export type StoredPro = z.infer<typeof storedSchema>;

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function resolveStorage(): StorageLike | null {
  try {
    return typeof globalThis.localStorage === "undefined" ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

// useSyncExternalStore needs referentially stable snapshots.
let cachedRaw: string | null = null;
let cachedValue: StoredPro | null = null;

function parse(raw: string | null, storage: StorageLike): StoredPro | null {
  if (raw === null) return null;
  try {
    const parsed = storedSchema.safeParse(JSON.parse(raw));
    if (parsed.success) return parsed.data;
  } catch {
    // fall through to cleanup
  }
  try {
    storage.removeItem(PRO_STORAGE_KEY);
  } catch {
    // ignore
  }
  return null;
}

export function readStoredPro(storage: StorageLike | null = resolveStorage()): StoredPro | null {
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(PRO_STORAGE_KEY);
  } catch {
    return null;
  }
  if (raw !== cachedRaw || raw === null) {
    cachedRaw = raw;
    cachedValue = parse(raw, storage);
  }
  return cachedValue;
}

export function writeStoredPro(value: StoredPro, storage: StorageLike | null = resolveStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(PRO_STORAGE_KEY, JSON.stringify(value));
  } catch {
    return false;
  }
  notify();
  return true;
}

export function clearStoredPro(storage: StorageLike | null = resolveStorage()): void {
  try {
    storage?.removeItem(PRO_STORAGE_KEY);
  } catch {
    // ignore
  }
  notify();
}

export function subscribeStoredPro(listener: () => void): () => void {
  listeners.add(listener);
  // Another tab activating/deactivating updates this tab too.
  const onStorage = (event: StorageEvent) => {
    if (event.key === PRO_STORAGE_KEY || event.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}
