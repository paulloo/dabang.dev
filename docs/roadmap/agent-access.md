# Roadmap: 让 AI Agent 使用 Dabang 工具

**Created**: 2026-09-29（2026-12-10 按 ADR-003 并入 `019-local-runtime-mvp`；同日按 ADR-004 升级至 `020-workflow-harness-recipe`）
**Status**: 基础 MCP 在 `019` 实现中；Skill-First + 异步批量 MCP + 双向入站 MCP 已纳入 `specs/020-workflow-harness-recipe/spec.md`（Draft）

## 目标

Claude Code、Claude Desktop、Cursor 等 AI Agent 能直接调用 Dabang 的本地工具处理用户文件，
且**文件不离开用户设备**——这是相对云端工具 API 的核心差异。

## 方案取舍

| 方案                                                                                                 | 覆盖                                                                                                                                                        | 结论                                       |
| ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| **Local Runtime 内置 MCP Server**（`dabang-local mcp` stdio + Local Runtime `/mcp` Streamable HTTP） | 全部 Native 能力（原生 FFmpeg、whisper.cpp、Ollama 翻译/摘要、Rust/Wasm 图片与 PDF 能力、内置模板与后续工作流），共享同一套 `Capability` 注册表与目录白名单 | **首选（合并进 019）**                     |
| WebMCP（Studio 页面向浏览器内 Agent 暴露工具）                                                       | 浏览器专属工具（如 WebCodecs / WebGPU 模型）                                                                                                                | 标准早期，观望；作为纯浏览器模式的补充     |
| 云端 HTTP API                                                                                        | 全部                                                                                                                                                        | **不做**：违背 local-first，带来服务器成本 |

2026-09 代码现状（决定可移植性）：

- 可直接进 Node：`plugins/image-optimize`（wasm）、`plugins/pdf-toolkit/src/lib`（pdf-lib；pdfjs 渲染需 canvas）
- 需 canvas polyfill：`packages/watermark-core`、image-adjust
- 仅浏览器：`packages/video-core`（mediabunny）、background-remover / ai-chat（WebGPU / ORT web）

## 分步（2026-12-10 按 ADR-004 更新）

1. **017 — Pro 授权与预设**（Verified）。已落地 zod `optionsSchema` 约定与离线 ES256 验签。
2. **018 — 工作流引擎 + 场景模板**（Verified）。`packages/workflow-core` 的 `Capability` 契约与图片流水线已落地。
3. **019 — Local Runtime MVP（含内置基础 MCP Server）**（In Progress，见 `specs/019-local-runtime-mvp/spec.md`）。交付 stdio + Streamable HTTP MCP、目录白名单与 FFmpeg/Whisper/Ollama 原生模板。
4. **020 — AI-First Workflow Harness（Skill-First + 异步批量 MCP + 外部 MCP 消费 + `/review` 验收）**（Draft，见 `specs/020-workflow-harness-recipe/spec.md`）：
   - **官方 Agent Skill + 无头 CLI（`run` / `validate` / `plan` / `trust`）**：适配 Claude Code / Codex / Cursor / Orca，不强制手配 MCP JSON 即可零门槛编译、静态校验并批量执行声明式 Recipe DAG；
   - **异步批量 MCP**：支持目录/glob 批处理，长任务返回 `jobId` + `dabang_job_status` / `dabang_job_cancel`，并固定返回 Studio 本地验收链接 `/review/<jobId>`；
   - **入站外部 MCP 消费（提前自原 v2）**：通过零代码 `adapter.yaml` 将外部本机 MCP Server 纳管为 Recipe DAG 的标准节点。
5. **021 — Pro 自动化与 Recipe 编排效率**：Watch Folder 监听、定时调度、Recipe/预设库管理与同步、Studio 可视化调试编排。

## 与付费的关系（按 ADR-004 更新）

- **标准执行与 Agent 接入全量免费开源**：官方 Agent Skills、CLI (`run`/`validate`/`plan`/`trust`)、异步批量 MCP、运行任意自定义及 AI 生成的 Recipe、基础 `/review/<jobId>` 验收全部 MIT 免费——最大化 Agent 生态与社区标准采纳。
- **Pro（017 离线 ES256）聚焦持续自动化与组织效率**：Watch Folder 自动监听、定时任务调度、无限 Recipe/预设库管理与跨设备同步、Studio 可视化 Recipe 调试编排器，以及后续 Tauri 桌面原生集成。
