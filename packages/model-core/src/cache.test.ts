import { describe, expect, it, vi } from "vitest";
import {
  clearModel,
  fetchModel,
  getCacheStatus,
  listCachedModels,
  type CacheLike,
  type CacheOpener,
} from "./cache";
import { modelCacheKey } from "./cache-key";
import { sha256Hex } from "./fetch";
import type { ModelAsset } from "./registry";

const PAYLOAD = new TextEncoder().encode("model bytes");

function fakeCache(): { cache: CacheLike; opener: CacheOpener; store: Map<string, ArrayBuffer> } {
  const store = new Map<string, ArrayBuffer>();
  const cache: CacheLike = {
    async match(key) {
      const hit = store.get(key);
      return hit ? new Response(hit) : undefined;
    },
    async put(key, response) {
      store.set(key, await response.arrayBuffer());
    },
    async delete(key) {
      return store.delete(key);
    },
  };
  return { cache, opener: async () => cache, store };
}

async function makeAsset(): Promise<ModelAsset> {
  return {
    id: "test-model",
    label: "测试模型",
    sizeBytes: PAYLOAD.length,
    sha256: await sha256Hex(PAYLOAD.slice().buffer),
    mirrors: ["https://a.test/m"],
  };
}

describe("缓存", () => {
  it("未缓存时状态为 missing", async () => {
    const asset = await makeAsset();
    const { opener } = fakeCache();
    expect(await getCacheStatus(asset, opener)).toBe("missing");
  });

  it("缓存后状态为 cached", async () => {
    const asset = await makeAsset();
    const { opener, store } = fakeCache();
    store.set(modelCacheKey(asset), PAYLOAD.slice().buffer);
    expect(await getCacheStatus(asset, opener)).toBe("cached");
  });

  it("Cache API 不可用时状态为 unknown 而不是抛错", async () => {
    const asset = await makeAsset();
    const opener: CacheOpener = async () => {
      throw new Error("no caches here");
    };
    expect(await getCacheStatus(asset, opener)).toBe("unknown");
  });

  it("fetchModel 命中缓存则不发请求", async () => {
    const asset = await makeAsset();
    const { opener, store } = fakeCache();
    store.set(modelCacheKey(asset), PAYLOAD.slice().buffer);
    const fetchImpl = vi.fn();

    const buffer = await fetchModel(asset, () => {}, {
      opener,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(new Uint8Array(buffer)).toEqual(PAYLOAD);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("fetchModel 未命中则下载并写入缓存", async () => {
    const asset = await makeAsset();
    const { opener, store } = fakeCache();
    const fetchImpl = vi.fn(async () => new Response(PAYLOAD.slice()));

    await fetchModel(asset, () => {}, {
      opener,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(store.has(modelCacheKey(asset))).toBe(true);
  });

  it("clearModel 删除该资产的缓存", async () => {
    const asset = await makeAsset();
    const { opener, store } = fakeCache();
    store.set(modelCacheKey(asset), PAYLOAD.slice().buffer);

    await clearModel(asset, opener);

    expect(store.has(modelCacheKey(asset))).toBe(false);
  });

  it("listCachedModels 只列出已缓存的，并给出真实字节数", async () => {
    const cached = await makeAsset();
    // Declare a sizeBytes that differs from actual cached payload, to prove we read real bytes
    const cachedWithFakeSize = { ...cached, sizeBytes: PAYLOAD.length + 1000 };
    const absent: ModelAsset = { ...cached, id: "other-model" };
    const { opener, store } = fakeCache();
    store.set(modelCacheKey(cachedWithFakeSize), PAYLOAD.slice().buffer);

    const list = await listCachedModels([cachedWithFakeSize, absent], opener);

    expect(list).toHaveLength(1);
    expect(list[0].asset.id).toBe("test-model");
    // Verify it reports actual cached bytes, not declared sizeBytes
    expect(list[0].bytes).toBe(PAYLOAD.length); // actual cached payload
    expect(list[0].bytes).not.toBe(cachedWithFakeSize.sizeBytes); // not the declared size
  });

  it("fetchModel 会先迁移旧键，因此不重新下载", async () => {
    const asset = await makeAsset();
    const withLegacy: ModelAsset = { ...asset, legacyCacheKeys: ["https://old.test/m"] };
    const { opener, store } = fakeCache();
    store.set("https://old.test/m", PAYLOAD.slice().buffer);
    const fetchImpl = vi.fn();

    const buffer = await fetchModel(withLegacy, () => {}, {
      opener,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(new Uint8Array(buffer)).toEqual(PAYLOAD);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(store.has("https://old.test/m")).toBe(false);
  });
});
