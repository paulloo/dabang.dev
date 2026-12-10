# Verification Record: Pro 自动化与 Recipe 编排效率（021）

**Spec**: `specs/021-pro-automation-recipes/spec.md`  
**Plan**: `specs/021-pro-automation-recipes/plan.md`  
**Branch**: `021-pro-automation-recipes`  
**Date**: 2026-12-11  
**Environment**: Windows 11 (`win32/x64`), Bun 1.4.5, Vitest 4.0.18, ImageMagick 7.1.2-13, Pandoc 2.12

---

## 1. 自动化测试与静态门禁

| 检查项                             | 命令                                                                                                                                                                                                                                                | 结果                                 | 备注                                                                                                                                                                                                                  |
| :--------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 复合 TypeScript 检查               | `bunx tsc --build packages/workflow-core packages/local-engines apps/local-runtime` & `bun studio:typecheck`                                                                                                                                        | ✅ 0 errors                          | 含 `@repo/workflow-core/recipe-yaml` 纯 YAML 无 Zod 序列化                                                                                                                                                            |
| 变更域全量单测                     | `bun run test -- packages/workflow-core packages/local-engines apps/local-runtime apps/studio/routes/automations.test.tsx apps/studio/routes/review/ apps/studio/lib/workflows/describe-step.test.ts apps/studio/lib/plugin-registry.test.ts --run` | ✅ 30 files / 202 passed (1 skipped) | 覆盖离线 ES256 验签写入/拒绝、Free 3 条上限 vs Pro 无限保存、便携包 SHA-256 校验、5 段 Cron、Settle Guard/防死循环/跨重启幂等账本、未信任 Adapter 自动暂停、HTTP + MCP + Studio `/automations` 与 `/review`           |
| ESLint（全部变更代码文件）         | `bunx eslint --max-warnings=0 --report-unused-disable-directives <touched files>`                                                                                                                                                                   | ✅ 0 errors, 0 warnings              | —                                                                                                                                                                                                                     |
| Prettier（全部变更文件）           | `bunx prettier --check --ignore-unknown <touched files>`                                                                                                                                                                                            | ✅ Passed                            | —                                                                                                                                                                                                                     |
| Studio 生产构建 & NFR-001 根包检查 | `bun studio:build`                                                                                                                                                                                                                                  | ✅ Passed（289 个产物资产）          | 根入口 `index-*.js`：`134.11 kB → 135.08 kB` gzip（**仅 `+0.97 kB` gzip**，远低于 NFR-001 `< 5 KB` 上限）；`/automations`（`3.99 kB` gzip）与 `/recipes/$recipeId`（`36.55 kB` gzip，含懒加载 YAML 引擎）完全独立分包 |

---

## 2. Windows 宿主机真实 Watch Folder 端到端实测

- **场景**：隔离临时工作区 `ws/inbox/` + 临时 `homeDir` + 离线签发真实 P-256 ES256 Pro Token + 本机真实 `ImageMagick 7.1.2-13`。
- **实测链路**：
  1. `POST /api/v1/license` 离线验证并写入 `~/.dabang/license.json`（`200 OK`）；
  2. `POST /api/v1/recipes` 静态校验并保存 `skills/dabang-local/examples/image-batch-webp-watermark.recipe.yaml`（`201 Created`）；
  3. `POST /api/v1/automations` 创建并启用 Watch Folder 规则监听 `inbox/*.png`（`settleMs: 200`）；
  4. 启动真实 `fs.watch` 后由宿主机 `magick.exe` 向 `inbox/` 写入 `dropped-shot.png`；
  5. 监听引擎检测到落盘稳定后自动触发 `job_18baad08db1a`，调用本机 `ImageMagick` 产出 `dropped-shot.convert.webp`（`518 B`, `image/webp`）与 `dropped-shot.watermark.png`（`3,174 B`, `image/png`），返回 `reviewUrl: "http://127.0.0.1:4173/review/job_18baad08db1a"`；
  6. 再次扫描同一未修改文件返回 `secondPassStatus: "noop"`，且 `dabang-output/` 产出未引发任何二次循环触发。

---

## 3. 待人工补测项（升为 `Verified` 前）

- [ ] 启动 `bun run local:dev -- --dir <workspace>`，在浏览器实测 `/recipes` → `/recipes/$id` 表单/YAML 双向编辑 + 单文件试跑，以及 `/automations` 一键同步浏览器 Pro 凭证与真实拖拽文件触发验收。
