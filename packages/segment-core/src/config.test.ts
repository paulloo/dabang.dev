import { MODEL_CACHE_NAME } from "@repo/model-core";
import { describe, expect, it } from "vitest";
import { ISNET_ASSET } from "./config";

/**
 * @file 冻结历史，不是配置。
 *
 * 下面两个字面量描述的是**过去的版本已经写进用户磁盘的东西**：0.1.0 用 Cache
 * `"dabang-models-v1"` 存模型，键就是下载 URL 本身。迁移逻辑靠它们把老记录搬到新的
 * id+sha256 键上（见 packages/model-core/src/migrate.ts）。
 *
 * 因此它们永远不能改——改名或「顺手清理」那条遗留 URL，不会有任何测试变红，但每个老用户
 * 的 176 MB ISNet 都会被判定为未下载，必须重下一遍。`packages/model-core` 的迁移测试
 * 用的是合成夹具，钉不住这两个具体值，所以在这里钉。
 */
describe("background-remover 的模型缓存身份", () => {
  it("Cache 桶名与 0.1.0 的 CACHE_NAME 逐字节相同", () => {
    expect(MODEL_CACHE_NAME).toBe("dabang-models-v1");
  });

  it("遗留缓存键与 0.1.0 的 MODEL_URL 逐字节相同", () => {
    expect(ISNET_ASSET.legacyCacheKeys).toEqual([
      "https://huggingface.co/x-Liola-x/isnet-general-use-onnx/resolve/main/isnet-general-use.onnx",
    ]);
  });
});
