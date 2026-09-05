import { describe, expect, it } from "vitest";
import type { CacheLike } from "./cache";
import { modelCacheKey } from "./cache-key";
import { migrateLegacyKeys } from "./migrate";
import type { ModelAsset } from "./registry";

const LEGACY = "https://huggingface.co/x/model.onnx";
const PAYLOAD = new TextEncoder().encode("old cached bytes");

const asset: ModelAsset = {
  id: "isnet-general-use",
  label: "ISNet General Use",
  sizeBytes: PAYLOAD.length,
  sha256: "4c56bbc21588459dda11efba5a4a8ee163969da109ae170fb1988c1c2ea4a90a",
  mirrors: [LEGACY, "https://hf-mirror.com/x/model.onnx"],
  legacyCacheKeys: [LEGACY],
};

function fakeCache(seed: Record<string, Uint8Array> = {}) {
  const store = new Map<string, ArrayBuffer>();
  for (const [key, value] of Object.entries(seed)) store.set(key, value.slice().buffer);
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
  return { cache, store };
}

describe("migrateLegacyKeys", () => {
  it("把旧 URL 键下的内容搬到稳定键并删除旧键", async () => {
    const { cache, store } = fakeCache({ [LEGACY]: PAYLOAD });

    expect(await migrateLegacyKeys(asset, cache)).toBe(true);

    expect(store.has(LEGACY)).toBe(false);
    expect(store.has(modelCacheKey(asset))).toBe(true);
    expect(new Uint8Array(store.get(modelCacheKey(asset))!)).toEqual(PAYLOAD);
  });

  it("新键已存在时不覆盖，只清掉旧键", async () => {
    const fresh = new TextEncoder().encode("already migrated");
    const { cache, store } = fakeCache({
      [LEGACY]: PAYLOAD,
      [modelCacheKey(asset)]: fresh,
    });

    await migrateLegacyKeys(asset, cache);

    expect(new Uint8Array(store.get(modelCacheKey(asset))!)).toEqual(fresh);
    expect(store.has(LEGACY)).toBe(false);
  });

  it("没有旧键时是空操作", async () => {
    const { cache, store } = fakeCache();
    expect(await migrateLegacyKeys(asset, cache)).toBe(false);
    expect(store.size).toBe(0);
  });

  it("资产未声明 legacyCacheKeys 时是空操作", async () => {
    const noLegacy: ModelAsset = { ...asset, legacyCacheKeys: undefined };
    const { cache } = fakeCache({ [LEGACY]: PAYLOAD });
    expect(await migrateLegacyKeys(noLegacy, cache)).toBe(false);
  });

  it("迁移是幂等的——第二次调用不再报告迁移", async () => {
    const { cache } = fakeCache({ [LEGACY]: PAYLOAD });
    expect(await migrateLegacyKeys(asset, cache)).toBe(true);
    expect(await migrateLegacyKeys(asset, cache)).toBe(false);
  });
});
