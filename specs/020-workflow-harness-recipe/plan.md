# Implementation Plan: AI-First Workflow Harness 与声明式 Recipe（020）

**Spec**: `specs/020-workflow-harness-recipe/spec.md`  
**ADR**: `docs/adr/004-ai-first-workflow-harness.md`  
**Created**: 2026-12-10  
**Tech Stack**: Bun 1.3+, TypeScript 6.0 (repo), Hono, Zod 4 (`z.toJSONSchema`), `yaml` (MIT, pure TS/JS), React 19 + TanStack Router (`apps/studio`), Vitest 4

---

## 1. 架构总览

本计划在 `019-local-runtime-mvp` 双轨架构之上，完成从「硬编码线性模板」到「**AI-First 声明式 DAG Harness + 零代码外部 Adapter + 交互验收闭环**」的架构升级：

```text
  Claude Code / Codex / Cursor / Orca                Human (Browser / Local Studio)
    │                                                  │
    ├─ skills/dabang-local/SKILL.md                    ├─ app.dabang.dev (Browser Mode, 018)
    ├─ CLI: validate / plan / run / trust              └─ localhost:4173/review/<jobId>
    └─ Async Batch MCP (stdio & /mcp HTTP)                    (Before/After, Subtitles, Rerun)
                │                                                      │
                ▼                                                      ▼
  ┌────────────────────────────────────────────────────────────────────────────────┐
  │                      apps/local-runtime (Open-Core MIT)                        │
  │  ┌─ Recipe Loader (YAML/JSON) ──► Static Validator + Planner (<50ms, 0-token)  │
  │  ├─ Trust Store (~/.dabang/trusted-adapters.json, SHA-256 pinned)              │
  │  ├─ WorkspaceGuard (realpath allowlist, isolated dabang-output/<jobId>/)       │
  │  ├─ JobManager (DAG runner, .dabang-job.json manifest, per-item rerun, SSE)    │
  │  └─ MCP Bridge (async dabang_run_recipe / job_status / validate / adapters)    │
  └───────────────────────────────────────┬────────────────────────────────────────┘
                                          │
                  ┌───────────────────────┴───────────────────────┐
                  ▼                                               ▼
  ┌───────────────────────────────────┐     ┌──────────────────────────────────────┐
  │      packages/workflow-core       │     │        packages/local-engines        │
  │  • Kind (+file-set, +json)        │     │  • Declarative Adapter Loader (.yaml)│
  │  • Open EngineId (string)         │     │  • Transports: cli / local-http /    │
  │  • Recipe v2 DAG Schema + v1 norm │     │                external-mcp          │
  │  • Static Validator (Diagnostics) │     │  • Local LLM Discovery (Ollama /     │
  │  • Topological DAG Runner         │     │    LM Studio / Strata) + HW Advisor  │
  └───────────────────────────────────┘     └──────────────────────────────────────┘
```

### 关键不变量（不可破坏）

1. **浏览器包零污染**：`packages/workflow-core` 的主入口与 `@repo/workflow-core/browser` 严禁导入 `node:*`、`bun:*` 或 YAML 文件 IO；YAML 解析函数放在独立纯函数入口 `@repo/workflow-core/recipe-yaml` 或 `apps/local-runtime` 中，避免拖大 `app.dabang.dev` 根包。
2. **`018` / `019` 向后兼容**：所有 `version: 1` 线性工作流与既有单能力 MCP 工具继续通过测试，v1 在内存自动归一化为等价 v2 DAG 执行。
3. **无 Shell 注入（No Shell）**：声明式 `cli` Adapter 与 `external-mcp` 启动一律经 `spawnSafe(executable, argv)`（底层 `Bun.spawn([...argv])`），模板插值严格按单元素展开、不做空格拆词，所有文件路径经 `WorkspaceGuard` 校验。
4. **未信任绝不执行**：`trust !== "builtin"` 的任何 Adapter 未登记在 `~/.dabang/trusted-adapters.json` 或文件内容 SHA-256 变更时，静态校验即拦截，绝不触达 `spawnSafe` 或 `fetch`。
5. **默认只读源目录**：输出恒落盘 `dabang-output/<jobId>/`，原文件不可被意外覆盖；仅当显式声明 `in-place` 且携带人工批准标志时放行。

---

## 2. 分包设计与核心模块

### 2.1 `packages/workflow-core`（Recipe v2 DAG 引擎与静态校验器）

#### 新增 / 改动文件

- `packages/workflow-core/src/kinds.ts`：新增 `"file-set"` 与 `"json"` `Kind` 及对应值类型 `FileSetValue`、`JsonValue`；支持多输入命名映射 `NamedInputMap = Record<string, AnyValue>`。
- `packages/workflow-core/src/capability.ts`：
  - 将 `EngineId` 放宽为 `string`（保留 `BUILTIN_ENGINE_IDS` 常量）；
  - `Capability` 增加可选 `inputs?: Record<string, Kind>`（兼容现有单输入 `input: Kind`），使 `ffmpeg.mux-subtitles` 等多输入节点可在一等契约中静态检查每个具名插槽的类型。
- `packages/workflow-core/src/errors.ts`：新增错误码 `dag_cycle`、`unknown_step_ref`、`kind_mismatch`、`invalid_options`、`adapter_untrusted`、`adapter_hash_mismatch`、`approval_required`、`external_mcp_failed`。
- `packages/workflow-core/src/recipe.ts`（新增）：
  - `recipeV2Schema`（Zod）：校验 `version: 2`、`inputs`、`params`、`steps`（`id`, `uses`, `in`, `with`, `when`）、`outputs`（`from`, `role`, `optional`, `mode`）；
  - `normalizeWorkflowToRecipe(v1: Workflow): RecipeV2`：把 018/019 线性 `Workflow` 无损转为等价 `RecipeV2`；
  - `parseRecipeText(raw: string, format?: "yaml" | "json")`（置于独立子入口 `@repo/workflow-core/recipe-yaml`，按 OQ-001 使用 MIT `yaml` 包，确保浏览器根包零增量）。
- `packages/workflow-core/src/dag-validator.ts`（新增）：
  - 实现 `validateRecipe(recipe, context)`，执行 Kahn 拓扑排序（检测环 `dag_cycle`）、`$input.<key>` / `$steps.<id>.output` / `$params.<key>` 引用解析、单/多输入 `Kind` 精确比对、能力 `optionsSchema` 字段级报错（把 Zod `issue.path` 映射为 `field` + `hint`）、引擎可用性/Adapter 信任状态与敏感动作检查；
  - 返回 `{ ok: boolean; diagnostics: ValidationDiagnostic[]; executionOrder: string[]; requiredEngines: string[]; sensitiveActions: SensitiveAction[] }`，保证 `< 50ms`、纯内存零 IO。
- `packages/workflow-core/src/dag-runner.ts`（新增）：
  - 按拓扑顺序执行 `RecipeV2` 单项 DAG，维护 `stepOutputs: Map<string, AnyValue>`，支持 `when: "$params.<flag>"` 跳过可选分支（跳过时向下游传播 `skipped` 并在 `outputs` 中尊重 `optional: true`），支持 `AbortSignal` 与步级进度回调。
- `packages/workflow-core/src/templates/native-media.ts`：新增/导出 `video-subtitles-translate-burn` v2 DAG 定义（包含 `extract → transcribe → translate → mux` 多输入绑定），保留原 019 模板 ID 兼容。

---

### 2.2 `packages/local-engines`（零代码声明式 Adapter 与通用本地 LLM / 硬件顾问）

#### 新增 / 改动文件

- `packages/local-engines/src/adapters/manifest-schema.ts`（新增）：
  - 定义 `apiVersion: "dabang.dev/adapter/v1"` 的 Zod 契约，区分三种判别联合传输：
    - `transport: "cli"`（`detect`, `capabilities[].exec.argv`, `outputExt`, `timeoutSec`）；
    - `transport: "local-http"`（`detect.probes`, `capabilities[].http` 请求/响应映射，`permissions.network` 仅限 `localhost-only` 或配置白名单）；
    - `transport: "external-mcp"`（OQ-003：`server.mode: "stdio" | "streamable-http"`，HTTP 强制 `isLoopbackUrl`，`capabilities[].mcpTool` + `argMapping`）。
- `packages/local-engines/src/adapters/loader.ts`（新增）：
  - 扫描内置目录 + `<workspace>/.dabang/adapters/*.adapter.{yaml,json}` + `~/.dabang/adapters/*.adapter.{yaml,json}`；
  - 计算原始文件 `SHA-256`，附加 `source: "builtin" | "workspace" | "user"` 与 `sha256` 元信息。
- `packages/local-engines/src/adapters/template-argv.ts`（新增）：
  - 纯函数安全的占位符展开器，仅允许 `{{in.path}}`、`{{in.<slot>.path}}`、`{{out.path}}`、`{{workspace.root}}`、`{{opt.<key>}}`；
  - 严格禁止未声明占位符、禁止空字节、禁止把单个插值按空白拆分成多个 argv 元素；对作为独立参数值传入的 `{{opt.<key>}}` 进行类型序列化与边界检查。
- `packages/local-engines/src/adapters/cli-runtime.ts`（新增）：把 `transport: "cli"` 能力动态编译为可执行 `Capability`（调用 `spawnSafe`，将输出文件读为 `text`/`json` 或封装为 `file-ref`）。
- `packages/local-engines/src/adapters/external-mcp-client.ts`（新增）：轻量 MCP 客户端（支持 stdio 子进程与 localhost Streamable HTTP），执行 `initialize` → `tools/call`，按 OQ-003 拦截任何非 loopback HTTP URL，并将返回值映射为 `text` / `json` / `file-ref`。
- `packages/local-engines/src/adapters/ollama-compat.ts`（扩展）：
  - 扩展探测 Ollama (`11434`)、LM Studio (`1234`)、Strata (`8080`) 及 `~/.dabang/config.json` 自定义白名单端点，输出 provider 标识与模型清单。
- `packages/local-engines/src/hardware-advisor.ts`（新增）：
  - 读取本机 `os.totalmem()`、CPU 架构（`arm64`/`x64`）、Apple Silicon Metal / NVIDIA CUDA 探测结果，给出推荐 Whisper 档位（如 `>=16GB Metal/CUDA -> ggml-small`，`8GB -> ggml-base`，`<8GB -> ggml-tiny`）与本地 LLM 量化规模建议。
- `packages/local-engines/adapters/`（新增官方示例目录）：
  - `pandoc.adapter.yaml`（OQ-002 官方零代码文档 CLI 标杆，内置 manifest 但仅探测用户本机 `pandoc`）；
  - `examples/markitdown.adapter.yaml`（社区示例）；
  - `examples/local-notes-mcp.adapter.yaml`（外部 MCP 示例）。

---

### 2.3 `apps/local-runtime`（信任门禁、无头 CLI、异步批量 MCP 与 Review API）

#### 新增 / 改动文件

- `apps/local-runtime/src/security/trust-store.ts`（新增）：
  - 管理 `~/.dabang/trusted-adapters.json`（记录 `{ id, sha256, sourcePath, approvedAt, permissions }`）；
  - 提供 `checkTrust(adapter)`（`builtin` 直接通过；非内置校验 `id` + `sha256`，不匹配返回 `adapter_untrusted` 或 `adapter_hash_mismatch`）、`trustAdapter(adapter)`、`revokeAdapter(id)`、`listTrusted()`。
- `apps/local-runtime/src/jobs/manifest.ts`（新增）：
  - 定义 `.dabang-job.json` 持久化结构（`jobId`, `createdAt`, `updatedAt`, `status`, `recipeSnapshot`, `rootId`, `outputDirRel`, `items[]` 含输入路径、产物列表 `{ relPath, kind, mime, role, size }`、每步耗时与错误码）；
  - 写入使用临时文件 + 原子 `rename`，重启服务后仍可按 `jobId` 读取验收数据。
- `apps/local-runtime/src/jobs/manager.ts` & `runner.ts`（扩展）：
  - `CreateJobRequest` 新增 `targetType: "recipe"`（接收已校验的 `RecipeV2` + 参数覆写）与 `outputMode`；
  - 集成 `dag-runner.ts` 跑通内置 TS 能力 + 声明式 `cli` / `local-http` / `external-mcp` 能力；
  - 新增 `rerunItem(jobId, itemId, overrideParams, fromStepId?)`：仅对单个文件按新参数或从指定步骤（如修改译文字幕后仅重跑 `mux`）重新执行，并更新 `.dabang-job.json`。
- `apps/local-runtime/src/cli.ts` & `config.ts`（扩展）：
  - 新增子命令：
    - `validate <recipe> [--dir <path>] [--param k=v] [--json]`
    - `plan <recipe> --dir <path> [--input <glob>] [--param k=v] [--json]`
    - `run <recipe-or-template> --dir <path> [--input <glob>] [--out <relDir>] [--param k=v] [--approve-destructive] [--json]`（自动支持 glob 展开且全部经 `WorkspaceGuard` 校验；输出 JSON 摘要与 `reviewUrl`）
    - `trust <adapter-id-or-path> [--revoke] [--list]`
    - `adapters list [--json]`
  - 增强 `doctor [--json]`：附带硬件画像与推荐模型档位。
- `apps/local-runtime/src/mcp/registry-bridge.ts`（扩展）：
  - 接入共享 `JobManager`、`AdapterLoader` 与 `TrustStore`；
  - 新增 Harness MCP 工具：`dabang_list_adapters`、`dabang_validate_recipe`、`dabang_run_recipe`（支持多 glob `inputs`，异步入队立即返回 `{ jobId, status, totalItems, reviewUrl }`）、`dabang_job_status`、`dabang_job_cancel`；
  - 为既有 019 工具补充可选 `async: boolean` 与 `inputs: string[]` 批量能力，保持向后兼容。
- `apps/local-runtime/src/server/app.ts`（扩展）：
  - 新增 `/api/v1/adapters`（列表与信任状态）、`POST /api/v1/adapters/:id/trust`、`POST /api/v1/recipes/validate`；
  - 新增 `/api/v1/jobs/:id/review`（读取 `.dabang-job.json` 完整验收清单）、`GET /api/v1/jobs/:id/artifact?path=<rel>`（受 `WorkspaceGuard` 保护的安全文件/图片/字幕预览流，限制仅返回该作业关联的输入/输出文件）、`PUT /api/v1/jobs/:id/items/:itemId/artifact`（用于字幕双栏微调写回验收目录的文本产物，严禁覆盖原文件）、`POST /api/v1/jobs/:id/items/:itemId/rerun`（触发单项或局部步骤重跑）。

---

### 2.4 官方 Agent Skill 包（`skills/dabang-local/`）

#### 新增文件

- `skills/dabang-local/SKILL.md`：面向 Claude Code / Codex / Cursor / Orca 的标准 Skill 指令（明确触发场景、标准 4 步闭环 `adapters list → 编译 recipe.yaml → validate 自修 → run/async MCP → 返回 /review/<jobId>`、信任审批与零覆盖安全红线）。
- `skills/dabang-local/references/recipe-syntax.md`：Recipe v2 DAG 速查表与完整样例（媒体烧录 DAG、文档摘要 DAG、图片批处理）。
- `skills/dabang-local/references/adapter-authoring.md`：如何把外部开源 CLI / Local HTTP / 外部 MCP 包装成 `adapter.yaml` 并提示用户 `dabang-local trust`。

---

### 2.5 `apps/studio`（`/review/<jobId>` 交互验收页 + 硬件推荐 + `ai-chat` 收束）

#### 新增 / 改动文件

- `apps/studio/routes/review/$jobId.tsx`（新增，TanStack Router 路由级代码分割）：
  - 汇总栏：作业状态、耗时、成功/失败数、输出路径一键复制、Recipe YAML 导出按钮；
  - 产物视图分发器（`apps/studio/components/review/`）：
    - `ImageReviewGrid.tsx`：缩略图网格 + 展开前后对比滑块（Before/After Slider）+ 体积/分辨率对比；
    - `SubtitleReviewEditor.tsx`：原字幕/译文字幕双栏编辑 + 保存修改 + 一键触发「重新封装/烧录」局部重跑；
    - `DocumentReviewPane.tsx`：Markdown 渲染预览 / 原文 / JSON 切换 + 复制下载；
    - `ItemRerunDrawer.tsx`：基于步骤 `optionsSchema`（JSON Schema）自动渲染简易参数表单，提交 `POST /api/v1/jobs/:id/items/:itemId/rerun`。
- `apps/studio/routes/engines.tsx`（增量）：展示硬件画像与推荐 Whisper / LLM 档位，展示 Ollama / LM Studio / Strata 多提供方状态及已加载的声明式 Adapter（含信任状态标识）。
- **OQ-004 收束 `plugins/ai-chat`**：
  - 从 `apps/studio/lib/plugin-registry.ts` 移除 `aiChatManifestRaw` 与 `"dev.dabang.ai.chat": "/ai-chat"`；
  - 从 `apps/studio/routes/__root.tsx` 移除 `/ai-chat` 导航链接；
  - 删除或替换 `apps/studio/routes/ai-chat.tsx` 为重定向至 `/workflows`（并更新 `apps/studio/lib/routeTree.gen.ts` 与 `apps/studio/lib/tool-catalog.test.ts`）；
  - 在 `plugins/ai-chat/package.json` 添加 `"deprecated": "Superseded by ADR-004 Local Workflow Harness and local LLM adapters"` 标记，暂保留源码待下周期物理清理。
- `packages/i18n/`：补齐新诊断码、信任门禁与 `/review` 界面的 en / zh 双语词条。

---

## 3. 测试与验证策略

1. **单元测试（Vitest，`bun run test`）**：
   - `packages/workflow-core`：v2 DAG 拓扑排序、环检测（`dag_cycle`）、多输入槽类型检查（`kind_mismatch`）、`$steps`/`$params`/`when` 边界、v1 自动归一化零回归、50ms 性能断言；
   - `packages/local-engines`：`adapter.yaml` 三种传输 Schema 校验、`template-argv` 注入攻击矩阵（`; rm -rf`、`$(id)`、空格文件名、未声明占位符、跨目录路径）、`cli-runtime` Mock 执行、`external-mcp-client` stdio Mock 与非 loopback URL 拦截、Ollama/LM Studio/Strata 探测与硬件推荐单测；
   - `apps/local-runtime`：`TrustStore`（未信任阻断、trust 放行、改 1 字节触发 `adapter_hash_mismatch`、revoke 失效）、`.dabang-job.json` 持久化与重启可读性、`cli` 子命令（`validate`/`plan`/`run`/`trust`/`adapters`）、异步批量 MCP 完整生命周期（入队 → 轮询 → 取消）、`/api/v1/jobs/:id/review` 与单项重跑路由测试；
   - `apps/studio`：`/review/$jobId` 三类产物视图渲染与单项重跑交互测试、`tool-catalog.test.ts` 验证 `ai-chat` 已从默认目录移除且根入口零新增重型依赖。
2. **异构端到端实测**：
   - 媒体 DAG：`video-subtitles-translate-burn.yaml` 完成 `$input` + 译文字幕 → 软封装回原视频，并通过 `/review/<jobId>` 双栏改字 + 重跑封装；
   - 文档 + 外部 MCP DAG：零代码 `pandoc.adapter.yaml` + 本地 Mock/真实外部 MCP + 本地 LLM 跑通 `private-docs-digest.yaml`；
   - Agent Skill 实测：按 `skills/dabang-local/SKILL.md` 跑通「发现 → 编译 → 校验自修 → 执行 → 返回 `/review/<jobId>`」全链路；
   - 浏览器回归：`bun studio:build` 验证 018 静态产物与首屏包体积无回归。

---

## 4. 风险与缓解

| 风险                                                           | 缓解措施                                                                                                                                                                         |
| :------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 第三方 `adapter.yaml` 通过参数插值或符号链接绕过沙箱           | `template-argv.ts` 禁止任何 shell 执行与空格拆词；所有文件占位符强制过 `WorkspaceGuard`；非内置 Adapter 必须人工 `trust` 且按 SHA-256 锁定内容。                                 |
| `yaml` 解析包或 `/review` 视图意外打进 `app.dabang.dev` 首屏包 | YAML 解析放在 `@repo/workflow-core/recipe-yaml` 独立子入口（浏览器首页不导入）；`/review/$jobId` 走 TanStack Router 路由级代码分割，并在 CI 用 `bun studio:build` 检查产物大小。 |
| 外部 MCP 进程异常退出或挂起导致作业卡死                        | `external-mcp-client.ts` 绑定 `AbortSignal` 与单步 `timeoutSec`，作业取消或超时走 `SIGTERM → 3s SIGKILL` 强制回收，绝不留僵尸进程。                                              |
| 多输入 DAG 重跑单一步骤时中间产物已清理                        | `.dabang-job.json` 保留交付物（如译文字幕、原始输入引用）与步骤元数据；局部重跑（如修改字幕后仅重跑 `mux`）直接读取编辑后的字幕产物与原始 `$input`，无需重跑耗时的 Whisper。     |
