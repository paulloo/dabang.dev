import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { createIdbPresetStore } from "./idb-store";
import { createMemoryPresetStore } from "./memory-store";
import type { PresetRecord, PresetStore } from "./types";

const record = (id: string, namespace: string, createdAt: number): PresetRecord => ({
  id, namespace, name: id, optionsVersion: 1, options: { a: 1 }, createdAt, updatedAt: createdAt,
});

describe.each([
  ["memory", () => createMemoryPresetStore()],
  ["indexeddb", () => createIdbPresetStore(new IDBFactory())],
] as const)("%s store", (_label, make: () => PresetStore) => {
  it("lists only the namespace, oldest first", async () => {
    const store = make();
    await store.put(record("b", "ns", 2));
    await store.put(record("a", "ns", 1));
    await store.put(record("x", "other", 0));
    expect((await store.list("ns")).map((r) => r.id)).toEqual(["a", "b"]);
  });

  it("put replaces by id and remove deletes", async () => {
    const store = make();
    await store.put(record("a", "ns", 1));
    await store.put({ ...record("a", "ns", 1), name: "renamed" });
    expect((await store.list("ns"))[0]?.name).toBe("renamed");
    await store.remove("a");
    expect(await store.list("ns")).toEqual([]);
  });

  it("returns copies, so callers cannot mutate stored data", async () => {
    const store = make();
    await store.put(record("a", "ns", 1));
    const [first] = await store.list("ns");
    (first as { name: string }).name = "mutated";
    expect((await store.list("ns"))[0]?.name).toBe("a");
  });
});

describe("idb store", () => {
  it("drops malformed rows instead of returning them", async () => {
    const factory = new IDBFactory();
    const store = createIdbPresetStore(factory);
    await store.put(record("ok", "ns", 1));
    await store.put({ id: "bad", namespace: "ns" } as unknown as PresetRecord);
    expect((await store.list("ns")).map((r) => r.id)).toEqual(["ok"]);

    // Skipped, never deleted: the raw row must still be in the database.
    const raw = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open("dabang-presets", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const row = await new Promise<unknown>((resolve, reject) => {
      const request = raw.transaction("presets", "readonly").objectStore("presets").get("bad");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    expect(row).toEqual({ id: "bad", namespace: "ns" });
  });
});
