import type { ModelAsset } from "@repo/model-core";
import { ISNET_ASSET } from "@repo/plugin-background-remover/config";
import { YUNET_ASSET } from "@repo/plugin-image-mosaic/config";

/**
 * 全站模型清单。模型管理面板据此查询本机缓存。
 * 插件各自声明自己的资产，这里只做汇总——避免面板反过来成为插件的依赖。
 */
export const modelRegistry: readonly ModelAsset[] = [ISNET_ASSET, YUNET_ASSET];

export function totalCachedBytes(models: readonly { bytes: number }[]): number {
  return models.reduce((sum, model) => sum + model.bytes, 0);
}
