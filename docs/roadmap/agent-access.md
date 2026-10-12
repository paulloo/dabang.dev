# Roadmap: 让 AI Agent 使用 Dabang 工具

**Created**: 2026-09-29
**Status**: 方向已确认，未立项（每一步各自走 spec → plan → 实现）

## 目标

Claude Code、Claude Desktop、Cursor 等 AI Agent 能直接调用 Dabang 的本地工具处理用户文件，
且**文件不离开用户设备**——这是相对云端工具 API 的核心差异。

## 方案取舍

| 方案 | 覆盖 | 结论 |
|---|---|---|
| 本地 MCP 服务器 `npx @dabang/mcp`（stdio） | 能在 Node 运行的核心：image-optimize（Rust/Wasm）、pdf-toolkit 的 pdf-lib 部分、EXIF 清除；Canvas 类需 `@napi-rs/canvas` | **首选** |
| WebMCP（Studio 页面向浏览器内 Agent 暴露工具） | 全部，含只能在浏览器跑的视频（mediabunny / WebCodecs）与 WebGPU 模型 | 标准早期，观望；作为浏览器专属工具的补充 |
| 云端 HTTP API | 全部 | **不做**：违背 local-first，带来服务器成本 |

2026-09 代码现状（决定可移植性）：

- 可直接进 Node：`plugins/image-optimize`（wasm）、`plugins/pdf-toolkit/src/lib`（pdf-lib；pdfjs 渲染需 canvas）
- 需 canvas polyfill：`packages/watermark-core`、image-adjust
- 仅浏览器：`packages/video-core`（mediabunny）、background-remover / ai-chat（WebGPU / ORT web）

## 分步

1. **017 — Pro 授权与预设**（进行中）。附带要求：每个接入插件导出 zod `optionsSchema`（纯 JSON、字段带 `.describe()`、
   `z.toJSONSchema` 可用）。这就是将来 MCP 工具的 `inputSchema`。
2. **018 — 工作流引擎 + 场景模板**（2026-10-01 调整：图片领域的 headless 能力在此落地，见 `specs/018-workflows-templates/`；其他插件的 `process` 化随后续切片推进）。原规划：Headless 插件核心——每个插件在 UI 之外提供 `process(input, options) → output`，
   输入输出用 `Uint8Array` + MIME，不依赖 React / DOM；Studio UI 改为调用它。工作流串联与 MCP 共用这一层。
3. **019 — 自定义工作流编辑器**（Pro）。基于 018 的能力注册表与工作流 JSON，在 Studio 中编排、保存、导入导出。
4. **020 — `@dabang/mcp`**。stdio MCP 服务器，工具 = 018 能力注册表中可在 Node 运行的能力（canvas 类需 `@napi-rs/canvas`），模板与用户工作流可作为现成工具暴露；
   - 工具参数直接来自 `optionsSchema`；
   - 读写本地路径，默认只允许用户指定的工作目录；
   - 支持 `--presets ./presets.json`，读取 017 导出的预设文件，Agent 可按名字引用预设。
5. **之后 — WebMCP** 覆盖浏览器专属工具，视浏览器支持情况决定。

## 与付费的关系

- MCP 服务器基础工具**免费**：Agent 推荐与调用本身是获客渠道。
- Pro license key 可在 CLI / MCP 中激活（复用 017 的 `/api/pro/activate`，`instanceName` 如 `mcp · macOS`，占一个设备名额），
  解锁工作流与批量自动化类工具——对应战略文档第十二节 Pro 的「自动化任务」。
- 离线验签复用 017 的 ES256 token 与公钥。
