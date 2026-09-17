/**
 * @file 构建产物的守卫规则——纯逻辑，供 `scripts/check-dist-assets.ts`（真正
 * 遍历 `dist` 目录的那部分）复用，也方便脱离真实构建产物单测。
 *
 * 两条规则都是本插件系列真实撞过的坑，不是凭空加的检查：
 * - Cloudflare Workers 单个静态资源 25 MiB 上限——`packages/model-core/src/
 *   ort/runtime-paths.ts` 顶部注释记录过 jsep 的 wasm 有 26.8 MB，超限会让
 *   部署直接失败。
 * - `jsep` 制品本身也不该出现：Task 27 复审发现，`face.worker.ts` 曾经因为
 *   从包根导入 `onnxruntime-web`（而不是 `onnxruntime-web/wasm`）而意外把
 *   jsep 带进产物——文档和类型（`ArtifactSet` 不含 jsep 字段）都拦不住这个
 *   错误，只有真的扫一遍构建产物才拦得住。文件名判断用不区分大小写的
 *   包含匹配，不依赖具体的哈希后缀。
 */

export const MAX_ASSET_BYTES = 25 * 1024 * 1024; // Cloudflare Workers 单资源上限

export type DistAsset = { path: string; size: number };

export type AssetViolation = { file: string; reason: string };

const JSEP_PATTERN = /jsep/i;

// `public/_headers` 给这两个目录下的文件发 `immutable` 一年缓存。只有文件名带内容
// 哈希才安全——无哈希的文件一旦改了内容，已访问过的浏览器会一直用旧版本。
// `assets/` 是 Worker 子构建的产物目录（不走主构建的 `_studio/` 命名规则）。
export const IMMUTABLE_ASSET_PREFIXES = ["_studio/assets/", "assets/"] as const;
const HASHED_FILENAME_PATTERN = /-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/;

export function findAssetViolations(assets: readonly DistAsset[]): AssetViolation[] {
  const violations: AssetViolation[] = [];

  for (const asset of assets) {
    if (asset.size >= MAX_ASSET_BYTES) {
      violations.push({
        file: asset.path,
        reason: `${(asset.size / 1024 / 1024).toFixed(2)} MiB，超过 Cloudflare Workers 单个静态资源 25 MiB 上限`,
      });
    }
    if (JSEP_PATTERN.test(asset.path)) {
      violations.push({
        file: asset.path,
        reason: "文件名包含 jsep——本项目的 onnxruntime-web 用法不应产出这组制品，见文件头注释",
      });
    }
    if (
      IMMUTABLE_ASSET_PREFIXES.some((prefix) => asset.path.startsWith(prefix)) &&
      !HASHED_FILENAME_PATTERN.test(asset.path)
    ) {
      violations.push({
        file: asset.path,
        reason: `文件名缺少内容哈希，但所在目录按 immutable 长缓存下发，内容更新后浏览器会继续用旧版本`,
      });
    }
  }

  return violations;
}
