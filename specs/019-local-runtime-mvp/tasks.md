---
description: "019 Local Runtime MVP 与内置 MCP Server 的垂直切片实现任务清单"
---

# Tasks: Local Runtime MVP 与内置 MCP Server（019）

**输入规格**: `specs/019-local-runtime-mvp/spec.md`  
**实现计划**: `specs/019-local-runtime-mvp/plan.md`  
**架构决议**: `docs/adr/003-local-runtime-platform.md`  
**状态总账**: `specs/README.md`

> 估算基线（按 `specs/README.md` 平台级能力口径）：合计约 **10–14 个工作日**，按 6 个垂直切片推进；每个 Phase 结束时保证 `bun run test` 与 `bun studio:build` 全绿。

---

## Phase 1：`workflow-core` 契约扩展（1 天）

> 先扩展共享契约且保证 `018` 浏览器测试零回归，后续 `local-engines`、`local-runtime`、`studio` 全部基于此契约并行开发。

- [x] **T001** 扩展 `packages/workflow-core` 的 `Kind`、错误码与 `Capability` 运行环境声明
      **做什么**：
  - 在 `kinds.ts` 新增 `file-ref`、`subtitles`、`text` 类型（保持 `bytes` / `image` 原样）；
  - 在 `capability.ts` 新增可选 `runtime?: "any" | "browser-only" | "native-only"`、`requiredEngines`、`description`；
  - 在 `errors.ts` 新增 `engine_missing`、`ollama_unreachable`、`path_outside_workspace`、`process_failed`、`checksum_mismatch`、`unsupported_runtime`。
    **验收**：
  - [ ] 018 现有全部单测零修改通过（`bun run test`）
  - [ ] `@repo/workflow-core/browser` 入口不含任何 `node:*` / `bun:*` 导入
        **涉及**：`packages/workflow-core/src/{kinds,capability,errors}.ts`
        **预估**：3h

- [x] **T002** [P] 新增 `ExecutionBackend` 接口与 3 条多媒体内置模板元数据
      **做什么**：
  - 新增 `packages/workflow-core/src/backend.ts`（`BackendMode`、`JobProgressEvent`、`ExecutionBackend`）；
  - 新增 `packages/workflow-core/src/templates/native-media.ts`，按 OQ-001 定义 `video-subtitles-local`、`video-subtitles-translate`、`audio-meeting-notes` 三条模板声明与校验单测。
    **验收**：
  - [ ] 模板声明完整覆盖 `requiredEngines`、`runtime: "native-only"` 与 Zod 选项 Schema
  - [ ] 单测通过且 `tsc --build` 无报错
        **涉及**：`packages/workflow-core/src/backend.ts`, `packages/workflow-core/src/templates/native-media.ts`
        **预估**：4h ｜ **依赖**：T001

---

## Phase 2：`packages/local-engines` 引擎适配与安全下载层（3 天）

- [x] **T003** 建立 `packages/local-engines` 包骨架（Open-Core MIT）
      **做什么**：创建 `package.json`（`@repo/local-engines`, `license: "MIT"`）、`tsconfig.json`、`vite.config.ts`、`index.ts` 与 `src/types.ts`；确认根 `vitest.workspace.ts` 自动纳管测试。
      **验收**：
  - [ ] `bun install` 与 `bun run test` 正确识别新包
  - [ ] `npx tsc -b` 通过
        **涉及**：`packages/local-engines/*`
        **预估**：1.5h ｜ **依赖**：T001

- [x] **T004** 实现安全子进程执行器 `spawnSafe` 与校验下载器 `downloader`
      **做什么**：
  - `src/process.ts`：封装 `Bun.spawn([...argv])`（禁止 shell 拼接），绑定 `AbortSignal` 与进程退出清理钩子（`SIGTERM` → 3s 超时 `SIGKILL`），支持 stderr 逐行回调；
  - `src/downloader.ts` & `src/manifest.ts`：流式下载至 `.part` 文件并同步计算 SHA-256，校验通过原子 `rename` 到 `~/.dabang/engines/` 或 `~/.dabang/models/`，失败立即删临时文件并抛 `checksum_mismatch`。
    **验收**：
  - [ ] 单测覆盖：含空格/特殊字符文件名无命令注入、Abort 后子进程被可靠终止、SHA-256 匹配与篡改拦截
        **涉及**：`packages/local-engines/src/{process,downloader,manifest,config}.ts`
        **预估**：5h ｜ **依赖**：T003

- [x] **T005** [P] 实现 `ffmpeg` 引擎适配器与能力封装
      **做什么**：`src/adapters/ffmpeg.ts` 实现 `detect`（环境变量 → PATH → `~/.dabang/engines/ffmpeg/`）、版本/许可证识别、抽 16kHz mono WAV（`ffmpeg.extract-audio`）、字幕封装/烧录（`ffmpeg.mux-subtitles`）、本地转码（`ffmpeg.transcode`）及进度解析。
      **验收**：
  - [ ] Mock 单测覆盖探测回退顺序、参数数组构造与进度解析
  - [ ] 本机装有 `ffmpeg` 时集成测试通过
        **涉及**：`packages/local-engines/src/adapters/ffmpeg.ts`
        **预估**：5h ｜ **依赖**：T004

- [x] **T006** [P] 实现 `whisper-cpp` 引擎适配器与模型管理
      **做什么**：`src/adapters/whisper-cpp.ts` 实现 `detect`（PATH `whisper-cli`/`whisper-cpp` → `~/.dabang/engines/whisper-cpp/`）、加速后端识别、扫描 `~/.dabang/models/whisper/ggml-*.bin`、调用执行并解析进度百分比、输出标准 `subtitles`（SRT / VTT）。
      **验收**：
  - [ ] Mock 单测覆盖模型列表扫描、进度解析、取消终止与缺模型错误码
        **涉及**：`packages/local-engines/src/adapters/whisper-cpp.ts`
        **预估**：5h ｜ **依赖**：T004

- [x] **T007** [P] 实现 `subtitles.ts` 分块引擎与 `ollama-compat` 本地 LLM 适配器
      **做什么**：
  - `src/subtitles.ts`：SRT/VTT 解析、按 20–30 条分块、严格 ID 对齐校验与降级拆块重试；
  - `src/adapters/ollama-compat.ts`：探测 `127.0.0.1:11434`（Ollama）与 `127.0.0.1:1234`（LM Studio）+ 白名单端点，拉取可用模型列表，实现 `llm.translate-subtitles` 与 `llm.summarize-transcript`。
    **验收**：
  - [ ] 单测覆盖：LLM 返回乱序/缺条/非 JSON 时的自动降级与时间轴 100% 完整性
  - [ ] Mock HTTP 单测覆盖 Ollama 与 LM Studio 两种接口形态及超时/取消处理
        **涉及**：`packages/local-engines/src/{subtitles,adapters/ollama-compat}.ts`
        **预估**：6h ｜ **依赖**：T004

- [x] **T008** 汇总注册 Native 能力与 OQ-003 无 DOM 图片能力
      **做什么**：
  - `src/capabilities/media.ts`：把 `ffmpeg` / `whisper-cpp` / `ollama-compat` 封装为带 Zod `optionsSchema`（字段含 `.describe()`，支持 `z.toJSONSchema`）的标准 `Capability`；
  - `src/capabilities/portable-image.ts`（OQ-003）：封装已有无 DOM 依赖的 `image-optimize`（Rust/Wasm）与 `image-privacy`（EXIF 清除）为 Native 可运行 `Capability`。
    **验收**：
  - [ ] 所有注册能力的 `z.toJSONSchema(cap.optionsSchema)` 均无报错产出合规 JSON Schema
  - [ ] 无 DOM 图片能力在 Bun 环境下通过端到端图片压缩与 EXIF 清除测试
        **涉及**：`packages/local-engines/src/capabilities/{media,portable-image}.ts`
        **预估**：4h ｜ **依赖**：T005, T006, T007

---

## Phase 3：`apps/local-runtime` 核心服务、安全护栏与作业队列（3 天）

- [x] **T009** 建立 `apps/local-runtime` 包骨架与安全中间件
      **做什么**：
  - 创建 `apps/local-runtime`（Open-Core MIT，`bin: { "dabang-local": "./src/cli.ts" }`）；
  - 实现 `security/workspace-guard.ts`（`realpath` 白名单、输出子目录隔离、防符号链接逃逸与空字节注入）；
  - 实现 `security/auth.ts`（一次性会话 Token、`timingSafeEqual`、Host 防 DNS Rebinding、Origin 校验）与 `security/proxy-allowlist.ts`；
  - 实现 `config.ts`（`--host 0.0.0.0` 未配 Token 拒绝启动）与 `license/offline-verify.ts`（复用 017 ES256 公钥离线验签）。
    **验收**：
  - [ ] 安全测试矩阵 100% 通过（`..` 穿越、symlink 指向白名单外、错误 Host、缺 Token、非 loopback 无 Token 启动拒绝）
        **涉及**：`apps/local-runtime/src/{config,security/*,license/*}.ts`
        **预估**：6h ｜ **依赖**：T003

- [x] **T010** 实现作业队列 `JobManager` 与 Native 工作流运行器
      **做什么**：
  - `src/jobs/manager.ts`：默认 `concurrency = 1` 串行执行、SSE 事件推送、取消信号传播、单文件失败不影响整批、临时 WAV 目录自动回收（含 `SIGINT`/`SIGTERM` 钩子）；
  - `src/jobs/runner.ts`：执行 3 条内置媒体模板与单能力调用，产物落盘至授权目录 `dabang-output/<jobId>/`。
    **验收**：
  - [ ] 单测覆盖：多文件批处理、中间文件自动清理、单文件异常隔离、取消后无子进程与临时目录残留
        **涉及**：`apps/local-runtime/src/jobs/{manager,runner}.ts`
        **预估**：6h ｜ **依赖**：T008, T009

- [x] **T011** 实现 Hono HTTP / SSE API、Studio 静态托管与 CLI 入口
      **做什么**：
  - `src/server/routes/{runtime,workspace,engines,jobs}.ts` 实现 FR-009 全部 `/api/v1/*` 端点；
  - `src/server/static.ts` 托管 `apps/studio/dist` 并向 `index.html` 注入 `<meta name="dabang-runtime" content="local">`，同时支持 `--dev-proxy`；
  - `src/cli.ts` 实现 `serve`、`doctor` 子命令（`mcp` 在 Phase 4 挂载）与 `--presets` 加载。
    **验收**：
  - [ ] Hono `app.request()` 集成测试覆盖全部端点与未鉴权拦截
  - [ ] `dabang-local doctor --json` 与 `dabang-local serve --dir <tmp>` 可在本机正常启动
        **涉及**：`apps/local-runtime/src/{cli,server/**}.ts`
        **预估**：6h ｜ **依赖**：T010

---

## Phase 4：内置对外 MCP Server（合并原 `020`）（2 天）

- [x] **T012** 实现 MCP 工具桥接器 `registry-bridge.ts` 与核心协议 `server.ts`
      **做什么**：
  - 把 `dabang_list_workspace_files`、`dabang_list_engines`、所有注册的 Native `Capability`（含 OQ-003 图片能力）与 3 条内置模板映射为 MCP Tools（`inputSchema` 自动来自 `z.toJSONSchema`）；
  - 工具调用经同一个 `WorkspaceGuard` 与 `JobRunner` 执行，返回结构化 JSON（输出相对路径、耗时、摘要，不回传大文件 Base64）；
  - 支持读取 `--presets` 导出的 017 预设文件。
    **验收**：
  - [ ] MCP 协议单测覆盖 `initialize`、`tools/list`、`tools/call`、参数校验报错与 `path_outside_workspace` 拦截
        **涉及**：`apps/local-runtime/src/mcp/{server,registry-bridge}.ts`
        **预估**：6h ｜ **依赖**：T010

- [x] **T013** 实现 stdio（`dabang-local mcp`）与 Streamable HTTP（`/mcp`）双传输
      **做什么**：
  - `src/mcp/stdio.ts`：接入 `dabang-local mcp --dir ...`，强制所有日志写 `stderr`，保证 `stdout` 纯净 JSON-RPC；
  - `src/mcp/http.ts`：挂载 `/mcp` 到 Hono 安全中间件之后（复用 Bearer Token 与 Host/Origin 校验）。
    **验收**：
  - [ ] 子进程测试验证 `dabang-local mcp --dir <tmp>` stdout 零杂音、正常完成一次 `tools/list` 与图片/媒体工具调用
  - [ ] HTTP `/mcp` 端点测试通过鉴权与调用验证
        **涉及**：`apps/local-runtime/src/mcp/{stdio,http}.ts`, `apps/local-runtime/src/cli.ts`
        **预估**：4h ｜ **依赖**：T011, T012

---

## Phase 5：`apps/studio` 双端适配与 `/engines` 页面（2.5 天）

- [x] **T014** 实现 Runtime 模式识别与 `LocalRuntimeBackend`
      **做什么**：
  - `apps/studio/lib/runtime-client.ts`：通过 `<meta name="dabang-runtime" content="local">` 精确判断 Local Mode（Browser Mode 下零多余请求），处理 URL `?token=` 一次性提取、写入 `sessionStorage` 并清除地址栏 token；
  - `apps/studio/lib/backends/local-runtime-backend.ts`：实现 `ExecutionBackend`，对接 `/api/v1/jobs`、SSE 进度流与取消接口。
    **验收**：
  - [ ] 单测覆盖 Browser Mode 默认零 `/api/v1` 请求、Local Mode Token 提取与地址栏脱敏、SSE 进度事件解析
        **涉及**：`apps/studio/lib/runtime-client.ts`, `apps/studio/lib/backends/local-runtime-backend.ts`
        **预估**：5h ｜ **依赖**：T002, T011

- [x] **T015** [P] 新增「本地引擎」页面 `/engines` 与顶部运行模式徽章
      **做什么**：
  - `apps/studio/routes/engines.tsx`：展示 `ffmpeg` / `whisper-cpp` / `ollama-compat` 状态、加速后端、已装模型、按需下载按钮与进度条；Browser Mode 下展示 Local Runtime 介绍与一键复制启动命令；
  - `apps/studio/routes/__root.tsx`：增加运行模式状态徽章与 `/engines` 导航入口，补齐 en / zh 双语词条。
    **验收**：
  - [ ] 组件测试覆盖 Browser Mode 与 Local Mode 两种视图、下载确认交互与错误码本地化显示
        **涉及**：`apps/studio/routes/engines.tsx`, `apps/studio/routes/__root.tsx`, `packages/i18n/*`
        **预估**：5h ｜ **依赖**：T014

- [x] **T016** 适配工作流运行页支持工作区目录选文件、OQ-001 双模板引导与 Browser Mode 转化卡
      **做什么**：
  - `apps/studio/components/WorkspaceFilePicker.tsx`：Local Mode 下直接从授权目录勾选视频/音频文件；
  - `apps/studio/components/NativeOnlyBanner.tsx`：Browser Mode 访问 `native-only` 模板时展示一键 `bunx` / Docker 指引与 GitHub 源码链接；
  - `apps/studio/routes/workflows/`: 合并展示 018 图片模板与 019 媒体模板；当运行 `video-subtitles-translate` / `audio-meeting-notes` 缺 Ollama 时按 OQ-001 给出清晰配置提示与跳去 `video-subtitles-local` 的快捷按钮。
    **验收**：
  - [ ] 组件测试覆盖工作区文件勾选、缺 Ollama 阻断与快捷切换、Browser Mode 转化卡渲染
  - [ ] `bun studio:build` 成功且 018 首屏性能预算无回归（根入口零新增重型依赖）
        **涉及**：`apps/studio/components/{WorkspaceFilePicker,NativeOnlyBanner}.tsx`, `apps/studio/routes/workflows/*`
        **预估**：6h ｜ **依赖**：T014, T015

---

## Phase 6：Docker 打包、端到端实测与文档交付（1.5 天）

- [x] **T017** [P] 编写多阶段 Docker 镜像（`core` / `media-ai`）与 `docker-compose.local.yml`
      **做什么**：
  - `infra/docker/local-runtime.Dockerfile`：多阶段构建 `target=core` 与 `target=media-ai`（预装 LGPL `ffmpeg` + `whisper-cli`，按 OQ-002 不内置模型文件，挂载 `/models`）；
  - `infra/docker/docker-compose.local.yml`：默认 `127.0.0.1:4173:4173`、挂载 `/workspace` `/models` `/config`、配置 `host.docker.internal` 连宿主机 Ollama，并附离线模型预置与局域网鉴权说明注释。
    **验收**：
  - [ ] `docker build --target core` 与 `docker build --target media-ai` 均构建成功
  - [ ] 容器内验证 `/workspace` 挂载读写、无内置模型膨胀、正确识别宿主机或隔离环境
        **涉及**：`infra/docker/local-runtime.Dockerfile`, `infra/docker/docker-compose.local.yml`
        **预估**：5h ｜ **依赖**：T011, T016

- [x] **T018** [P] 编写 `apps/local-runtime/README.md` 与根 `package.json` 便捷脚本
      **做什么**：
  - 英文为主、含中文摘要的 README：CLI 参数、Docker 一键启动、Claude Code / Cursor MCP 配置片段（stdio & HTTP）、安全模型与 Open-Core 许可证说明；
  - 根 `package.json` 增加 `local:dev` / `local:build` / `local:test` / `local:docker` 脚本。
    **验收**：
  - [ ] 新开发者仅照 README 可在 3 分钟内跑通 CLI 或 Docker 与 MCP 接入
        **涉及**：`apps/local-runtime/README.md`, `package.json`
        **预估**：2h ｜ **依赖**：T013, T017

- [ ] **T019** 全链路端到端实测与回归验证（生成 `verification.md`）
      **做什么**：
  - CLI E2E：真实视频跑通 `video-subtitles-local`、`video-subtitles-translate`（对接本机 Ollama）与中途取消验证（确认无僵尸进程与临时文件残留）；
  - MCP E2E：实测 stdio 与 `/mcp` HTTP 的工具列表、视频字幕调用、OQ-003 图片优化调用与越界路径拦截；
  - Docker E2E：启动 `docker-compose.local.yml` 在挂载卷内完成一次端到端任务；
  - Browser 回归：`bun run test`、`bun studio:build` 与 018 图片模板回归；
  - 产出 `specs/019-local-runtime-mvp/verification.md` 并同步 `specs/README.md` 状态。
    **验收**：
  - [ ] 规格书第 9 节 DoD 全部勾选通过
  - [ ] `bun run lint`、`bun run test`、`bun studio:build` 全绿
        **涉及**：`specs/019-local-runtime-mvp/verification.md`, `specs/README.md`
        **预估**：5h ｜ **依赖**：T016, T017, T018
