---
description: "020 AI-First Workflow Harness 与声明式 Recipe 的垂直切片实现任务清单"
---

# Tasks: AI-First Workflow Harness 与声明式 Recipe（020）

**输入规格**: `specs/020-workflow-harness-recipe/spec.md`  
**实现计划**: `specs/020-workflow-harness-recipe/plan.md`  
**架构决议**: `docs/adr/004-ai-first-workflow-harness.md`  
**状态总账**: `specs/README.md`

> 估算基线（按 `specs/README.md` 平台级能力口径）：合计约 **10–13 个工作日**，拆为 6 个垂直切片 Phase；每个 Phase 结束时保证 `bun run test`、`bun run typecheck` 与 `bun studio:build` 全绿。

---

## Phase 1：`packages/workflow-core` Recipe v2 DAG 引擎与静态校验器（2 天）

> 先确立开放语言标准与静态校验 Harness，保持 `018` / `019` 零回归与浏览器根包零增量。

- [x] **T001** 扩展 `packages/workflow-core` 的 `Kind`、开放 `EngineId`、支持多输入 `Capability` 与新诊断错误码
      **做什么**：
  - 在 `kinds.ts` 新增 `file-set`、`json` 值类型与 `NamedInputMap`；
  - 在 `capability.ts` 将 `EngineId` 放宽为 `string`（导出 `BUILTIN_ENGINE_IDS` 兼容常量），为 `Capability` 增加可选具名多输入声明 `inputs?: Record<string, Kind>`；
  - 在 `errors.ts` 新增 `dag_cycle`、`unknown_step_ref`、`kind_mismatch`、`invalid_options`、`adapter_untrusted`、`adapter_hash_mismatch`、`approval_required`、`external_mcp_failed`。
    **验收**：
  - [ ] `018` 与 `019` 既有单测零修改全通（`bun run test`）
  - [ ] `@repo/workflow-core/browser` 入口无任何 `node:*` / `bun:*` 导入
        **涉及**：`packages/workflow-core/src/{kinds,capability,errors}.ts`
        **预估**：3h

- [x] **T002** 实现 Recipe v2 DAG Schema、YAML/JSON 解析入口与 v1 无损归一化
      **做什么**：
  - 引入轻量 MIT `yaml` 依赖（仅挂载于独立子入口 `@repo/workflow-core/recipe-yaml`，按 OQ-001 主推 YAML 并兼容 JSON）；
  - 新增 `src/recipe.ts` 定义 `recipeV2Schema`（`inputs`、`params`、`steps`、`outputs`、`when` 极简布尔开关）与 `normalizeWorkflowToRecipe(v1)`；
  - 在 `src/templates/native-media.ts` 新增 `video-subtitles-translate-burn` v2 DAG 定义（含 `$input.source` + `$steps.translate.output` → `ffmpeg.mux-subtitles`）。
    **验收**：
  - [ ] 单测覆盖 YAML/JSON 解析、v1 自动转 v2 等价校验、非法表达式/未知字段拦截
        **涉及**：`packages/workflow-core/package.json`, `packages/workflow-core/src/{recipe,recipe-yaml,templates/native-media}.ts`
        **预估**：5h ｜ **依赖**：T001

- [x] **T003** 实现毫秒级静态校验器 `dag-validator.ts` 与拓扑执行器 `dag-runner.ts`
      **做什么**：
  - `src/dag-validator.ts`：实现 Kahn 拓扑排序（环检测 `dag_cycle`）、`$input`/`$steps`/`$params` 引用检查、单/多输入 `Kind` 精确比对、Zod 字段级 `ValidationDiagnostic`（`code`/`stepId`/`field`/`expected`/`actual`/`hint`）、引擎可用性/信任/敏感动作门禁汇总；
  - `src/dag-runner.ts`：按拓扑顺序运行 DAG、缓存前置产物映射、`when` 条件跳过与 `optional` 产物处理、支持 `AbortSignal` 与步级回调。
    **验收**：
  - [ ] 单测覆盖：环检测、悬空步骤引用、类型错配、字段级 Schema 报错、多输入汇聚（视频+字幕→烧录）、100 节点静态校验耗时 `< 50 ms`
        **涉及**：`packages/workflow-core/src/{dag-validator,dag-runner}.ts`, 对应 `*.test.ts`
        **预估**：6h ｜ **依赖**：T002

---

## Phase 2：`packages/local-engines` 零代码声明式 Adapter 与泛化本地引擎（2.5 天）

- [x] **T004** 定义 `adapter.yaml` 契约、安全 `argv` 模板展开器与多目录加载器
      **做什么**：
  - `src/adapters/manifest-schema.ts`：校验 `apiVersion: "dabang.dev/adapter/v1"` 的 `cli` / `local-http` / `external-mcp` 三类传输声明与权限块；
  - `src/adapters/template-argv.ts`：按元素展开白名单占位符（`{{in.path}}`、`{{out.path}}`、`{{workspace.root}}`、`{{opt.<key>}}`），严禁 shell 拼接、空格拆词与空字节；
  - `src/adapters/loader.ts`：扫描内置目录 + `<workspace>/.dabang/adapters/` + `~/.dabang/adapters/`，计算文件原始 `SHA-256`。
    **验收**：
  - [ ] 注入安全测试矩阵全通（`; rm -rf`、`$(id)`、带空格与引号文件名、未声明占位符拦截）
        **涉及**：`packages/local-engines/src/adapters/{manifest-schema,template-argv,loader}.ts`
        **预估**：5h ｜ **依赖**：T001

- [x] **T005** [P] 实现 `cli` 声明式运行时与首个官方零代码文档标杆 `pandoc.adapter.yaml`
      **做什么**：
  - `src/adapters/cli-runtime.ts`：把 `transport: "cli"` 能力编译为动态 `Capability`，经 `spawnSafe` 执行并按声明读取输出为 `text` / `json` / `file-ref`；
  - 新增 `packages/local-engines/adapters/pandoc.adapter.yaml`（OQ-002 官方零代码文档标杆）及 `adapters/examples/markitdown.adapter.yaml` 社区样例。
    **验收**：
  - [ ] Mock 子进程单测通过；宿主机装有 `pandoc` 时真实 DOCX/HTML → GFM Markdown 集成测试通过
        **涉及**：`packages/local-engines/src/adapters/cli-runtime.ts`, `packages/local-engines/adapters/*.yaml`
        **预估**：4h ｜ **依赖**：T004

- [x] **T006** [P] 实现 `external-mcp` 客户端桥接器（按 OQ-003 限本地 stdio / localhost HTTP）
      **做什么**：
  - `src/adapters/external-mcp-client.ts`：实现轻量 JSON-RPC MCP 客户端，支持拉起受管 `stdio` 子进程（绑定 `AbortSignal` 与 `timeoutSec`）或直连 `localhost` Streamable HTTP（拒绝任何非 loopback 公网 URL），完成 `initialize` → `tools/call` 并映射返回值；
  - 新增 `packages/local-engines/adapters/examples/local-notes-mcp.adapter.yaml` 示例。
    **验收**：
  - [ ] 单测覆盖 Mock stdio MCP 工具调用、超时强杀防僵尸进程与公网 URL 拦截（`forbidden_network`）
        **涉及**：`packages/local-engines/src/adapters/external-mcp-client.ts`, `packages/local-engines/adapters/examples/local-notes-mcp.adapter.yaml`
        **预估**：5h ｜ **依赖**：T004

- [x] **T007** [P] 泛化本地 LLM 探测（Ollama / LM Studio / Strata）与硬件档位推荐 `hardware-advisor.ts`
      **做什么**：
  - 扩展 `src/adapters/ollama-compat.ts` 自动探测 Ollama (`11434`)、LM Studio (`1234`)、Strata (`8080`) 及 `~/.dabang/config.json` 自定义白名单端点；
  - 新增 `src/hardware-advisor.ts` 探测总内存/架构/Metal/CUDA 并输出推荐 Whisper 与本地 LLM 量化档位。
    **验收**：
  - [ ] Mock HTTP 与硬件画像单测覆盖三类提供方与不同内存/GPU 档位推荐结果
        **涉及**：`packages/local-engines/src/adapters/ollama-compat.ts`, `packages/local-engines/src/hardware-advisor.ts`
        **预估**：4h ｜ **依赖**：T001

---

## Phase 3：`apps/local-runtime` 信任存储、DAG 作业持久化与无头 CLI（2.5 天）

- [x] **T008** 实现 SHA-256 分级信任存储 `trust-store.ts` 与敏感动作门禁
      **做什么**：
  - `src/security/trust-store.ts`：管理 `~/.dabang/trusted-adapters.json`，内置 Adapter 免确认，非内置 Adapter 首次运行校验 `id + sha256`，内容变更立刻报 `adapter_hash_mismatch`；
  - 实现 `in-place` 覆盖原文件与外网下载的默认阻断逻辑（返回 `approval_required` 除非显式传入批准标志）。
    **验收**：
  - [ ] 单测覆盖：未信任阻断 → `trust` 放行 → 修改 1 字节触发 `adapter_hash_mismatch` → `revoke` 撤权
        **涉及**：`apps/local-runtime/src/security/trust-store.ts`
        **预估**：4h ｜ **依赖**：T004

- [x] **T009** 升级 `JobManager` / `runner.ts` 支持 Recipe v2 DAG、`.dabang-job.json` 持久化与单项/局部重跑
      **做什么**：
  - 新增 `src/jobs/manifest.ts` 原子写入 `.dabang-job.json`（保留 Recipe 快照、逐文件输入/输出与错误码，支持服务重启后读取）；
  - 升级 `src/jobs/manager.ts` & `src/jobs/runner.ts` 支持 `targetType: "recipe"`（串联内置 TS 能力 + 声明式 `cli`/`local-http`/`external-mcp` 能力）与 `rerunItem(jobId, itemId, overrideParams, fromStepId?)`；
  - 新增 `WorkspaceGuard.expandGlobs(globs, rootId)`，保证 glob 展开结果 100% 落在授权根目录内。
    **验收**：
  - [ ] 单测覆盖：多文件 glob 批量 DAG、单文件失败隔离、`.dabang-job.json` 重启加载、改字后局部重跑 `mux` 不重跑前置步骤
        **涉及**：`apps/local-runtime/src/jobs/{manifest,manager,runner}.ts`, `apps/local-runtime/src/security/workspace-guard.ts`
        **预估**：6h ｜ **依赖**：T003, T005, T006, T008

- [x] **T010** 扩展 CLI 子命令（`validate` / `plan` / `run` / `trust` / `adapters`）与硬件增强版 `doctor`
      **做什么**：
  - 在 `src/cli.ts` 与 `src/config.ts` 新增 FR-010 全部子命令，支持 `--dir`、`--input <glob>`、`--out`、`--param k=v`、`--approve-destructive` 与 `--json`；
  - `run` 完成后打印结构化摘要与 `reviewUrl`；`doctor` 输出硬件画像与推荐模型档位。
    **验收**：
  - [ ] CLI 集成测试覆盖全部子命令退出码（校验失败非零码 + 结构化 JSON、未信任引导 `trust` 命令、成功返回输出路径）
        **涉及**：`apps/local-runtime/src/{cli,config}.ts`
        **预估**：5h ｜ **依赖**：T007, T009

---

## Phase 4：异步批量 MCP、Review HTTP API 与官方 Agent Skill（2 天）

- [x] **T011** 升级内置 MCP Server 为异步批量 Harness 协议
      **做什么**：
  - 在 `src/mcp/registry-bridge.ts` 接入共享 `JobManager`、`AdapterLoader` 与 `TrustStore`；
  - 新增 `dabang_list_adapters`、`dabang_validate_recipe`、`dabang_run_recipe`（异步返回 `jobId` + `reviewUrl`）、`dabang_job_status`、`dabang_job_cancel`；
  - 为 019 既有单能力/模板工具增加向后兼容的可选 `async` 与 `inputs` 参数。
    **验收**：
  - [ ] MCP 契约测试覆盖 stdio 与 `/mcp` HTTP 两种传输下的「校验失败自修 → 异步批量入队 → 状态轮询 → 取消 → 返回 `reviewUrl`」完整链路
        **涉及**：`apps/local-runtime/src/mcp/{registry-bridge,server}.ts`
        **预估**：5h ｜ **依赖**：T009

- [x] **T012** [P] 在 Hono 服务中新增 Review、Adapter 与 Recipe 校验 API
      **做什么**：
  - 在 `src/server/app.ts` 新增：`GET /api/v1/adapters`、`POST /api/v1/adapters/:id/trust`、`POST /api/v1/recipes/validate`、`GET /api/v1/jobs/:id/review`、`GET /api/v1/jobs/:id/artifact`（仅限该作业关联输入/输出路径）、`PUT /api/v1/jobs/:id/items/:itemId/artifact`（仅限写回输出目录文本/字幕，禁覆写原文件）、`POST /api/v1/jobs/:id/items/:itemId/rerun`。
    **验收**：
  - [ ] Hono `app.request()` 安全与功能单测覆盖鉴权拦截、越权读取非作业文件拦截、禁止写回原文件拦截与单项重跑触发
        **涉及**：`apps/local-runtime/src/server/app.ts`
        **预估**：5h ｜ **依赖**：T009

- [x] **T013** [P] 编写官方 Agent Skill 包 `skills/dabang-local/`
      **做什么**：
  - 创建 `skills/dabang-local/SKILL.md`、`skills/dabang-local/references/recipe-syntax.md` 与 `skills/dabang-local/references/adapter-authoring.md`；
  - 清晰定义 Claude Code / Codex / Cursor / Orca 的标准执行协议（`adapters list → 编译 YAML → validate 自修 → run/async MCP → 返回 /review/<jobId>`）及新开源工具接入与 `trust` 提醒规范。
    **验收**：
  - [ ] Skill 文档精炼无冗余、所有命令与字段名与实际 CLI / MCP 100% 对齐
        **涉及**：`skills/dabang-local/**`
        **预估**：3h ｜ **依赖**：T010, T011

---

## Phase 5：`apps/studio` `/review/<jobId>` 交互验收页与 `plugins/ai-chat` 收束（2.5 天）

- [x] **T014** 实现 Studio `/review/$jobId` 交互验收路由与三类产物视图
      **做什么**：
  - 新增路由级懒加载页面 `apps/studio/routes/review/$jobId.tsx`（并更新 `routeTree.gen.ts`）；
  - 新增 `apps/studio/components/review/{ImageReviewGrid,SubtitleReviewEditor,DocumentReviewPane,ItemRerunDrawer}.tsx`：
    - 图片网格 + Before/After 滑动对比 + 体积压缩率；
    - 字幕原/译文双栏编辑 + 保存 + 一键触发局部 `mux` 重跑；
    - Markdown / Text / JSON 预览与源码切换；
    - 基于 `optionsSchema` 自动渲染参数的单项重跑抽屉与 Recipe YAML 导出按钮；
  - 在 `packages/i18n/` 补齐 en / zh 双语词条。
    **验收**：
  - [ ] 组件测试覆盖三类产物渲染、字幕保存与局部重跑请求、单项失败状态展示、en / zh 文案完整
  - [ ] `bun studio:build` 验证 `/review/$jobId` 独立拆包，不增大 `app.dabang.dev` 根入口体积
        **涉及**：`apps/studio/routes/review/$jobId.tsx`, `apps/studio/components/review/*`, `packages/i18n/*`
        **预估**：8h ｜ **依赖**：T012

- [x] **T015** [P] 升级 `/engines` 面板展示硬件推荐、多 LLM 提供方与声明式 Adapter 信任状态
      **做什么**：
  - 扩展 `apps/studio/routes/engines.tsx` 展示硬件画像、推荐 Whisper/LLM 档位、Ollama/LM Studio/Strata 状态及已发现的 `adapter.yaml` 列表（含 `builtin` / `trusted` / `untrusted` 徽章与一键审批按钮）。
    **验收**：
  - [ ] 组件测试覆盖 Browser Mode 与 Local Mode 两种展示形态及 Adapter 信任审批交互
        **涉及**：`apps/studio/routes/engines.tsx`, `apps/studio/lib/runtime-client.ts`
        **预估**：4h ｜ **依赖**：T007, T012

- [x] **T016** [P] 按 OQ-004 收束 `plugins/ai-chat` 浏览器入口
      **做什么**：
  - 从 `apps/studio/lib/plugin-registry.ts` 移除 `aiChatManifestRaw` 与 `/ai-chat` 注册；
  - 从 `apps/studio/routes/__root.tsx` 移除 `/ai-chat` 导航项，将 `apps/studio/routes/ai-chat.tsx` 改为轻量重定向至 `/workflows`（防止历史书签 404）；
  - 更新 `apps/studio/lib/tool-catalog.test.ts` 断言 `ai-chat` 不再出现在工具目录；
  - 在 `plugins/ai-chat/package.json` 添加 `deprecated` 说明。
    **验收**：
  - [ ] `bun run test` 与 `bun studio:build` 全通，且首页及目录中不再出现 `ai-chat`
        **涉及**：`apps/studio/lib/{plugin-registry,tool-catalog.test}.ts`, `apps/studio/routes/{__root,ai-chat}.tsx`, `plugins/ai-chat/package.json`
        **预估**：2h ｜ **依赖**：无

---

## Phase 6：异构端到端实测、文档同步与总账更新（1 天）

- [x] **T017** 更新 `apps/local-runtime/README.md` 与根 `package.json` 脚本
      **做什么**：
  - 在 `apps/local-runtime/README.md` 补充 Recipe v2 DAG、`adapter.yaml`、`validate`/`plan`/`run`/`trust` 命令、异步 MCP 工具清单与 `skills/dabang-local` 安装指南；
  - 根 `package.json` 视需要补充 `local:validate` / `local:run` 等快捷脚本。
    **验收**：
  - [ ] 新用户仅照 README 可在 5 分钟内完成「安装 Skill 或 CLI → 跑通一条 Recipe → 打开 `/review/<jobId>`」
        **涉及**：`apps/local-runtime/README.md`, `package.json`
        **预估**：2h ｜ **依赖**：T013, T014

- [ ] **T018** 全链路异构实测与回归验证（产出 `verification.md`）
      **做什么**：
  - 实测 1（媒体 DAG）：运行 `video-subtitles-translate-burn.yaml`（含 `$input` + 译文字幕 → `mux`），在 `/review/<jobId>` 双栏改字并局部重跑封装；
  - 实测 2（零代码外部工具）：放置 `pandoc.adapter.yaml` + 本地外部 MCP 示例，完成 `trust` 审批并串联本地 LLM 跑通 `private-docs-digest.yaml`；
  - 实测 3（Agent Skill）：按 `skills/dabang-local/SKILL.md` 驱动 Agent 完成「发现 → 编译 → 校验自修 → 异步执行 → 返回验收链接」；
  - 浏览器回归：`bun run lint`、`bun run typecheck`、`bun run test`、`bun studio:build` 全绿；
  - 产出 `specs/020-workflow-harness-recipe/verification.md` 并更新 `specs/README.md` 状态。
    **验收**：
  - [ ] 规格书第 8 节 DoD 全部勾选通过
        **涉及**：`specs/020-workflow-harness-recipe/verification.md`, `specs/README.md`
        **预估**：5h ｜ **依赖**：T014, T015, T016, T017
