import type { CacheLike } from "./cache";
import { modelCacheKey } from "./cache-key";
import type { ModelAsset } from "./registry";

/**
 * @file 一次性迁移：把以「下载 URL」为键的旧缓存搬到与镜像解耦的稳定键。
 *
 * 没有它，background-remover 的既有用户升级后会重下 176 MB。
 * 待绝大多数用户完成迁移后，本文件连同 `ModelAsset.legacyCacheKeys` 一并删除即可。
 */
export async function migrateLegacyKeys(
  asset: ModelAsset,
  cache: CacheLike,
): Promise<boolean> {
  const legacyKeys = asset.legacyCacheKeys;
  if (!legacyKeys || legacyKeys.length === 0) return false;

  const target = modelCacheKey(asset);
  let migrated = false;

  for (const legacyKey of legacyKeys) {
    const hit = await cache.match(legacyKey);
    if (!hit) continue;

    // 新键已有内容时不覆盖：它要么就是同一份字节，要么是更可信的一份。
    if (!(await cache.match(target))) {
      await cache.put(target, new Response(await hit.arrayBuffer()));
    }
    await cache.delete(legacyKey);
    migrated = true;
  }

  return migrated;
}
