#!/usr/bin/env bun
/**
 * @file 构建后置检查：跑在 `vite build` 之后，扫一遍 `dist`，拒绝任何超过
 * Cloudflare 25 MiB 上限或文件名含 jsep 的产物。规则本身在 `../lib/
 * check-dist-assets.ts` 里单测，这个文件只负责真正走一遍文件系统。
 *
 * 失败时以非零状态码退出，让 `bun run build`（package.json 里
 * `vite build && bun scripts/check-dist-assets.ts`）整体失败——不能让一次
 * 会破坏部署的构建产物悄悄通过。
 */
import { readdir, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { findAssetViolations, type DistAsset } from "../lib/check-dist-assets";

const DIST_DIR = join(import.meta.dirname, "..", "dist");

async function collectAssets(dir: string, root: string): Promise<DistAsset[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const assets: DistAsset[] = [];

  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      assets.push(...(await collectAssets(fullPath, root)));
      continue;
    }
    const { size } = await stat(fullPath);
    assets.push({ path: relative(root, fullPath), size });
  }

  return assets;
}

async function main(): Promise<void> {
  const assets = await collectAssets(DIST_DIR, DIST_DIR);
  const violations = findAssetViolations(assets);

  if (violations.length === 0) {
    console.log(`[check-dist-assets] ${assets.length} 个产物文件，无 jsep / 超限 / 缺哈希的长缓存资源。`);
    return;
  }

  console.error("[check-dist-assets] 构建产物未通过检查：");
  for (const violation of violations) {
    console.error(`  - ${violation.file}: ${violation.reason}`);
  }
  process.exit(1);
}

main().catch((error: unknown) => {
  console.error("[check-dist-assets] 检查脚本本身出错：", error);
  process.exit(1);
});
