# Tasks: Pro 自动化与 Recipe 编排效率（021）

**Spec**: `specs/021-pro-automation-recipes/spec.md`  
**Plan**: `specs/021-pro-automation-recipes/plan.md`  
**Branch**: `021-pro-automation-recipes`  
**Status**: In Progress（`T001–T018` 自动化测试、构建与宿主机 Watch Folder E2E 已全部通过，待人工浏览器手测后升为 `Verified`）

---

## Phase 0 — 规格评审与决策定稿

- [x] **T001** 确认 `OQ-001`（Watch/Cron 免费边界）、`OQ-002`（纯本地目录 + 便携包同步 vs 云端同步）、`OQ-003`（Schema 驱动表单 + YAML 双向编辑 vs 自由画布），并将结论写回 `spec.md`。

## Phase 1 — 共享契约、离线 Pro 凭证与 Recipe 库

- [x] **T002** `packages/workflow-core`：在 `src/errors.ts` 新增 `pro_required`、`invalid_cron`、`recipe_limit_reached`、`automation_paused_untrusted`；在 `src/recipe-yaml.ts` 保持无 Zod 纯 YAML `stringifyRecipeYaml` 序列化（确保根包零污染）。
- [x] **T003** `apps/local-runtime/src/license/offline-verify.ts`：补充 `saveOfflineLicenseToken`、`clearOfflineLicense`、`resolveProVerifierConfig` 与 `assertProCapability`；编写 ES256 签名/验签/篡改拒绝单测（`offline-verify.test.ts`）。
- [x] **T004** `apps/local-runtime/src/recipes/store.ts`：实现 `RecipeStore`（`~/.dabang/recipes/` + `DABANG_RECIPES_DIR`、Free 3 条新增上限但放行更新与外部运行、`dabang.dev/recipe-pack/v1` 导出/导入与静态校验）及单测（`store.test.ts`）。

## Phase 2 — Watch Folder 与 Cron 自动化引擎

- [x] **T005** `apps/local-runtime/src/automation/cron.ts`：实现纯 TS 5 段 Cron 解析器、匹配器与 `getNextCronRuns`，编写边界用例（跨日/跨月/步长/周几/非法表达式）。
- [x] **T006** `apps/local-runtime/src/automation/state-ledger.ts` 与 `schema.ts`：实现自动化规则 Zod Schema 与 `~/.dabang/automation-state.json` 原子幂等账本。
- [x] **T007** `apps/local-runtime/src/automation/engine.ts`：实现 `AutomationEngine`（`fs.watch` + `settleMs` 落盘稳定检测 + 兜底轮询 + Cron 调度 + `dryRun` + `triggerNow` + Anti-Loop 排除 + `TrustStore` 自动暂停 + SSE 事件总线 + 优雅 `shutdown`）。
- [x] **T008** 自动化引擎专项测试（`automation.test.ts`）：覆盖防误触、输出目录防死循环、重启幂等不重跑、`dryRun` Free 可用与后台启用 Pro 门禁、未信任 Adapter 自动暂停。

## Phase 3 — Runtime API、CLI、MCP 与 Agent Skill 接入

- [x] **T009** `apps/local-runtime/src/server/app.ts`：接入 `/api/v1/license`、`/api/v1/recipes`（含 `export`/`import`）、`/api/v1/automations`（含 `dry-run`/`trigger`/`events` SSE），并将 `RecipeStore` 接入 `POST /api/v1/jobs` 与 `POST /api/v1/recipes/validate`。
- [x] **T010** `apps/local-runtime/src/cli.ts`、`config.ts` 与根 `package.json`：实现 `recipes`、`watch`、`automations`、`license` 子命令；在 `serve` 中托管 `AutomationEngine`。
- [x] **T011** `apps/local-runtime/src/mcp/registry-bridge.ts` 与 `skills/dabang-local/`：新增 `dabang_list_recipes` / `dabang_save_recipe` MCP 工具，更新 `SKILL.md` 与端到端 `pro-automation-api.test.ts`。

## Phase 4 — Studio 可视化编排器与自动化控制台

- [x] **T012** `apps/studio/lib/runtime-client.ts` 与 `apps/studio/lib/workflows/messages.ts`：补齐 License / Recipes / Automations 客户端封装与 4 个新错误码的中英文文案（过 `describe-step.test.ts`）。
- [x] **T013** `apps/studio/routes/review/$jobId.tsx`：升级「保存到 Recipe 库」弹窗与 Free/Pro 提示，并过 `review/$jobId.test.tsx` 单测。
- [x] **T014** `apps/studio/routes/recipes/index.tsx`、`recipes/$recipeId.tsx` 与 `apps/studio/components/recipes/*`：实现懒加载 Recipe 库管理 + Schema 驱动可视化步骤编辑 + 实时 YAML 双向同步 + `<50ms` 诊断 + 单文件试跑调试面板。
- [x] **T015** `apps/studio/routes/automations.tsx`、`components/automations/AutomationsView.tsx` 与导航入口：实现懒加载自动化规则控制台（Watch Folder / Cron 规则配置、`Dry-run` 预览、历史触发记录、Pro 浏览器→本机一键同步按钮）与 `automations.test.tsx`。

## Phase 5 — 全量质量门禁与宿主机实测

- [x] **T016** 跑通复合 `tsc --build`、`bun studio:typecheck`、全量变更域 Vitest（30 files / 202 passed）、ESLint `--max-warnings=0`、Prettier 与 `bun studio:build`（根包增量仅 `+0.97 kB` gzip）。
- [x] **T017** Windows 宿主机实测：真实 `fs.watch` Watch Folder 拷入图片触发本机 `ImageMagick` Recipe → 自动生成 `/review/<jobId>` → 二次扫描 `noop` 幂等通过，已落盘 `specs/021-pro-automation-recipes/verification.md`。
- [x] **T018** 同步 `specs/021-pro-automation-recipes/spec.md` 与 `specs/README.md` 状态，并按分支契约提交。
