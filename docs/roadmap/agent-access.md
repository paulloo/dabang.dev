# Roadmap: 让 AI Agent 使用 Dabang 工具

**Created**: 2026-09-29（2026-12-10 按 ADR-003 修订：合并进 `019-local-runtime-mvp`）
**Status**: 已并入 `specs/019-local-runtime-mvp/spec.md`（Draft）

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

## 分步（2026-12-10 按 ADR-003 更新）

1. **017 — Pro 授权与预设**（Verified）。已落地 zod `optionsSchema` 约定与离线 ES256 验签。
2. **018 — 工作流引擎 + 场景模板**（Verified）。`packages/workflow-core` 的 `Capability` 契约与图片流水线已落地。
3. **019 — Local Runtime MVP（含内置对外 MCP Server）**（Draft，见 `specs/019-local-runtime-mvp/spec.md`）。不再单独维护割裂的 `@dabang/mcp`，而是直接由 Local Runtime 内置对外 MCP 接口（支持 `dabang-local mcp` stdio 模式与 HTTP Streamable MCP 端点）：
   - 工具参数直接从 `Capability.optionsSchema`（`z.toJSONSchema`）自动生成；
   - 复用 Local Runtime 的显式工作目录白名单（`--dir` / Docker `/workspace`），严禁路径越界；
   - 原生支持 FFmpeg、whisper.cpp、Ollama 翻译/摘要以及可移植的图片/模板能力，不再被浏览器内存或 Node Canvas polyfill 卡死；
   - 支持 `--presets ./presets.json`，读取 017 导出的预设文件。
4. **020 — 自定义工作流编辑器（Pro）**。用户编排并保存的自定义工作流，自动同步暴露为 Local Runtime MCP 工具供 Agent 一键调用。
5. **v2（023+）— 双向 MCP 与 WebMCP**：在 Local Runtime 中新增“外部 MCP 适配器”，允许用户把本机任意其他 MCP Server 纳管成 Dabang 工作流节点；视浏览器进展补充 WebMCP。

## 与付费的关系

- MCP 服务器基础工具**免费**：Agent 推荐与调用本身是获客渠道。
- Pro license key 可在 CLI / MCP 中激活（复用 017 的 `/api/pro/activate`，`instanceName` 如 `mcp · macOS`，占一个设备名额），
  解锁工作流与批量自动化类工具——对应战略文档第十二节 Pro 的「自动化任务」。
- 离线验签复用 017 的 ES256 token 与公钥。
