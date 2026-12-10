# Implementation Plan: Pro 自动化与 Recipe 编排效率（021）

**Spec**: `specs/021-pro-automation-recipes/spec.md`  
**ADR**: `docs/adr/004-ai-first-workflow-harness.md`  
**Created**: 2026-12-11  
**Tech Stack**: Bun 1.3+, TypeScript 6.0 (repo), Hono, Zod 4, `yaml`, Node/Bun `fs.watch`, React 19 + TanStack Router (`apps/studio`), Vitest 4

---

## 1. 架构总览

本计划在 `020` Harness 底座之上，增加 **4 个内聚子系统**（全部复用现有 `WorkspaceGuard`、`TrustStore`、`JobManager` 与 `offline-verify.ts`，零外部重依赖）：

```text
  Human (Local Studio / CLI)                      AI Agent (Skill / MCP)
    ├─ /recipes & /recipes/$id (Visual Editor)      ├─ dabang_list_recipes
    ├─ /automations (Watch + Cron + Logs)           ├─ dabang_save_recipe
    ├─ /review/$jobId ("Save to Recipe Library")    └─ dabang_run_recipe("<saved-id>")
    └─ CLI: recipes / watch / automations / license
                    │                                       │
                    ▼                                       ▼
  ┌──────────────────────────────────────────────────────────────────────────────┐
  │                       apps/local-runtime (Hono + CLI)                        │
  │  ┌─ LicenseGate (offline-verify.ts, ~/.dabang/license.json, ES256)           │
  │  ├─ RecipeStore (~/.dabang/recipes/*.recipe.yaml + portable pack v1)         │
  │  ├─ AutomationEngine                                                         │
  │  │   ├─ AutomationStore (~/.dabang/automations.json)                         │
  │  │   ├─ AutomationStateLedger (~/.dabang/automation-state.json, 幂等指纹)    │
  │  │   ├─ WatchFolderRunner (fs.watch + settleMs + anti-loop + fallback poll)  │
  │  │   └─ CronScheduler (5-field pure-TS cron parser + incremental scan)       │
  │  └─ JobManager (shared concurrency queue, isolated dabang-output/<jobId>/)   │
  └──────────────────────────────────────────────────────────────────────────────┘
```

### 关键安全与稳定性不变量

1. **防递归死循环（Anti-Loop）**：Watch 与 Cron 扫描器强制排除 `dabang-output/**`、`.dabang/**`、`node_modules/**`、`.git/**` 与临时下载后缀（`.tmp`, `.part`, `.crdownload`, `.download`, `~$*`），且所有自动化产出恒写入隔离输出目录。
2. **文件落盘稳定门禁（Settle Guard）**：Watch 触发事件后等待 `settleMs`（默认 `1500ms`）并二次比对 `(size, mtimeMs)`；仍在增长中的文件延迟重试，绝不拿半截 MP4/PDF 喂给 FFmpeg/OCRmyPDF。
3. **幂等账本（Idempotent Ledger）**：`automation-state.json` 记录 `ruleId -> relPath -> { size, mtimeMs, lastJobId, processedAt }`；仅当文件新增或 `(size, mtimeMs)` 变化时才重新入队。
4. **信任与边界优先于自动化**：规则每次触发前必须重新过 `WorkspaceGuard` + `validateRecipeWithHarness`（含 `TrustStore` SHA-256 校验）；若某非内置 Adapter 被修改导致 `adapter_hash_mismatch`，规则自动暂停并推送告警事件，绝不绕过信任审批。
5. **浏览器零膨胀**：`apps/studio` 根包不引入任何重型代码/画布编辑器库；`/recipes`、`/recipes/$recipeId`、`/automations` 均作为 TanStack Router 独立懒加载路由分包。

---

## 2. 分模块详细设计

### 2.1 `packages/workflow-core`（共享契约与错误码）

- `src/errors.ts`：新增错误码 `pro_required`、`invalid_cron`、`recipe_limit_reached`、`automation_paused_untrusted`。
- `src/recipe-yaml.ts`：补充 `stringifyRecipeYaml(recipe: RecipeV2): string`（与 `parseRecipeText` 对称，供 `RecipeStore` 落盘与 Studio 编辑器表单↔YAML 双向同步使用；依然位于独立子入口 `@repo/workflow-core/recipe-yaml`，保持浏览器根包零增量）。

### 2.2 `apps/local-runtime/src/license/`（Pro 离线凭证打通）

- 扩展 `offline-verify.ts`：
  - 新增 `saveOfflineLicenseToken(homeDir, token, publicKeys, expectedMode)`（离线 ES256 验签通过后原子写入 `~/.dabang/license.json`，权限 `0600`）与 `clearOfflineLicense(homeDir)`；
  - 从共享常量/环境变量 `DABANG_PRO_PUBLIC_KEYS` 加载公钥，与 `apps/studio/lib/pro/pro-config.ts` 的 `017` 公钥保持同源；
  - 新增轻量权限判定函数 `assertProCapability(license, feature)`，清晰隔离 Free 额度（`FREE_SAVED_RECIPE_LIMIT = 3`）与 Pro 能力（`unlimited_recipes`, `recipe_pack_sync`, `watch_folder`, `cron_schedule`）。

### 2.3 `apps/local-runtime/src/recipes/`（Saved Recipe 库与便携包）

- `store.ts`：`RecipeStore` 类
  - 目录解析：`process.env.DABANG_RECIPES_DIR || path.join(homeDir, "recipes")`；
  - `list()` / `get(id)` / `save(recipe, meta, licenseStatus)` / `delete(id)`；
  - 每次 `save()` 必先校验 ID 合法性（`^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$`）与 Recipe v2 Schema，并做 Free 额度检查（仅当 `id` 不存在且当前数量 >= 3 且 `tier !== "pro"` 时抛出 `pro_required`）；
  - `exportPack(ids?)` / `importPack(pack, strategy, catalog, licenseStatus)`：实现 `dabang.dev/recipe-pack/v1` 便携包导入导出（含 SHA-256 校验和与逐条静态校验）。
- 统一 `resolveRecipeInput`：在 `cli.ts`、`server/app.ts`、`mcp/registry-bridge.ts` 接入 `RecipeStore` 查找，使已保存 Recipe ID 在 CLI / Studio / MCP 全链路一等可用。

### 2.4 `apps/local-runtime/src/automation/`（Watch Folder + Cron 调度引擎）

- `cron.ts`：纯 TS 5 段 Cron 解析器
  - `parseCronExpression(expr)`（校验合法性，非法抛 `invalid_cron`）
  - `matchesCronDate(parsed, date)`
  - `getNextCronRuns(expr, count = 3, from = new Date())`
- `schema.ts`：Zod 定义 `automationRuleSchema`（`watch` / `schedule`）、`automationRunRecordSchema`、`automationStateSchema`。
- `state-ledger.ts`：`AutomationStateLedger`（原子写入 `~/.dabang/automation-state.json`，记录已处理文件指纹与最近 100 条触发记录）。
- `engine.ts`：`AutomationEngine`
  - 托管已启用的 `watch`（`fs.watch` + `settleMs` 防抖稳定检测 + 30s 兜底增量扫描）与 `schedule`（每分钟整点 tick 对齐）；
  - `dryRun(ruleIdOrDraft)`：免费可用，不写账本、不创 Job，返回 `{ matchedFiles, newOrChangedFiles, skippedAlreadyProcessed, nextRuns, validation }`；
  - `triggerNow(ruleId)`：手动立即执行一次增量扫描；
  - 发布事件流（`rule-triggered`, `rule-noop`, `rule-paused`, `job-started`, `job-finished`）供 `GET /api/v1/automations/events` SSE 推送给 Studio；
  - 绑定 `shutdown()` 到进程 `SIGINT`/`SIGTERM`，确保测试与守护进程零句柄泄漏。

### 2.5 HTTP API、CLI 与 MCP 扩展

- `apps/local-runtime/src/server/app.ts`：
  - License：`GET /api/v1/license`、`POST /api/v1/license`、`DELETE /api/v1/license`；
  - Recipes：`GET /api/v1/recipes`、`GET /api/v1/recipes/:id`、`POST /api/v1/recipes`、`DELETE /api/v1/recipes/:id`、`POST /api/v1/recipes/export`、`POST /api/v1/recipes/import`；
  - Automations：`GET /api/v1/automations`、`POST /api/v1/automations`、`PUT /api/v1/automations/:id`、`DELETE /api/v1/automations/:id`、`POST /api/v1/automations/:id/dry-run`、`POST /api/v1/automations/:id/trigger`、`GET /api/v1/automations/events`。
- `apps/local-runtime/src/cli.ts` & `config.ts`：
  - 新增 `recipes`、`watch`、`automations`、`license` 四个子命令，并在 `serve` 启动时若为 Pro 自动拉起 `AutomationEngine`；
  - 根 `package.json` 新增 `local:recipes`、`local:watch`、`local:license` 快捷脚本。
- `apps/local-runtime/src/mcp/registry-bridge.ts`：
  - 新增 `dabang_list_recipes` 与 `dabang_save_recipe`，并更新 `skills/dabang-local/SKILL.md` 指引 Agent 优先复用用户已保存的 Recipe 库。

### 2.6 `apps/studio`（`/recipes`、`/automations` 与 `/review` 升级）

- `apps/studio/lib/runtime-client.ts`：补充 License、Recipes、Automations 客户端方法与类型。
- `apps/studio/lib/workflows/messages.ts`：补齐 `pro_required`、`invalid_cron`、`recipe_limit_reached`、`automation_paused_untrusted` 的 `en` / `zh` 文案。
- `apps/studio/routes/review/$jobId.tsx`：升级「保存为可复用 Recipe」弹窗（调用 `POST /api/v1/recipes`，满 3 条遇 `pro_required` 时平滑展示 Pro 升级入口）。
- `apps/studio/routes/recipes/index.tsx` 与 `apps/studio/routes/recipes/$recipeId.tsx`（独立懒加载 chunk）：
  - 组件拆分至 `apps/studio/components/recipes/{RecipeTopologyList,StepOptionsForm,RecipeYamlPane,DebugRunDrawer}.tsx`；
  - 表单根据 `GET /api/v1/adapters` 返回的 capability `optionsSchema` 自动渲染输入控件，并与 YAML 双向同步 + 实时 `POST /api/v1/recipes/validate` 标红诊断；
  - 支持单文件试跑（复用既有 `POST /api/v1/jobs` + SSE 进度日志）并一键跳 `/review/<jobId>`。
- `apps/studio/routes/automations.tsx`（独立懒加载 chunk）：
  - Watch Folder / Cron 规则卡片、创建/编辑抽屉、一键 `Dry-run` 预览命中文件、实时 SSE 触发记录与 `/review/<jobId>` 跳转；
  - 若当前为 Free，展示清晰的 `Dry-run` 体验与 Pro 同步/激活入口（复用 `useProLicense()`，若浏览器已激活 Pro 则提供「一键同步至本机 Runtime」按钮！）。

---

## 3. 分阶段实施顺序与验收门禁

1. **Phase 1（共享契约 + 离线 License + RecipeStore）**：先落地 `workflow-core` 错误码与 YAML 序列化、`offline-verify` 写入/校验、`RecipeStore` 与便携包 + 全套单测。
2. **Phase 2（AutomationEngine：Cron + Watch Folder + 防死循环账本）**：实现纯 TS Cron、Settle Guard、幂等账本与防死循环测试（模拟分片写入、输出目录排除、重启幂等、未信任 Adapter 自动暂停）。
3. **Phase 3（Runtime HTTP / CLI / MCP / Skill 集成）**：打通全部 API、SSE、CLI 子命令（`recipes`/`watch`/`automations`/`license`）与 MCP 工具，端到端单测覆盖。
4. **Phase 4（Studio `/recipes`、`/automations` 与 `/review` 升级）**：构建轻量 Schema 驱动编排器、自动化控制台与 Pro 一键同步，跑通 Vitest、ESLint、TypeScript 复合编译与 `bun studio:build` 根包体积检查。
5. **Phase 5（宿主机实测与收口）**：在 Windows 宿主机实测真实 Watch Folder 丢入图片/文档自动触发 + `/review/<jobId>` 保存 Recipe + Studio 浏览器验证，输出 `verification.md`。
