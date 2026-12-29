# Dabang Local 现状盘点报告 (Current State Assessment)

**评估日期：** 2026-12-29  
**基准提交：** `17332f7` (`dabang@0.1.4`)  
**对应任务：** 评估书任务一（现状盘点）

---

## 1. 当前项目架构与技术栈

仓库 `dabang.dev` 是一个基于 **Bun 1.3.5 Workspaces + TypeScript 6.0 (strict) + Vite 7 + Vitest 4** 的 Monorepo，实际同时承载了**两条独立产品线**：

1. **Dabang Local 产品线（核心评估对象）**：
   - `apps/local-runtime` (`dabang@0.1.4`)：本地执行引擎，Hono 4 + Zod 4，支持 Bun 1.3+ 与 Node.js 20+（通过 `@hono/node-server` 与 `Bun.build --target node`）。
   - `apps/studio` (`@repo/studio`)：React 19 + TanStack Router + Tailwind CSS v4 的本地工具与验收 SPA，同时部署在 Cloudflare Workers (`app.dabang.dev`，含 Creem 支付与 ES256 签名 Worker) 并内嵌打包进 `dabang` npm 包。
   - `packages/workflow-core`：Recipe v2 DAG 静态校验器、拓扑运行器、v1 工作流兼容层、5 个图片电商模板、3 个本地多媒体模板。
   - `packages/local-engines`：本地引擎探测、硬件推荐、安全子进程管理、Whisper 模型下载器、声明式适配器加载器（`dabang.dev/adapter/v1`）、8 个内置 TS 能力描述符与 5 个内置 CLI Adapter YAML。
   - `packages/plugin-sdk`、`packages/image-core`、`packages/video-core`、`packages/watermark-core`、`packages/model-core`、`packages/segment-core`、`packages/i18n`：浏览器插件共享底座。
   - `plugins/*`（12 个浏览器插件）与 `skills/dabang/`（官方 Agent Skill）。
2. **官网与早期 SaaS 脚手架产品线（非核心噪音）**：
   - `apps/web`（Astro 6 + React 19 营销官网，展示 `dabang.dev` 与 `dabang` CLI/MCP/Skill）。
   - `apps/api`（Hono + tRPC + Drizzle ORM + Better Auth + PostgreSQL）、`apps/app`（管理后台 SPA）、`apps/email`（React Email）、`db/`、`infra/`（Terraform + Docker）。

---

## 2. 已实现的功能与成熟度盘点

### 2.1 本地运行时与 Agent 基础设施（`apps/local-runtime`）

| 子系统             | 代码位置                                                             | 成熟度   | 现状说明                                                                                                                                |
| ------------------ | -------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| CLI 入口           | `apps/local-runtime/src/cli.ts` (960 行)                             | **高**   | 支持 14 个子命令（`serve/mcp/doctor/adapters/trust/skill/license/recipes/watch/automations/validate/plan/run/help`），全面支持 `--json` |
| 内置 MCP Server    | `src/mcp/server.ts`, `registry-bridge.ts`, `stdio.ts`                | **高**   | 支持 MCP `2025-03-26` 协议，同时支持 stdio 与 Streamable HTTP (`/mcp`)；提供 9 个 Harness 工具 + 8 个原生能力 + 3 个多媒体模板          |
| 本地 HTTP API      | `src/server/app.ts` (1,376 行)                                       | **高**   | Hono REST + SSE 进度流 + Range 视频流 + CSP 沙箱防 XSS；管理引擎、适配器、Recipe、Job、License、Automation                              |
| 安全边界           | `src/security/workspace-guard.ts`, `trust-store.ts`, `auth.ts`       | **高**   | 规范 `realpath` 工作区隔离、防符号链接/循环逃逸、保护 `.dabang/` 目录、SHA-256 + 路径绑定信任库、256-bit 会话令牌、抗 DNS 重绑定        |
| 异步作业管理       | `src/jobs/manager.ts`, `manifest.ts`                                 | **高**   | 并发控制、逐文件错误隔离、原子持久化 `.dabang-job.json`、SSE、取消信号、`rerunItem(fromStepId)` 局部重跑                                |
| 离线商业授权       | `src/license/offline-verify.ts` + `apps/studio/worker/pro-routes.ts` | **高**   | Creem 结账/激活 + Cloudflare Worker ES256 签名 + 本机离线 P-256 JWS 验签（内嵌 `pro-prod-1` 公钥）                                      |
| 自动化引擎         | `src/automation/engine.ts`, `cron.ts`, `state-ledger.ts`             | **中高** | Watch Folder（`fs.watch` + 轮询兜底 + 写入稳定检测 + 防循环 + 幂等账本 + 信任变更自动暂停）+ 5 字段 Cron 调度                           |
| Agent Skill 安装器 | `src/skill-installer.ts`, `skills/dabang/`                           | **高**   | 自动探测并安装/更新/卸载 Skill 至 Claude Code、Codex、Cursor、`~/.agents`                                                               |
| 资产下载管理器     | `src/engines/download-manager.ts`                                    | **中**   | 与 HTTP 生命周期解耦、支持进度与取消、SHA-256 校验；**但目前硬编码仅支持 `whisper-cpp` GGML 模型**                                      |

### 2.2 能力模块与工具清单

| 领域                        | 已有实现                                                                                                                                            | 运行环境                                    | 成熟度                  | UI 耦合程度                                                                         |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ----------------------- | ----------------------------------------------------------------------------------- |
| **PDF**                     | `plugins/pdf-toolkit`：合并、拆分、页面重组/旋转/插空白页、水印、页码、PDF 转图片                                                                   | 浏览器（核心 `src/lib/*` 实为纯 `pdf-lib`） | **高**（26 个测试文件） | **低–中**：合并/拆分/重组/页码核心零 DOM 依赖；PDF 转图依赖 `pdfjs-dist` DOM Canvas |
| **PDF (Native CLI)**        | 内置声明式 Adapter：`qpdf`（线性化/提取页/解密）、`ocrmypdf`（扫描件 OCR 文本层）                                                                   | Native CLI                                  | **中高**                | **零耦合**（纯 YAML 声明）                                                          |
| **Image (Portable Wasm)**   | `image.strip-exif`（纯 TS 字节级无损去 EXIF/GPS/XMP）、`image.optimize-wasm`（Rust/Wasm 缩放 + `@jsquash/webp`）                                    | 浏览器 + Native                             | **高**                  | **零耦合**（已在 `local-engines` 复用）                                             |
| **Image (Native CLI)**      | 内置声明式 Adapter：`imagemagick`（转 WebP/JPEG/缩放/文字水印）、`tesseract`（图片 OCR 文本/TSV）                                                   | Native CLI                                  | **中高**                | **零耦合**                                                                          |
| **Image (Browser Plugins)** | `image-convert`, `image-resize`, `image-watermark`, `image-adjust`, `image-mosaic` (ONNX 人脸打码), `background-remover` (ONNX 抠图) + 5 个电商模板 | 仅浏览器 Worker                             | **高**                  | **中–高**：依赖 `OffscreenCanvas`、`createImageBitmap`、`onnxruntime-web`           |
| **Video / Audio (Native)**  | `ffmpeg.extract-audio`, `ffmpeg.mux-subtitles`, `ffmpeg.transcode`, `whisper.transcribe`, `llm.translate-subtitles`, `llm.summarize-transcript`     | Native CLI + 本地 LLM                       | **高**                  | **零耦合**                                                                          |
| **Video (Browser)**         | `video-compress`, `video-resize`（基于 `mediabunny` + WebCodecs）                                                                                   | 仅浏览器                                    | **中高**                | **高**：强绑定 WebCodecs / DOM 预览                                                 |
| **Document (Native CLI)**   | 内置声明式 Adapter：`pandoc`（DOCX/HTML/EPUB/RTF → GFM Markdown）；示例 `markitdown`                                                                | Native CLI                                  | **中**                  | **零耦合**                                                                          |
| **External MCP**            | `external-mcp-client.ts`（支持 stdio / localhost Streamable HTTP）；示例 `local-notes-mcp`                                                          | Native                                      | **中**                  | **零耦合**                                                                          |
| **Local Chat**              | `plugins/ai-chat`（`@mlc-ai/web-llm` WebGPU 聊天）                                                                                                  | 仅浏览器                                    | **已废弃**              | **高**（`package.json` 已标记 `deprecated`）                                        |
| **QA / Web / Data**         | 无实际能力实现（仅有 `yt-dlp` 示例 YAML）                                                                                                           | 缺失                                        | **无**                  | N/A                                                                                 |

---

## 3. 核心逻辑与 UI 的耦合度分析

当前仓库呈现明显的**“分层割裂”**特征：

1. **Runtime 侧已彻底解耦**：`apps/local-runtime`、`packages/local-engines`、`packages/workflow-core` 完全不依赖 React/DOM，可独立运行于无头服务器、CI、Docker 与终端。
2. **浏览器插件侧存在“伪耦合”**：以 `plugins/pdf-toolkit` 为例，其 80% 最具价值的纯算法代码（`merge.ts`、`split.ts`、`organize.ts`、`stamp-page-numbers.ts`、`stamp-watermark.ts`、`page-range.ts`、`pdf-load.ts`）完全不依赖 DOM，仅使用 `pdf-lib`，但因为放在 `plugins/pdf-toolkit/` 目录下且未拆出独立核心包，导致 `local-runtime` 无法调用，CLI 与 MCP 缺失零依赖 PDF 合并/拆分/页码能力。
3. **反向依赖问题**：`packages/local-engines/package.json` 直接依赖 `@repo/plugin-image-optimize` 与 `@repo/plugin-image-privacy`，形成了底层引擎包反向依赖上层 UI 插件包的倒挂关系。
4. **分发包耦合**：`apps/local-runtime/scripts/build-npm.ts` 在构建 `dabang` CLI npm 包时强制拷入完整的 `apps/studio/dist` 静态文件，导致无头 Agent/CI 用户安装 CLI 时被迫下载整个前端 SPA。

---

## 4. 跨平台兼容性盘点（Windows / macOS / Linux）

| 维度                              | Linux                | macOS                | Windows                                         | 现状与风险                                                                                                                                          |
| --------------------------------- | -------------------- | -------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 运行时执行（Node 20+ / Bun 1.3+） | ✅ CI 实测           | ⚠️ 代码兼容，无 CI   | ⚠️ 代码兼容，无 CI                              | `cli.ts` 兼容 Bun.serve 与 `@hono/node-server`                                                                                                      |
| 路径安全（`WorkspaceGuard`）      | ✅                   | ✅                   | ✅（已处理大小写不敏感与盘符拦截）              | `hardening.test.ts` 在当前 Windows 环境全绿                                                                                                         |
| 子进程安全（`spawnSafe`）         | ✅                   | ✅                   | ⚠️ 有限制                                       | `process.ts:62` 主动禁止 Windows `.cmd/.bat`（防 shell 注入），但导致 npm 全局安装的 CLI 工具（如 `playwright.cmd`）无法通过 `cli` Adapter 直接拉起 |
| 外部工具安装指引                  | `apt`                | `brew`               | `winget` / 手动下载                             | `whisper.cpp` 在 Windows 无包管理器一键安装，仅给 GitHub Releases 链接                                                                              |
| 文件权限与 Watch Folder           | `0o600` + `fs.watch` | `0o600` + `fs.watch` | `chmod` best-effort + `fs.watch` + 30s 轮询兜底 | 跨平台防御设计良好                                                                                                                                  |
| CI 自动化验证                     | ✅ `ubuntu-latest`   | ❌ 缺失              | ❌ 缺失                                         | **高风险盲区**：`.github/workflows/main.yml` 与 `release-npm.yml` 均只跑 Ubuntu                                                                     |

---

## 5. 测试、构建与发布流程盘点

- **测试覆盖**：全仓共 **221 个单元/组件测试文件**（Vitest 4 多项目工作区配置于 `vitest.config.ts`）。本次评估实测执行 `bunx vitest run apps/local-runtime packages/local-engines packages/workflow-core`：**31 个测试文件、206 项测试全部通过（1 skipped），耗时 2.06s**。
  - 测试分布亮点：`apps/studio` (34)、`plugins/pdf-toolkit` (26)、`plugins/image-mosaic` (17)、`packages/workflow-core` (16)、`apps/local-runtime` (9，含 14 项安全加固测试)。
- **构建与发布**：
  - `release-npm.yml`：监听 `cli-v*` Tag，执行版本号一致性检查 → `tsc --build` → 单元测试 → Studio 构建 → `build-npm.ts` 单文件 ESM 打包 → Node.js 隔离 tarball 冒烟测试（验证 CLI、`adapters list`、`skill status`、`serve`、API、404 静态过滤）→ npm OIDC Trusted Publishing（带 `--provenance`）+ GitHub Release。
  - `infra/docker/local-runtime.Dockerfile`：多阶段构建 `core`（轻量）与 `media-ai`（预装 FFmpeg + 编译 `whisper-cli`）。
  - `main.yml` / `deploy.yml`：全仓 lint/format/typecheck/test/build，支持 Cloudflare Workers 部署。

---

## 6. 已知技术债务与安全/架构缺陷（代码实证）

以下为审计源码直接发现的具体缺陷，需在重构阶段优先处理：

1. **缺陷 P0 — `local-http` 声明式适配器仅有 Schema，无运行时执行器**：
   - `packages/local-engines/src/adapters/manifest-schema.ts` 定义了 `localHttpAdapterManifestSchema`。
   - 但 `apps/local-runtime/src/harness/registry.ts:206-215` 对 `local-http` 未做探测直接标记 `available: true`，且 `runRecipeDagForItem`（第 415–473 行）仅有 `cli` 与 `external-mcp` 执行分支，调用 `local-http` 能力会直接落入 `default: throw failure("unknown_capability")`。
2. **缺陷 P0 — 双执行器代码重复**：
   - `apps/local-runtime/src/jobs/runner.ts`（611 行）与 `harness/registry.ts`（839 行）重复实现了同一批 8 个原生能力的调用与参数解析，且 MCP 单能力工具只走 `runner.ts`、Recipe 走 `registry.ts`，维护成本翻倍且行为易漂移。
3. **缺陷 P0 — `batch: "all"` 与 `file-set` 尚未接入 `JobManager`**：
   - `packages/workflow-core/src/recipe.ts` 与 `kinds.ts` 已定义 `batch: "all"` 和 `file-set`，但 `JobManager.pump()`（`manager.ts:249`）固定按单文件串行循环，无法执行多文件聚合操作（如 PDF 合并、多图拼图、双截图对比）。
4. **缺陷 P1 — 声明式适配器未暴露为独立 MCP Tool / CLI 直调命令**：
   - `McpRegistryBridge.registerAll()` 仅将 8 个静态 `NATIVE_CAPABILITY_DESCRIPTORS` 注册为 MCP Tool，5 个内置声明式适配器（`qpdf`、`ocrmypdf`、`imagemagick`、`pandoc`、`tesseract`）只能通过编写 YAML 调用 `dabang_run_recipe`，增加了 Agent 调用成本。
5. **缺陷 P1 — `plugins/image-optimize` Rust/Wasm 为预编译静态提交，CI 未重编**：
   - 存在供应链可复现性债务（ADR-002 遗留）。
6. **缺陷 P1 — Docker 镜像 GPL 许可证标注不准确**（见第 7 节）。
7. **缺陷 P2 — Monorepo 职责混杂**：
   - 同一仓库中 `apps/api` / `apps/app` / `apps/email` / `db/` 与 Dabang Local 共享依赖锁定与 CI 流程，`main.yml` 每次 PR 都需构建无关的 SaaS 模板。

---

## 7. 第三方组件开源许可证与商业分发审计

### 7.1 项目自身与核心 JS/Wasm 依赖（安全，商业友好）

| 组件                                                           | 许可证               | 使用方式            | 商业分发限制                                                         |
| -------------------------------------------------------------- | -------------------- | ------------------- | -------------------------------------------------------------------- |
| Dabang Local Core（本仓）                                      | **MIT**              | 源码与 npm 包       | **注意**：MIT 协议允许他人自由去锁；商业 Pro 能力不可直接放入 MIT 包 |
| `hono`, `zod`, `fflate`, `exifr`, `pdf-lib`, `onnxruntime-web` | **MIT**              | npm 依赖            | 保留版权声明即可商业分发                                             |
| `yaml`                                                         | **ISC**              | npm 依赖            | 保留版权声明即可商业分发                                             |
| `pdfjs-dist`, `@jsquash/webp`                                  | **Apache-2.0**       | npm / Wasm 依赖     | 需保留 NOTICE/LICENSE 声明，商业友好                                 |
| `dabang-local-image-wasm` (Rust `image`, `wasm-bindgen`)       | **MIT / Apache-2.0** | 自研 Wasm           | 完全商业友好                                                         |
| `mediabunny` (`@repo/video-core`)                              | **MPL-2.0**          | 浏览器插件依赖      | 文件级弱传染；修改其源码需开源，调用其库无传染性                     |
| `whisper.cpp` 及 GGML 模型                                     | **MIT**              | 外部二进制/模型下载 | 商业友好                                                             |

### 7.2 外部本地 CLI 工具（需严格遵守分发边界）

| 工具            | 许可证                          | 当前集成方式                        | 商业风险与红线                                                                                                                                                                                                                                                                            |
| --------------- | ------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `qpdf`          | **Apache-2.0**                  | 外部 CLI 子进程                     | 商业极友好；可随商业发行版按需下载/捆绑（保留声明）                                                                                                                                                                                                                                       |
| `tesseract`     | **Apache-2.0**                  | 外部 CLI 子进程                     | 商业友好；语言包 `tessdata_fast` 为 Apache-2.0                                                                                                                                                                                                                                            |
| `ImageMagick 7` | **ImageMagick (类 Apache-2.0)** | 外部 CLI 子进程                     | 子进程调用安全；若打包需警惕其委托库（如 Ghostscript 为 AGPL！）                                                                                                                                                                                                                          |
| `ocrmypdf`      | **MPL-2.0**                     | 外部 CLI 子进程                     | 子进程调用安全；依赖 Python/Ghostscript/Tesseract，建议由用户安装或独立可选环境                                                                                                                                                                                                           |
| `pandoc`        | **GPL-2.0-or-later**            | 外部 CLI 子进程                     | **红线：严禁随商业闭源包捆绑**；仅允许探测并子进程调用用户本机已安装版本                                                                                                                                                                                                                  |
| `ffmpeg`        | **LGPL-2.1+ 或 GPL-2.0/3.0**    | 外部 CLI 子进程 + Docker `media-ai` | **高危缺陷发现**：`infra/docker/local-runtime.Dockerfile:101` 将 Debian `apt install ffmpeg` 标注为 `LGPL-2.1+`，**但 Debian 官方仓库的 `ffmpeg` 编译开启了 `--enable-gpl`（含 `libx264`/`libx265`）**，整镜像受 GPL 约束！必须更正标签，且未来任何商业闭源打包不得内嵌 GPL 构建版 FFmpeg |
