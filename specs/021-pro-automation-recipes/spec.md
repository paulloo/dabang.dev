# Feature Specification: Pro 自动化与 Recipe 编排效率（021）

**Feature Branch**: `021-pro-automation-recipes`  
**Created**: 2026-12-11  
**Status**: In Progress（`OQ-001~003` 已定稿全选 A，2026-12-11 获批进入实现阶段）  
**Depends on**: `017-pro-license`（ES256 离线签名凭证与 `offline-verify.ts`）、`020-workflow-harness-recipe`（Recipe v2 DAG、零代码 Adapter、JobManager、`/review/<jobId>`）、`docs/adr/004-ai-first-workflow-harness.md`  
**Followed by**: `022`（Tauri v2 桌面客户端：托盘、全局快捷键、右键菜单与原生文件夹拖拽）  
**Input**: 「按 ADR-004 确立的 Open-Core 商业化边界，在不限制免费核心 Harness 与任意自定义 Recipe 执行的前提下，交付 Pro 级持续自动化与编排效率闭环：已保存 Recipe / 预设库（本地存储 + 便携同步包）、Watch Folder 文件夹自动监听、Cron 定时增量调度、Studio Schema 驱动可视化 Recipe 编辑器与单文件调试器，以及 `017` ES256 离线 Pro 凭证在 Local Runtime 与 Studio 间的无缝打通。」

> 给实现者：先读 `docs/adr/004-ai-first-workflow-harness.md`、`apps/local-runtime/src/license/offline-verify.ts`、`apps/local-runtime/src/harness/registry.ts`、`apps/local-runtime/src/jobs/manager.ts` 与 `apps/studio/routes/review/$jobId.tsx`。  
> 测试命令 **`bun run test`**（不是 `bun test`）；在 `apps/studio` 内新增的、会被测试导入的代码一律使用相对路径，不用 `@/`。

---

## 1. 背景与商业化边界（严守 ADR-004）

`020-workflow-harness-recipe` 与随后扩充的 5 个内置离线零代码 Adapter（`pandoc`、`imagemagick`、`qpdf`、`tesseract`、`ocrmypdf`）及官方 Agent Skill 已经打通了「AI 编译 Recipe → 毫秒级静态校验 → 异步本地执行 → `/review/<jobId>` 验收」的主链路。

但在真实高频生产场景下，仍存在 4 个核心效率痛点——同时也是 ADR-004 定义的 **Pro 商业化承接点**：

1. **一次性运行难以沉淀复用**：在 `/review/<jobId>` 调好参数或让 AI 编出一份满意的 `recipe.yaml` 后，目前只能导出 JSON 散落硬盘，缺少统一的「已保存 Recipe & 参数预设库」、搜索/分类、版本备份与跨设备迁移能力。
2. **缺少无人值守的文件夹自动处理（Watch Folder）**：创作者/电商/文档用户常有固定收件箱目录（如 `raw-videos/`、`scans-inbox/`、`product-photos/`），每次丢入新文件仍需手动触发 CLI 或点界面。
3. **缺少周期性增量批处理（Cron Schedule）**：例如每日晚间汇总当天新增会议录音/文档并输出离线摘要，缺少幂等增量调度与失败重试记录。
4. **修改与调试 Recipe 仍偏纯手写 YAML**：虽然 AI 写 YAML 很强，但人类在 Studio 里想快速克隆一条 Recipe、按 Adapter 的 `optionsSchema` 增删步骤/改默认值并拿单文件试跑看每步中间产物时，尚无可视化编排与调试界面。

### Open-Core vs Pro 权益矩阵（不可违背）

| 能力模块                                                                  | Open-Core（MIT 永久免费）                          | Pro（`017` ES256 离线授权）                                        |
| :------------------------------------------------------------------------ | :------------------------------------------------- | :----------------------------------------------------------------- |
| 运行内置模板 & 任意外部/AI 生成的 Recipe v2（CLI / MCP / Skill / Studio） | ✅ 永久无限免费                                    | ✅                                                                 |
| 零代码 `adapter.yaml` 加载、静态校验与 SHA-256 信任门禁                   | ✅ 永久无限免费                                    | ✅                                                                 |
| `/review/<jobId>` 交互验收、字幕/文档微调与局部重跑                       | ✅ 永久无限免费                                    | ✅                                                                 |
| **已保存 Recipe 库（`~/.dabang/recipes/`）**                              | 最多保存 **3 条**（含从 `/review` 一键保存）       | ✅ **无限量** + 标签/克隆 + 便携同步包导出/导入                    |
| **Watch Folder 文件夹监听**                                               | `dry-run` 规则预览（验证 glob 匹配与将触发的步骤） | ✅ **持续后台守护自动执行**（无限规则 + 防抖/落盘稳定 + 幂等账本） |
| **Cron 定时增量调度**                                                     | `dry-run` 下次触发时间与增量文件预览               | ✅ **后台定时自动调度** + 历史运行日志与失败重试                   |
| **Studio `/recipes` 可视化编排与单文件调试**                              | 只读查看拓扑图、YAML 与运行任意 Recipe             | ✅ **Schema 驱动可视化增删步骤/改参/克隆保存 + 单文件步级调试**    |

---

## 2. 用户场景与验收标准

### US1 — 从 `/review/<jobId>` 一键保存至 Recipe 库并 0-Token 复跑（P0）

**场景**：用户通过 Agent Skill 或 Studio 跑通一条视频翻译烧录或图片批量处理任务，在 `/review/<jobId>` 验收满意后，点击「保存到 Recipe 库」，起名 `douyin-bilingual-burn` 并带上调好的参数默认值。之后无论在 Studio、CLI（`dabang-local run douyin-bilingual-burn --dir ...`）还是 MCP（`dabang_run_recipe({ recipe: "douyin-bilingual-burn", ... })`），均可直接按 ID 调用，零 Token、确定性复跑。

**验收标准**：

- **Given** Local Runtime 已启动，用户已保存 0 条 Recipe；
- **When** 调用 `POST /api/v1/recipes` 或在 `/review/<jobId>` 点击「保存到 Recipe 库」；
- **Then** 后端先跑 `<50ms` 静态校验，通过后原子写入 `~/.dabang/recipes/<id>.recipe.yaml`（含 `metadata` 如标签、创建时间、来源 `jobId`），并立即可在 `dabang-local recipes list`、`GET /api/v1/recipes` 与 `dabang_list_recipes` MCP 工具中查到。
- **Given** 当前为 Free 模式且已保存满 3 条 Recipe；
- **When** 尝试保存第 4 条新 Recipe（非更新已有 ID）；
- **Then** 返回 HTTP `402` / 结构化错误码 `pro_required`（含清晰升级引导），**但更新已有 3 条或删除后新增、以及运行任意本地路径的 `.recipe.yaml` 文件一律不受限制**。
- **Given** 当前持有有效 Pro 离线 ES256 凭证；
- **When** 保存第 4+ 条 Recipe，或执行 `dabang-local recipes export pack.dabang-recipes.json` / `import`；
- **Then** 全部放行，导出的便携包可在另一台机器无损导入并校验合法性。

### US2 — Watch Folder 文件夹自动监听与防死循环（P0，Pro）

**场景**：用户将 `~/Videos/inbox` 绑定到 `video-subtitles-translate-burn`（或自定义 Recipe），拖入一个 1.2 GB 视频文件；拷贝完成后（文件体积稳定 1.5s），守护进程自动触发一次隔离输出任务，完成后在 Studio `/automations` 显示历史记录与 `/review/<jobId>` 链接，且绝不因输出目录的新文件引发无限循环。

**验收标准**：

- **Given** 有效 Pro 凭证，用户创建一条 Watch 规则监听允许目录 `--dir` 内的 `inbox/`（`glob: "*.mp4"`, `settleMs: 1500`）；
- **When** 一个新 `.mp4` 文件分片写入并在 `settleMs` 后停止变化；
- **Then** 仅触发 **1 次**标准 Job，输出写入 `dabang-output/<jobId>/`，并在 `~/.dabang/automation-state.json` 记录该文件的幂等指纹（`relPath + size + mtimeMs`）。
- **When** 输出目录 `dabang-output/<jobId>/` 产生新的 `.subtitled.mp4`、或系统生成 `.tmp`/`.part`/`.crdownload` 临时文件、或守护进程重启后再次扫描同一未修改源文件；
- **Then** **零重复触发、零递归死循环**。
- **When** Watch 规则尝试监听 `--dir` 白名单之外的路径；
- **Then** 被 `WorkspaceGuard` 立即拒绝（`path_outside_workspace`）。
- **When** 当前为 Free 模式并尝试启用后台监听；
- **Then** 允许运行 `dry-run`（展示当前命中的文件清单与预计步骤），但启用持续守护返回 `pro_required`。

### US3 — Cron 定时增量调度（P1，Pro）

**场景**：用户配置每天 `21:00`（`0 21 * * *`）对 `docs/daily-notes/` 下所有新增 `.docx` / `.html` 自动执行 `docs-to-markdown-digest`，只处理自上次成功以来新增或修改的文件。

**验收标准**：

- **Given** 一条启用中的 Schedule 规则（标准 5 段 Cron 表达式 + 工作区目录 + glob + Recipe ID）；
- **When** 到达调度时间点；
- **Then** 调度器展开 glob，过滤掉 `automation-state.json` 中指纹未变的已处理文件；若增量文件为空，记一条 `noop` 轻日志且不创建空 Job；若有新文件，批量创建标准 Job 并写入执行历史（含 `jobId`、`reviewUrl`、状态与耗时）。
- **When** Cron 表达式非法；
- **Then** 保存/校验阶段即时报错（`invalid_cron`），并展示人类可读提示；校验合法时返回未来 3 次预计触发时间（`nextRuns`）。

### US4 — Studio Schema 驱动的可视化 Recipe 编辑器与单文件调试（P1）

**场景**：用户在 Studio 打开 `/recipes`，可浏览全部内置模板、示范 Recipe 与已保存 Recipe；点进任意一条可直观查看 DAG 步骤拓扑与每步引擎状态；Pro 用户可点击「克隆并编辑」，在可视化表单中添加步骤、选定上游输入（`$input` 或 `$steps.<prev>.output`）、按 Adapter 的 `optionsSchema` 填写参数（自动与 YAML 面板双向同步），点击「试跑单文件」直接观察每步耗时与中间产物并一键保存。

**验收标准**：

- **Given** Studio 处于 Local Runtime 模式；
- **When** 打开 `/recipes` 并点选一条多步 DAG Recipe；
- **Then** 页面渲染清晰的步骤流（显示每步 ID、Adapter 可用状态、数据 `Kind` 徽标与连线依赖），右侧实时调用 `POST /api/v1/recipes/validate` 展示 0 错误或字段级红框诊断。
- **When** Pro 用户在编辑器修改某步参数或新增步骤（例如在 `pandoc.to-markdown` 后追加 `llm.summarize-transcript`）；
- **Then** 表单与 YAML 文本双向同步，静态校验在 `< 100ms` 内刷新；点击「试跑单文件」后展示单文件各步实时日志、中间产物预览与 `/review/<jobId>` 跳转。
- **When** Free 用户打开编辑器；
- **Then** 可完整只读查看拓扑与 YAML、运行任意 Recipe，但在尝试保存编辑结果（超出免费额度或进入高级编辑保存）时给出清晰的 Pro 说明与激活入口。

### US5 — Pro 离线 ES256 凭证在 Local Runtime 与 Studio 间打通（P0）

**场景**：用户在 `app.dabang.dev` 或本地 Studio 激活了 017 Pro 许可，一键同步到本机 Local Runtime（写入 `~/.dabang/license.json`），或在无头服务器 / Docker 中通过 `dabang-local license activate --token <jws>` 离线导入；随后所有 CLI、MCP 与守护进程在断网状态下依然准确识别 `tier: "pro"`。

**验收标准**：

- **Given** 合法 ES256 签名的 017 Pro Token（由 `apps/studio` 现有 `PRO_SIGNING_JWK` 对应公钥验签）；
- **When** 调用 `dabang-local license import --token <jws>` 或在 Studio 点击「同步到本机 Runtime」(`POST /api/v1/license`)；
- **Then** Local Runtime 离线验签通过后原子写入 `~/.dabang/license.json`（权限 `0600`），`GET /api/v1/license` 与 `dabang-local license status --json` 均返回 `{ tier: "pro", mode, instanceId }`，全程零外部网络请求。
- **When** 传入伪造、篡改或模式不匹配的 Token；
- **Then** 拒绝写入并返回 `invalid_token`。

---

## 3. 功能需求（Functional Requirements）

### 3.1 Recipe 库与便携同步包

- **FR-001**：`apps/local-runtime` 新增 `RecipeStore`，默认目录为 `~/.dabang/recipes/`（支持环境变量 `DABANG_RECIPES_DIR` 覆盖，便于用户指向 iCloud / OneDrive / Git 目录自行同步）。
- **FR-002**：每条保存的 Recipe 以标准可读 `<id>.recipe.yaml` 落盘，配套轻量元数据索引（`recipes-index.json`：`tags`, `updatedAt`, `sourceJobId`, `description`）。
- **FR-003**：`resolveRecipeInput`（CLI、HTTP `/api/v1/jobs`、MCP `dabang_run_recipe`）统一按优先级查找：`Builtin Templates` → `RecipeStore (<id>)` → `磁盘文件路径`。
- **FR-004**：提供便携导出/导入格式 `dabang.dev/recipe-pack/v1`（`.json`，含多条 Recipe YAML + 标签元数据 + SHA-256 校验和），导入时对每条 Recipe 执行静态校验并支持 `skip` / `overwrite` 冲突策略。
- **FR-005**：Free 模式上限 `FREE_SAVED_RECIPE_LIMIT = 3`（仅限制**新增第 4+ 条持久化保存**，不限制运行外部文件、不限制更新/删除已有 3 条）。

### 3.2 Watch Folder 与 Cron 自动化引擎

- **FR-006**：新增声明式自动化配置 `automations.json`（位于 `~/.dabang/automations.json`，Zod 严格校验），支持两类触发器：
  - `watch`：`{ type: "watch", rootId, relDir, glob, recursive, debounceMs, settleMs }`
  - `schedule`：`{ type: "schedule", cron, timezone, rootId, relDir, glob, recursive }`
- **FR-007**：实现纯 TypeScript 5 段 Cron 解析与下次触发计算器（`packages/workflow-core` 或 `apps/local-runtime/src/automation/cron.ts`），零原生/第三方重依赖，支持 `*`, `*/n`, `a-b`, `a,b,c` 及标准周几 `0-6`。
- **FR-008**：Watch 引擎实现**文件稳定检测（Settle Guard）**：收到变更事件后延迟 `settleMs`（默认 `1500ms`）轮询两次 `stat` 确认 `size` 与 `mtimeMs` 稳定，且忽略常见临时后缀（`.tmp`, `.part`, `.crdownload`, `.download`, `~$*`）以及 `dabang-output/**`、`.dabang/**` 路径。
- **FR-009**：实现持久化幂等状态账本 `~/.dabang/automation-state.json`：按 `automationId + relPath` 记录上次成功处理的 `size + mtimeMs + lastJobId + processedAt`，防止重启重复跑、防止 Cron 反复处理旧文件、防止输出触发死循环。
- **FR-010**：所有自动化触发的任务**必须**遵循 `020` 安全铁律：
  - 经过 `WorkspaceGuard` 校验；
  - 经过 `TrustStore` 校验（若绑定了未信任或 SHA-256 已篡改的 Adapter，自动暂停该规则并记录 `adapter_untrusted` / `adapter_hash_mismatch` 告警，绝不静默执行）；
  - 默认严格输出到隔离目录 `dabang-output/<jobId>/`，禁止自动规则默认使用 `in-place` 覆盖原文件。
- **FR-011**：提供统一 HTTP API、SSE 事件与 CLI：
  - HTTP：`GET/POST/PUT/DELETE /api/v1/recipes`、`POST /api/v1/recipes/export`、`POST /api/v1/recipes/import`；
  - HTTP：`GET/POST/PUT/DELETE /api/v1/automations`、`POST /api/v1/automations/:id/dry-run`、`POST /api/v1/automations/:id/trigger`、`GET /api/v1/automations/events`（SSE）；
  - HTTP：`GET/POST/DELETE /api/v1/license`；
  - CLI：`dabang-local recipes [list|show|save|delete|export|import]`、`dabang-local watch <recipe> --dir <path> [--input <glob>] [--dry-run]`、`dabang-local automations [list|enable|disable|dry-run]`、`dabang-local license [status|import|clear]`；
  - MCP：新增 `dabang_list_recipes`、`dabang_save_recipe`（支持免费额度内由 Agent 帮用户保存复用 Recipe）。

### 3.3 Studio 编排与自动化 UI（`apps/studio`）

- **FR-012**：新增懒加载路由 `/recipes`（Recipe 库列表 + 标签筛选 + 导入/导出便携包 + 新建/克隆）与 `/recipes/$recipeId`（Schema 驱动可视化 DAG 编排器 + 实时 YAML 双向编辑 + `<50ms` 校验诊断 + 单文件试跑调试面板）。
- **FR-013**：新增懒加载路由 `/automations`（Watch Folder 与 Cron 规则管理、实时运行日志流、`Dry-run` 命中预览、开关启停与跳转 `/review/<jobId>`）。
- **FR-014**：升级 `/review/<jobId>`：将「导出 Recipe JSON」升级/补充为「保存到 Recipe 库」模态框（支持命名、标签与默认参数冻结）。
- **FR-015**：所有新增路由按 `018` / `020` 约定懒加载拆分，`app.dabang.dev` 浏览器模式下以清晰说明卡片（`NativeOnlyBanner`）优雅降级，不拖大首屏根包；所有新增文案与错误码完整覆盖 `en` + `zh`。

---

## 4. 非功能需求（NFR）

- **NFR-001（零首屏膨胀）**：`apps/studio` 根入口 bundle 增量 `< 5 KB` gzip；`/recipes` 与 `/automations` 独立 chunk 懒加载，不引入 CodeMirror / Monaco / ReactFlow 等百 KB 级重依赖（使用轻量结构化表单 + 原生等宽 `<textarea>` + 语法行号/诊断高亮即可）。
- **NFR-002（防死循环与资源上限）**：Watch/Cron 调度器内置全局并发槽（复用 `JobManager` 并发限制，默认 1，可配 `--concurrency`）与单规则最小冷却间隔（默认 `2000ms`），避免批量拷入 1000 个文件时打爆本机 CPU/内存。
- **NFR-003（离线 Pro 验签一致）**：Local Runtime 内置与 `apps/studio` 完全一致的 `017` ES256 公钥列表（支持通过环境变量 `DABANG_PRO_PUBLIC_KEYS` 注入测试公钥），断网 100% 可验证，无任何隐藏联网心跳。
- **NFR-004（跨平台文件监听可靠）**：兼容 Windows / macOS / Linux（使用 Node/Bun `fs.watch` + 轻量定期兜底轮询，防止 Windows 网络盘或 Linux inotify 遗漏事件），并在退出信号（`SIGINT`/`SIGTERM`）时彻底释放所有 watcher 句柄与 timer。

---

## 5. 已定稿设计决策（2026-12-11 确认）

- **OQ-001（已定稿：方案 A）**：Free 用户可无限次 `dry-run` 预览命中文件与步骤；**持续后台自动触发（Watch / Cron）全部归 Pro**；已保存 Recipe 库 Free 免费送 **3 条**（更新/删除与外部路径运行永不设限）。
- **OQ-002（已定稿：方案 A）**：**纯本地优先同步**——支持 `DABANG_RECIPES_DIR` 指向 iCloud / OneDrive / Git 目录 + 一键导出/导入 `dabang.dev/recipe-pack/v1`（`.dabang-recipes.json`）便携包，零账号、零云端上传。
- **OQ-003（已定稿：方案 A）**：Studio `/recipes/$recipeId` 采用 **Schema 驱动的步骤卡片流 + 参数表单 + 实时 YAML 双向同步 + 单文件步级试跑**，零重型画布/代码编辑器依赖，与 AI 生成的 YAML 100% 同构。
