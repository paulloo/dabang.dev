import type { ModelAsset } from "./registry";

export const MODEL_CACHE_NAME = "dabang-models-v1";

/**
 * 该域名不需要真实存在，也永远不会被请求——Cache API 只要求键能构造成 Request，
 * 所以它必须是个合法 URL。
 */
const KEY_ORIGIN = "https://models.dabang.dev";

/**
 * 缓存键必须与下载源无关。
 *
 * 早先的实现用下载 URL 本身作键；引入镜像后，同一份模型从主源命中与从备源命中会写成
 * 两条记录，用户换个网络环境就要重下一遍（ISNet 是 176 MB）。由 id + sha256 派生则
 * 天然免疫：同样的字节永远同一个键。
 */
export function modelCacheKey(asset: ModelAsset): string {
  return `${KEY_ORIGIN}/${asset.id}/${asset.sha256}`;
}
