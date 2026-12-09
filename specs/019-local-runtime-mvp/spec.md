# Feature Specification: Local Runtime MVP 与内置 MCP Server（019）

**Feature Branch**: `019-local-runtime-mvp`  
**Created**: 2026-12-10  
**Status**: In Progress（OQ-001~003 已定稿，2026-12-10 进入实现阶段）  
**Depends on**: `017-pro-license`（离线 ES256 验签与预设 JSON 约定）、`018-workflows-templates`（`packages/workflow-core` 的 `Capability` 契约与模板结构）、`docs/adr/003-local-runtime-platform.md`  
**Followed by**: `020`（自定义工作流编辑器，Pro，双端共享）、`021`（Tauri v2 桌面客户端）  
**Input**: 「基于 ADR-003 双轨漏斗架构，先交付可自托管的 Bun CLI / Docker Local Runtime，托管现有 Studio 前端，以本地 AI 多媒体自动化流水线（FFmpeg + whisper.cpp + Ollama）为 v1 必杀楔子，并将原 020 MCP Server 合并内置。」

> 给实现者：先读 `docs/adr/003-local-runtime-platform.md`、`packages/workflow-core/src/{capability,kinds,runner,workflow}.ts`、`packages/plugin-sdk/src/manifest.ts` 与 `packages/plugin-sdk/src/presets/`。  
> 测试命令 **`bun run test`**（不是 `bun test`）；在 `apps/studio` 内新增的、会被测试导入的代码一律使用相对路径，不用 `@/`。

---

## 1. 背景

`018` 已在浏览器内跑通工作流引擎与图片模板，证明了 `Capability + Workflow` 架构的可行性。但在向更广义的“本地能力工作空间”（大视频处理、语音转字幕、本地大模型翻译/摘要、本地文件夹批处理与 Agent 接入）演进时，纯浏览器沙箱遇到明显天花板：

- Wasm 内存上限与单页签生命周期无法稳定处理数百 MB~数 GB 的音视频批量任务；
- 无法直接调用本机原生硬件加速引擎（原生 FFmpeg、`whisper.cpp` Metal/CUDA、本机已运行的 Ollama / LM Studio）；
- 无法安全、低开销地原地读写用户本地工作目录。

按照 [ADR-003](../../docs/adr/003-local-runtime-platform.md)，本切片（019）交付 **Dabang Local Runtime MVP**：以 **Bun + Hono** 构建轻量可自托管本地守护进程（支持 `bunx` CLI 与 Docker），直接托管现有 `apps/studio` UI，提供第一批 3 个原生引擎适配器与多媒体 AI 模板，并内置对外 **MCP Server**（合并原 `020`）。

---

## 2. 目标

1. **一套前端，双后端运行**：在 `packages/workflow-core` 中抽象 `ExecutionBackend` 与大文件引用类型 `file-ref`，让 `apps/studio` 无缝识别并运行在 **Browser Mode**（`app.dabang.dev`）和 **Local Runtime Mode**（`dabang-local`）。
2. **新包 `packages/local-engines`（Open-Core，MIT）**：提供统一的外部引擎适配器契约与首批 3 个引擎：
   - `ffmpeg`（音视频转码、抽音轨、字幕烧录/封装）
   - `whisper-cpp`（本地语音转文字，输出 SRT / VTT / JSON）
   - `ollama-compat`（直连本机 Ollama / LM Studio 等 OpenAI 兼容本地接口，支持字幕翻译与文稿摘要）
3. **新应用 `apps/local-runtime`（Open-Core，MIT）**：
   - CLI 命令：`dabang-local serve`（启动本地服务并托管 Studio）、`dabang-local mcp`（stdio MCP 模式）、`dabang-local doctor`（环境体检）；
   - Docker 交付：提供 `core`（轻量）与 `media-ai`（预装 `ffmpeg` + `whisper.cpp`）两个镜像构建目标与 `docker-compose.yml`；
   - 默认拒绝的安全边界：显式工作目录白名单、默认仅绑定 `127.0.0.1`、一次性会话 Token、防 DNS Rebinding、本地代理白名单。
4. **v1 必杀内置模板（免费运行）**：
   - `video-subtitles-local`：视频/音频 → FFmpeg 抽音频（16kHz mono WAV）→ `whisper.cpp` 生成字幕 → 导出 SRT / VTT；
   - `video-subtitles-translate`：视频/音频 → FFmpeg 抽音频 → `whisper.cpp` 生成字幕 → 本机 Ollama / LM Studio 分批翻译为目标语言 → 导出双语/译文 SRT（可选 FFmpeg 软封装/烧录回视频）；
   - `audio-meeting-notes`：录音/视频 → FFmpeg 抽音频 → `whisper.cpp` 转写 → 本机 Ollama 生成结构化会议纪要 Markdown。
5. **内置对外 MCP Server（合并原 `020`）**：
   - 支持 `dabang-local mcp --dir <path>`（stdio）与运行时 `/mcp`（Streamable HTTP，需会话 Token）；
   - 自动将注册的 Native `Capability`、可移植图片能力及内置模板转成 MCP `tools/list`（`inputSchema` 由 Zod `optionsSchema` 经 `z.toJSONSchema` 生成）并执行 `tools/call`。

---

## 3. Non-Goals（本切片不做）

- **Tauri v2 桌面端打包、签名公证、系统托盘与 OS 右键菜单**：留待 `021`。
- **自定义工作流编辑器 UI（新建/增删步骤/拖拽排序）**：留待 `020`（Pro）。
- **消费外部任意本机 MCP Server 作为工作流节点（双向 MCP 的入站方向）**：留待 v2（`023+`）。
- **常驻文件夹自动监听（Watch Folder）与定时任务**：留待 `020/021`（Pro 自动化）；本切片只提供手动触发的工作目录批量运行，但作业调度层预留触发源扩展点。
- **内置 Python 运行时或打包 ComfyUI / PaddleOCR / TTS**：后续作为独立引擎适配器增量扩展。
- **用户账号、云端存储、默认遥测上报**。

---

## 4. User Scenarios

### US1 — 一行命令启动 Local Runtime 并打开 Studio（P1）

1. 用户在终端执行 `bunx dabang-local serve --dir ~/Videos/raw`（或运行 `docker compose up` 挂载 `/workspace`）。
2. CLI 打印已授权的工作目录、探测到的引擎状态摘要，以及带一次性会话 Token 的本机链接（`http://127.0.0.1:4173/?token=...`）。
3. 用户在浏览器打开该链接，前端自动交换/写入 `sessionStorage` 并清除 URL 中的 token 参数，界面顶部显示「Local Runtime 已连接 · 仅本机运行」。

**验收**：无需单独配置前端环境变量或反向代理，60 秒内即可进入工作台并浏览授权目录内的媒体文件。

### US2 — 引擎环境体检与按需下载静态包（P1）

1. 用户打开 Studio 内的「本地引擎（`/engines`）」面板（或在终端运行 `dabang-local doctor`）。
2. 系统自动检测：`ffmpeg`（PATH 或 `~/.dabang/engines/`）、`whisper-cli`（PATH 或 `~/.dabang/engines/`）、`Ollama`（默认 `http://127.0.0.1:11434`）与 `LM Studio`（默认 `http://127.0.0.1:1234`），逐项展示版本、加速后端（CPU / Metal / CUDA）与可用模型列表。
3. 若 `ffmpeg` 或 `whisper-cli` 未安装，面板展示清晰的安装指引与「一键下载到 `~/.dabang/engines/`」按钮（标注来源、许可证与体积）。用户明确点击后才开始下载，下载完成后校验 SHA-256，校验失败自动删除临时文件并报错。

**验收**：用户未主动点击下载前，Runtime 启动与健康检查对公网零请求（仅探测 `127.0.0.1` 白名单端口）。

### US3 — 批量跑通“本地视频出字幕 + 本地 LLM 翻译”流水线（P1）

1. 用户在 Local Mode 下打开模板「视频字幕与本地翻译」，从授权目录勾选 5 个 MP4 文件（单个可 >500 MB），选择 Whisper 模型（如 `ggml-small`）与本机 Ollama 已拉取的任意模型，设定目标语言为英文。
2. 点击「开始」，工作流逐文件执行：`ffmpeg.extract-audio` → `whisper.transcribe` → `llm.translate-subtitles` → 写出结果到授权目录下的 `dabang-output/<jobId>/`。
3. 界面实时展示每个文件的当前步骤与百分比进度；中间生成的临时 WAV 文件在单文件完成后自动清理。
4. 若第 3 个文件损坏，第 3 项标红并显示错误码，其余 4 个文件继续完成；用户可中途点击「取消」，正在运行的子进程立即收到 `SIGTERM` 终止，已完成的结果保留在输出目录。

**验收**：全程零公网数据上传；500 MB+ 视频稳定完成不 OOM；取消后无僵尸 `ffmpeg`/`whisper-cli` 子进程残留。

### US4 — 双轨漏斗：浏览器模式下的优雅引导（P2）

1. 用户直接访问公开网页版 `app.dabang.dev`（Browser Mode）。
2. 所有 018 图片模板照常在浏览器内免费运行；模板列表中同时展示「视频字幕与翻译」等 `native-only` 模板，标注 `Local Runtime` 徽章。
3. 点击该模板时，弹出清晰说明卡片：解释为何该流程需要本机原生引擎（大视频/原生 GPU/本机 Ollama），并提供一键复制的 `bunx` 命令、Docker Compose 片段及 GitHub 源码审计链接。

**验收**：`app.dabang.dev` 静态部署不受任何影响，首屏包体积不因 Local Runtime 逻辑显著增长。

### US5 — Claude Code / Cursor 通过内置 MCP 调用本地多媒体与图片能力（P1）

1. 用户在 Claude Desktop / Cursor / Claude Code 配置 stdio MCP：`dabang-local mcp --dir ~/Videos/raw`（或配置 Streamable HTTP 指向运行中的 `http://127.0.0.1:4173/mcp` 并携带 Bearer Token）。
2. Agent 调用 `tools/list`，获得标准 MCP 工具列表（含 `dabang_list_workspace_files`、原子能力如 `ffmpeg_extract_audio` / `whisper_transcribe` / `llm_translate_subtitles`、以及内置模板工具如 `workflow_video_subtitles_translate`），参数 Schema 自动来自 Zod `optionsSchema`。
3. Agent 调用 `workflow_video_subtitles_translate`，传入 `{ inputPath: "demo.mp4", targetLang: "en" }`。
4. Local Runtime 在白名单目录内执行并返回输出文件的相对路径、字幕片段摘要与耗时统计。

**验收**：无需再安装或维护独立 `@dabang/mcp` 包；与 Studio UI 共享 100% 同一份能力实现、参数校验与安全白名单。

### US6 — 严格的安全边界拦截（P1）

1. 任何客户端（HTTP API 或 MCP）传入 `../../etc/passwd`、指向白名单外目录的符号链接、未授权的绝对路径，均被 `WorkspaceGuard` 拦截并返回 `path_outside_workspace`。
2. 默认监听 `127.0.0.1`，所有 `/api/*` 与 `/mcp` 请求必须带有效会话 Token 且通过 Host / Origin 校验，否则返回 `401 unauthorized` 或 `403 forbidden_origin`。
3. 若用户在 NAS / 局域网显式传入 `--host 0.0.0.0`，CLI 强制要求同时配置 `--auth-token`（或 `DABANG_AUTH_TOKEN`），否则拒绝启动。

---

## 5. 架构设计与包边界

### 5.1 Monorepo 新增与改动目录

```text
packages/
├── workflow-core/            # 增量扩展：file-ref/text/subtitles Kind、runtime 标签、ExecutionBackend 接口
├── local-engines/            # 新增（Open-Core MIT）：EngineAdapter 契约 + ffmpeg / whisper-cpp / ollama-compat + 静态包校验下载器
apps/
├── studio/                   # 增量适配：Runtime 模式探测、LocalRuntimeBackend、/engines 页面、工作区目录选择器、native-only 引导
├── local-runtime/            # 新增（Open-Core MIT）：Bun + Hono 本地守护进程、CLI、Job 队列、WorkspaceGuard、内置 MCP Server
infra/
└── docker/
    ├── local-runtime.Dockerfile   # 多阶段：target=core / target=media-ai
    └── docker-compose.local.yml   # 开箱自托管示例
```

### 5.2 核心契约扩展（`packages/workflow-core`）

- **FR-001 扩展 `Kind`（向后兼容 018）**：
  - 保留 `"bytes"` 与 `"image"`，018 现有能力与单测零破坏；
  - 新增 `"file-ref"`：`{ kind: "file-ref"; path: string; name: string; mime: string; size: number }`（`path` 恒为相对工作目录的规范路径，避免大视频读入 JS 内存）；
  - 新增 `"subtitles"`：`{ kind: "subtitles"; name: string; format: "srt" | "vtt"; content: string; language?: string }`；
  - 新增 `"text"`：`{ kind: "text"; name: string; mime: "text/plain" | "text/markdown"; content: string }`。
- **FR-002 能力运行环境声明**：
  - `Capability` 新增可选字段 `runtime?: "any" | "browser-only" | "native-only"`（缺省 `"any"`，兼容 018）与 `requiredEngines?: readonly EngineId[]`（如 `["ffmpeg"]`、`["whisper-cpp"]`、`["ollama-compat"]`）。
- **FR-003 `ExecutionBackend` 抽象**：
  - `apps/studio` 统一面向 `ExecutionBackend` 接口编程：
    - `BrowserBackend`：封装 018 现有 Web Worker 运行器；
    - `LocalRuntimeBackend`：通过 HTTP + SSE 与 `apps/local-runtime` 通信，支持作业提交、实时进度订阅与取消。

### 5.3 引擎适配器与分级供应（`packages/local-engines`）

- **FR-004 统一 `EngineAdapter` 契约**：

  ```ts
  export type EngineId = "ffmpeg" | "whisper-cpp" | "ollama-compat";

  export type EngineStatus = {
    id: EngineId;
    kind: "binary" | "service";
    available: boolean;
    source: "system-path" | "managed-cache" | "local-service" | "missing";
    version?: string;
    accelerator?: "metal" | "cuda" | "vulkan" | "cpu" | "unknown";
    endpoint?: string;
    models?: readonly string[];
    installable: boolean;
    license: string;
    errorCode?: string;
  };
  ```

- **FR-005 `ffmpeg` 适配器**：
  - 探测顺序：`DABANG_FFMPEG_PATH` → 系统 `PATH` 中的 `ffmpeg` → `~/.dabang/engines/ffmpeg/` 托管二进制；
  - MVP 提供能力：`ffmpeg.extract-audio`（抽取 16kHz mono WAV 供 Whisper）、`ffmpeg.mux-subtitles`（软封装或烧录字幕回视频）、`ffmpeg.transcode`（本地压缩/分辨率调整，突破浏览器大视频上限）；
  - 许可证红线：托管下载清单仅指向 **LGPL / 非 GPL-only** 官方构建并附来源链接与 SHA-256，绝不将 GPL 二进制静态打包进闭源商业层。
- **FR-006 `whisper-cpp` 适配器**：
  - 探测顺序：`DABANG_WHISPER_PATH` → 系统 `PATH` 中的 `whisper-cli` / `whisper-cpp` → `~/.dabang/engines/whisper-cpp/`；
  - 模型目录：`~/.dabang/models/whisper/`（支持扫描用户已有的 `ggml-*.bin` 模型，并允许用户按需下载官方量化模型如 `ggml-tiny` / `ggml-base` / `ggml-small`，附体积提示与 SHA-256 校验）；
  - MVP 提供能力：`whisper.transcribe`（输入 `file-ref` 音频，输出 `subtitles` SRT/VTT 与分段时间戳，通过 stderr 解析实时上报百分比进度）。
- **FR-007 `ollama-compat` 适配器（本地 LLM 桥接）**：
  - **只探测对接，不内置下载大模型引擎**；
  - 默认自动探测 `http://127.0.0.1:11434`（Ollama，优先 `/api/tags` + `/v1/chat/completions`）和 `http://127.0.0.1:1234`（LM Studio，`/v1/models` + `/v1/chat/completions`）；
  - 允许用户在本地配置文件（`~/.dabang/config.json`）或环境变量中显式添加自定义 `localhost` / 局域网白名单端点；
  - MVP 提供能力：`llm.translate-subtitles`（按字幕条数分块翻译、保留时间轴结构、自动校验块对齐与重试）、`llm.summarize-transcript`（将转写文本整理为结构化 Markdown 纪要）。

### 5.4 Local Runtime 服务与 HTTP / SSE 协议（`apps/local-runtime`）

- **FR-008 CLI 命令设计**：
  - `dabang-local serve --dir <path> [--dir <path2>] [--port 4173] [--host 127.0.0.1] [--auth-token <token>] [--no-open] [--presets <file>]`
  - `dabang-local mcp --dir <path> [--dir <path2>] [--presets <file>]`（纯 stdio JSON-RPC，所有日志严禁写入 `stdout`，统一写 `stderr`）
  - `dabang-local doctor`（输出引擎探测、目录权限与建议修复命令，支持 `--json`）
- **FR-009 HTTP / SSE 端点（均在 `/api/v1` 下）**：
  - `GET /api/v1/runtime/info`：返回版本号、模式、授权工作区根目录列表、Pro License 状态（离线 ES256 验签结果）、可用能力清单；
  - `GET /api/v1/workspace/files?root=<id>&subdir=<rel>`：列出白名单目录内文件（仅返回相对路径、文件名、MIME、大小、修改时间）；
  - `GET /api/v1/engines`：返回全部引擎的实时 `EngineStatus`；
  - `POST /api/v1/engines/:id/install`（SSE 流）：仅当用户显式触发时下载托管二进制或 Whisper 模型，实时推送下载/校验进度；
  - `POST /api/v1/jobs`：提交内置模板或单能力批处理任务（入参经 Zod 校验，文件参数均为白名单内相对路径）；
  - `GET /api/v1/jobs/:id/events`（SSE 流）：推送单文件状态、步骤边界、子进程进度、错误码与最终输出相对路径；
  - `POST /api/v1/jobs/:id/cancel`：中止作业并向活跃子进程发 `SIGTERM`（超时 3s 补 `SIGKILL`），清理临时目录。
- **FR-010 静态资源托管**：
  - `apps/local-runtime` 生产构建时直接托管 `apps/studio/dist` 静态产物，并对 SPA 路由回退到 `index.html`；开发期支持 `--dev-proxy http://127.0.0.1:5173`。
- **FR-011 并发与资源控制**：
  - 作业队列默认串行处理重型 AI/视频文件（`concurrency = 1`，避免同时拉起多个 Whisper/FFmpeg 吃爆内存与显存），允许通过 `--concurrency` 显式调整；
  - 单文件中间产物（如临时 WAV）统一落盘于系统临时目录或 `.dabang-tmp/<jobId>/`，在单文件结束/失败/取消及进程退出信号（`SIGINT`/`SIGTERM`）时保证清理。

### 5.5 内置对外 MCP Server（合并原 `020`）

- **FR-012 传输协议**：
  - 支持 **stdio**（`dabang-local mcp`）与 **Streamable HTTP**（`serve` 模式下的 `/mcp`，受同一会话 Token 保护）。
- **FR-013 工具自动映射**：
  - 基础浏览工具：`dabang_list_workspace_files`（列出授权目录文件）、`dabang_list_engines`（查看引擎与模型就绪状态）；
  - 能力与模板工具：遍历已注册且 `runtime !== "browser-only"` 的 `Capability` 与内置 `WorkflowTemplate`，将 `optionsSchema` 经 `z.toJSONSchema()` 映射为 MCP `inputSchema`，补充 `inputPath` / `outputDir` 相对路径字段；
  - 所有工具返回值遵循结构化 JSON + 可读摘要，包含输出文件相对路径与处理统计，不把大体积二进制 Base64 塞进 MCP 响应。
- **FR-014 复用 017 预设与离线 License**：
  - 启动参数 `--presets <path>` 读取 017 导出的预设 JSON，MCP 工具与 Studio 均可按预设名引用参数；
  - 复用 017 的 ES256 公钥离线验签逻辑读取 `~/.dabang/license.json`；本切片（019）全部内置模板与基础 MCP 工具**免费可用**，为后续 `020` 自定义工作流与自动化 MCP 工具预留 Entitlement 钩子。

---

## 6. 安全与非功能要求（NFR）

- **NFR-001 路径逃逸零容忍（`WorkspaceGuard`）**：
  - 所有输入/输出路径必须先解析为绝对路径并通过 `fs.realpath` 解析符号链接（输出新建文件对其最近已存在父目录做 `realpath`），再严格校验其位于授权根目录前缀之内；禁止 `..` 越界、禁止空字节注入、禁止跨卷覆盖。
- **NFR-002 本地网络与跨站防护**：
  - 默认仅监听 `127.0.0.1`；
  - 强制校验 `Host` 头（仅允许 `127.0.0.1`、`localhost` 或显式配置的绑定地址，阻断 DNS Rebinding 攻击）；
  - 非 `GET` 与 `/api/v1/*`、`/mcp` 请求一律校验 `Authorization: Bearer <token>`（SSE 支持短期一次换票或 Header）与严格 `Origin` 白名单；
  - `--host 0.0.0.0` 未同时提供 `--auth-token` / `DABANG_AUTH_TOKEN` 时强制拒绝启动并退出非零码。
- **NFR-003 子进程安全**：
  - 调用 `ffmpeg` / `whisper-cli` 一律使用 `Bun.spawn([...argv])` 参数数组形式，**严禁 shell 字符串拼接**，彻底杜绝命令注入（文件名含空格、引号、`;`、`$()` 均必须安全处理）。
- **NFR-004 隐私与零默认外联**：
  - 不采集、不上传文件名、路径、字幕内容或日志；
  - 未经用户显式点击“下载引擎/模型”，Runtime 对公网零 HTTP 请求；
  - 本地 LLM 代理默认仅允许连接 `127.0.0.1` / `localhost`（用户显式在配置白名单中放行局域网 IP 除外）。
- **NFR-005 跨平台基线**：
  - MVP 官方支持并测试：macOS (Apple Silicon)、Linux (x64 / arm64，含 Docker)、Windows (WSL2 与原生 Windows 路径兼容单元测试)。
- **NFR-006 错误码国际化规范**：
  - Runtime 与引擎适配器仅输出结构化错误码（如 `engine_missing`、`ollama_unreachable`、`path_outside_workspace`、`process_failed`、`cancelled`），由 `apps/studio` 负责 en / zh 双语本地化提示（延续 016/018 约定）。
- **NFR-007 许可证合规**：
  - `packages/local-engines` 与 `apps/local-runtime` 以 MIT 协议开源（Open-Core）；不引入 AGPL 依赖；Docker `media-ai` 镜像完整声明所含第三方开源组件许可证（FFmpeg、whisper.cpp）。

---

## 7. 开源边界与商业化对照

| 模块 / 能力                                                               | 归属      | 授权                   | 说明                                             |
| :------------------------------------------------------------------------ | :-------- | :--------------------- | :----------------------------------------------- |
| `packages/workflow-core`、`packages/plugin-sdk`                           | Open-Core | MIT                    | 能力契约、工作流引擎、预设 Schema                |
| `packages/local-engines`、`apps/local-runtime`                            | Open-Core | MIT                    | 运行时内核、安全白名单、引擎适配器、内置基础 MCP |
| 内置多媒体模板（字幕/翻译/纪要）与单次批处理                              | 免费      | —                      | 恪守“永不限制免费用户的本地处理能力”             |
| 自定义工作流编辑器（`020`）、文件夹监听/定时自动化、桌面高级功能（`021`） | Pro       | 017 离线 ES256 License | 效率与组织能力变现                               |

---

## 8. 已定稿的设计细节（Open Questions，2026-12-10 确认）

- **OQ-001 字幕翻译默认策略（已定稿）**：拆成两个独立内置模板——`video-subtitles-local`（仅需 FFmpeg + whisper.cpp）与 `video-subtitles-translate`（需 FFmpeg + whisper.cpp + Ollama/LM Studio）。若运行翻译模板时未检测到可用本地 LLM，提交前阻止运行并展示本机 Ollama/LM Studio 配置指引与“改跑纯本地字幕模板”快捷入口。
- **OQ-002 Docker 镜像默认模型策略（已定稿）**：`media-ai` 镜像默认不将 Whisper 模型打进镜像层（保持镜像轻量与更新灵活），通过 `/models` 挂载卷持久化模型，并在 Studio `/engines` 面板提供按需下载与 SHA-256 校验，同时在 `docker-compose.local.yml` 注明离线预置方式。
- **OQ-003 018 图片能力接入 Local Runtime MCP 的范围（已定稿）**：MVP 首版同步注册已有无 DOM 依赖的图片能力（`image-optimize` Rust/Wasm 与 `image-privacy` EXIF 清除），使首版 MCP 即覆盖「图片 + 音视频 + 本地 LLM」三类高频本地场景；依赖 Canvas 的图片能力留待后续 Node Canvas 适配切片补齐。

---

## 9. 验收标准（Definition of Done）

- [ ] `bun run test` 全部通过，覆盖：`WorkspaceGuard` 路径逃逸与符号链接测试、`ExecutionBackend` 双端单测、FFmpeg/Whisper/Ollama 适配器（Mock + 集成）测试、子进程取消与临时文件清理测试、MCP `tools/list` 与 `tools/call` 契约测试、Host/Origin/Token 安全拦截测试。
- [ ] 本地 CLI 端到端实测：`bunx` / `bun run` 启动 `serve --dir`，打开托管的 Studio UI，完成 1 个真实视频的「抽音频 → Whisper 字幕 → Ollama 翻译」流水线与取消重试验证。
- [ ] MCP 端到端实测：使用 MCP Inspector 或 Claude Code 连接 `dabang-local mcp --dir`（stdio）与 `/mcp`（Streamable HTTP），成功列出工具并完成至少 1 次媒体处理调用与 1 次越界路径拦截验证。
- [ ] Docker 端到端实测：`docker compose -f infra/docker/docker-compose.local.yml up` 成功构建并启动 `media-ai` 镜像，在隔离挂载卷内完成字幕生成。
- [ ] 回归验证：`apps/studio` 纯浏览器静态构建（`bun studio:build`）正常，018 现有 5 个图片模板与首屏性能预算无回归。
- [ ] 文档齐备：提供英文为主、含中文摘要的 `apps/local-runtime/README.md`（CLI 参数、Docker 示例、MCP 客户端配置片段、安全模型说明）。
