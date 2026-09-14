import { MODEL_CACHE_NAME, modelCacheKey } from "./cache-key";
import { downloadModel, type ProgressFn } from "./fetch";
import { migrateLegacyKeys } from "./migrate";
import type { ModelAsset } from "./registry";

export type CacheStatus = "checking" | "cached" | "missing" | "unknown";

/** Cache API 的最小可用面。抽出来是为了在无 `caches` 的测试环境里注入假实现。 */
export type CacheLike = {
  match(key: string): Promise<Response | undefined>;
  put(key: string, response: Response): Promise<void>;
  delete(key: string): Promise<boolean>;
};

export type CacheOpener = (name: string) => Promise<CacheLike>;

export type CachedModel = { asset: ModelAsset; bytes: number };

const defaultOpener: CacheOpener = (name) =>
  caches.open(name) as unknown as Promise<CacheLike>;

export async function getCacheStatus(
  asset: ModelAsset,
  opener: CacheOpener = defaultOpener,
): Promise<CacheStatus> {
  try {
    const cache = await opener(MODEL_CACHE_NAME);
    await migrateLegacyKeys(asset, cache);
    return (await cache.match(modelCacheKey(asset))) ? "cached" : "missing";
  } catch {
    // 隐私模式或被策略禁用时 caches 会抛。这不是错误，只是无从得知。
    return "unknown";
  }
}

export async function clearModel(
  asset: ModelAsset,
  opener: CacheOpener = defaultOpener,
): Promise<void> {
  const cache = await opener(MODEL_CACHE_NAME);
  await cache.delete(modelCacheKey(asset));
}

export async function listCachedModels(
  assets: readonly ModelAsset[],
  opener: CacheOpener = defaultOpener,
): Promise<CachedModel[]> {
  const cache = await opener(MODEL_CACHE_NAME);
  const found: CachedModel[] = [];
  for (const asset of assets) {
    const hit = await cache.match(modelCacheKey(asset));
    if (!hit) continue;
    // 报真实字节数而不是 asset.sizeBytes：面板要告诉用户设备上实际占了多少。
    found.push({ asset, bytes: (await hit.arrayBuffer()).byteLength });
  }
  return found;
}

export type FetchModelOptions = {
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  opener?: CacheOpener;
};

export async function fetchModel(
  asset: ModelAsset,
  onProgress: ProgressFn,
  options: FetchModelOptions = {},
): Promise<ArrayBuffer> {
  const { signal, fetchImpl, opener = defaultOpener } = options;
  const key = modelCacheKey(asset);
  const cache = await opener(MODEL_CACHE_NAME);

  await migrateLegacyKeys(asset, cache);

  const cached = await cache.match(key);
  if (cached) return cached.arrayBuffer();

  const buffer = await downloadModel(asset, onProgress, { signal, fetchImpl });
  await cache.put(key, new Response(buffer));
  return buffer;
}
