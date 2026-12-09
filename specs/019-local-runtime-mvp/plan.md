# Implementation Plan: Local Runtime MVP 与内置 MCP Server（019）

**Spec**: `specs/019-local-runtime-mvp/spec.md`  
**ADR**: `docs/adr/003-local-runtime-platform.md`  
**Created**: 2026-12-10  
**Tech Stack**: Bun 1.3+, TypeScript 6.0 (repo), Hono, Zod 4 (`z.toJSONSchema`), React 19 + TanStack Router (`apps/studio`), Vitest 4, Docker (multi-stage)

---

## 1. 架构总览

本计划坚持 **“单前端 UI、双执行后端、单一能力契约、零默认外联”**：

```text
                       ┌──────────────────────────────────────┐
                       │         apps/studio (React SPA)      │
                       │  useExecutionBackend() + /engines    │
                       └──────────┬───────────────┬───────────┘
                     Browser Mode │               │ Local Mode (HTTP + SSE)
                                  ▼               ▼
                      ┌────────────────┐   ┌─────────────────────────────────────┐
                      │ BrowserBackend │   │ apps/local-runtime (Bun + Hono)     │
                      │ Web Worker     │   │ ┌─ Security: WorkspaceGuard + Token │
                      │ Wasm / WebGPU  │   │ ├─ JobQueue (concurrency=1, cancel) │
                      └───────┬────────┘   │ ├─ Static Host (apps/studio/dist)   │
                              │            │ └─ Built-in MCP (stdio & /mcp HTTP) │
                              │            └──────────────────┬──────────────────┘
                              ▼                               ▼
                 ┌──────────────────────────┐    ┌───────────────────────────────┐
                 │  packages/workflow-core  │◄───│    packages/local-engines     │
                 │  Capability / Kinds /    │    │  ffmpeg · whisper-cpp ·       │
                 │  ExecutionBackend /      │    │  ollama-compat · Downloader   │
                 │  Templates               │    └───────────────────────────────┘
                 └──────────────────────────┘
```

### 关键不变量（不可破坏）

1. **`018` 浏览器构建零回归**：`packages/workflow-core` 的浏览器入口（`@repo/workflow-core/browser`）绝不导入任何 Node/Bun 内置模块（`node:fs`、`node:path`、`node:child_process`），`apps/studio` 根入口保持路由级按需加载。
2. **安全边界全链路唯一源**：HTTP API 与内置 MCP Server 共用同一个 `WorkspaceGuard` 实例与同一个 `CapabilityRegistry`，不允许绕过校验直接读盘。
3. **无 Shell 注入**：全部外部二进制调用统一通过 `spawnSafe(executable, argv, { signal, cwd })`（底层 `Bun.spawn([...])`），禁止拼接 shell 字符串。
4. **stdio MCP 通道洁净**：`dabang-local mcp` 模式下，`stdout` 只允许写 JSON-RPC 帧；所有诊断日志强制路由到 `stderr`。

---

## 2. 分包设计与核心接口

### 2.1 `packages/workflow-core`（增量扩展，向后兼容 018）

#### 新增 / 改动文件

- `packages/workflow-core/src/kinds.ts`
- `packages/workflow-core/src/capability.ts`
- `packages/workflow-core/src/backend.ts`（新增）
- `packages/workflow-core/src/templates/native-media.ts`（新增：3 条多媒体内置模板元数据与步骤定义）
- `packages/workflow-core/src/errors.ts`（新增错误码：`engine_missing`、`ollama_unreachable`、`path_outside_workspace`、`process_failed`、`checksum_mismatch`、`unsupported_runtime`）

#### 类型扩展

```ts
// kinds.ts — 保留 "bytes" | "image"，新增大文件引用与文本/字幕流转类型
export type Kind = "bytes" | "image" | "file-ref" | "subtitles" | "text";

export type FileRefValue = {
  kind: "file-ref";
  rootId: string;
  /** 相对工作区根的 POSIX 规范路径，严禁以 / 或 .. 开头 */
  relPath: string;
  name: string;
  mime: string;
  size: number;
};

export type SubtitlesValue = {
  kind: "subtitles";
  name: string;
  format: "srt" | "vtt";
  content: string;
  language?: string;
};

export type TextValue = {
  kind: "text";
  name: string;
  mime: "text/plain" | "text/markdown";
  content: string;
};
```

```ts
// capability.ts — 向后兼容扩展
export type CapabilityRuntime = "any" | "browser-only" | "native-only";
export type EngineId = "ffmpeg" | "whisper-cpp" | "ollama-compat";

// Capability 新增可选元信息（018 现有能力不填时默认 runtime: "any"）
export type CapabilityMeta = {
  runtime?: CapabilityRuntime;
  requiredEngines?: readonly EngineId[];
  description?: string;
};
```

```ts
// backend.ts — 供 apps/studio 与 CLI 统一消费的后端契约
export type BackendMode = "browser" | "native-local";

export type JobProgressEvent =
  | { type: "item-start"; index: number; itemId: string }
  | {
      type: "step-start";
      index: number;
      stepIndex: number;
      stepCount: number;
      capabilityId: string;
    }
  | { type: "step-progress"; index: number; stepIndex: number; pct: number }
  | { type: "item-done"; index: number; outputs: readonly JobOutputRef[] }
  | { type: "item-error"; index: number; errorCode: string; message?: string }
  | { type: "job-done"; cancelled: boolean };

export type ExecutionBackend = {
  readonly mode: BackendMode;
  supportsTemplate(templateId: string): boolean;
  runTemplate(
    input: RunTemplateRequest,
    onEvent: (ev: JobProgressEvent) => void,
  ): Promise<JobHandle>;
};
```

---

### 2.2 `packages/local-engines`（新建，Open-Core MIT）

#### 目录结构

```text
packages/local-engines/
├── package.json              # "@repo/local-engines", license: "MIT"
├── tsconfig.json
├── vite.config.ts            # 供根目录 vitest.workspace.ts 自动发现
├── index.ts
└── src/
    ├── types.ts              # EngineAdapter, EngineStatus, ManagedAssetSpec
    ├── process.ts            # spawnSafe (Bun.spawn 封装 + AbortSignal SIGTERM->SIGKILL + stderr 解析)
    ├── downloader.ts         # SHA-256 流式下载校验器（写入 ~/.dabang/engines & ~/.dabang/models）
    ├── manifest.ts           # 各平台静态包与 Whisper ggml 模型官方清单（含 URL、SHA-256、license、体积）
    ├── config.ts             # ~/.dabang/config.json 读写（自定义本地 LLM 白名单等）
    ├── adapters/
    │   ├── ffmpeg.ts         # detect / extractAudio / muxSubtitles / transcode
    │   ├── whisper-cpp.ts    # detect / listModels / transcribe (解析进度百分比)
    │   └── ollama-compat.ts  # detect (11434 + 1234) / listModels / translateSubtitles / summarizeTranscript
    ├── capabilities/
    │   ├── media.ts          # 将 ffmpeg/whisper/ollama 封装为 workflow-core Capability + Zod optionsSchema
    │   └── portable-image.ts # OQ-003：复用无 DOM 依赖的 image-optimize (Rust/Wasm) & image-privacy
    └── subtitles.ts          # SRT/VTT 严格解析、分块重组与时间轴校验器（防 LLM 丢行/错位）
```

#### 关键实现要点

1. **`subtitles.ts`（字幕翻译可靠性核心）**：
   - 将 SRT 解析为编号条目数组 `{ index, start, end, text }[]`，按每批 20–30 条打包给本地 LLM（JSON 结构化映射 `{ id -> translatedText }`）；
   - 严格校验返回 ID 集合与输入一致，缺条或格式损坏时自动单次降级重试（缩小分块或单条回退），确保输出 SRT 时间轴 100% 不错位。
2. **`process.ts`（防僵尸进程）**：
   - 绑定 `AbortSignal` 与全局退出钩子（`SIGINT` / `SIGTERM`）；
   - 收到中止信号后先发 `SIGTERM`，设 `3000ms` 定时器，若进程未退出立即补 `SIGKILL` 并等待退出。
3. **`downloader.ts`（防部分写入与篡改）**：
   - 先下载至 `.part` 临时文件，同步流式计算 `SHA-256`；校验通过后 `chmod 0o755`（二进制）并原子 `rename` 到目标路径；校验失败立刻 `unlink` 并抛 `checksum_mismatch`。
4. **OQ-003 无 DOM 图片能力适配**：
   - 复用 `plugins/image-optimize` 现有 Rust/Wasm 核心与 `plugins/image-privacy` 的 EXIF 剥离函数（均以 `Uint8Array` 进出，无需 Canvas/DOM），封装为 `native-local` 可直接跑在 Bun 里的 `image.optimize-wasm` 与 `image.strip-exif` 能力，同时暴露给 MCP。

---

### 2.3 `apps/local-runtime`（新建，Open-Core MIT）

#### 目录结构

```text
apps/local-runtime/
├── package.json              # "@repo/local-runtime", bin: { "dabang-local": "./src/cli.ts" }, license: "MIT"
├── tsconfig.json
├── vite.config.ts
├── README.md
└── src/
    ├── cli.ts                # 子命令解析：serve / mcp / doctor
    ├── config.ts             # 运行参数校验（强制 --host 0.0.0.0 必须配 --auth-token）
    ├── security/
    │   ├── workspace-guard.ts # realpath 白名单校验、输出目录隔离、防符号链接逃逸
    │   ├── auth.ts            # 会话 Token（crypto.randomBytes(32)）、timingSafeEqual、Host/Origin 校验
    │   └── proxy-allowlist.ts # 本地服务（Ollama/LM Studio）出站白名单校验
    ├── license/
    │   └── offline-verify.ts  # 复用 017 ES256 公钥验签读取 ~/.dabang/license.json
    ├── jobs/
    │   ├── manager.ts         # 内存作业队列（默认 concurrency=1）、SSE 事件广播、临时目录生命周期管理
    │   └── runner.ts          # Native Workflow Runner（解析 file-ref、运行步骤、写回 dabang-output/<jobId>/）
    ├── server/
    │   ├── app.ts             # Hono 应用装配（所有 /api/v1/* 路由 + 静态托管 apps/studio/dist）
    │   ├── routes/
    │   │   ├── runtime.ts     # GET /api/v1/runtime/info
    │   │   ├── workspace.ts   # GET /api/v1/workspace/files
    │   │   ├── engines.ts     # GET /api/v1/engines, POST /api/v1/engines/:id/install (SSE)
    │   │   └── jobs.ts        # POST /api/v1/jobs, GET /api/v1/jobs/:id/events (SSE), POST /api/v1/jobs/:id/cancel
    │   └── static.ts          # Studio SPA 静态文件服务 & --dev-proxy
    └── mcp/
        ├── server.ts          # JSON-RPC 2.0 MCP Server 核心（initialize, tools/list, tools/call）
        ├── registry-bridge.ts # Capability + Built-in Templates -> MCP Tool（z.toJSONSchema）
        ├── stdio.ts           # dabang-local mcp（stdin/stdout 帧收发，日志全走 stderr）
        └── http.ts            # Hono /mcp Streamable HTTP 端点（挂载在安全中间件之后）
```

#### 安全边界细则

| 风险面                   | 防护实现                                                                                                                                                                                                                                                                                       |
| :----------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 目录穿越 / 符号链接逃逸  | `WorkspaceGuard.resolveRead(rootId, relPath)` 与 `resolveWrite(rootId, relPath)`：先 `path.resolve` 再 `fs.realpath`（写新文件对最近存在父目录做 `realpath`），严格验证 `realTarget === realRoot \|\| realTarget.startsWith(realRoot + path.sep)`；拒绝含 `\0` 路径。                          |
| DNS Rebinding            | Hono 中间件检查 `Host` header，仅允许 `127.0.0.1:<port>`、`localhost:<port>` 或显式 `--host` 指定的主机名。                                                                                                                                                                                    |
| 跨站 CSRF / 本地端口窃听 | 所有 `/api/v1/*` 与 `/mcp` 必须校验 `Authorization: Bearer <token>`（使用 `timingSafeEqual`）；浏览器打开 `/?token=...` 后前端立刻交换 HttpOnly/SameSite=Strict Session Cookie 或存入 `sessionStorage` 并 `history.replaceState` 抹掉 URL Token；SSE 校验同源 `Origin` + 一次性票据或 Cookie。 |
| 局域网裸奔               | `--host` 非 loopback 地址时，若未显式传入 `--auth-token` / `DABANG_AUTH_TOKEN`，CLI 直接打印安全错误并 `process.exit(2)`。                                                                                                                                                                     |
| SSRF（Ollama 代理）      | 仅允许连接 `127.0.0.1` / `localhost` / `[::1]` 以及 `~/.dabang/config.json` 中用户显式登记的受信任端点，禁止重定向到任意外部地址。                                                                                                                                                             |

#### 3 条内置模板（对应 OQ-001）

1. **`video-subtitles-local`**（需要：`ffmpeg` + `whisper-cpp`）
   - 步骤：`ffmpeg.extract-audio` → `whisper.transcribe` → 输出 `*.srt` / `*.vtt`
2. **`video-subtitles-translate`**（需要：`ffmpeg` + `whisper-cpp` + `ollama-compat`）
   - 步骤：`ffmpeg.extract-audio` → `whisper.transcribe` → `llm.translate-subtitles` → 可选 `ffmpeg.mux-subtitles` → 输出双语/译文 `*.srt`（及封装视频）
   - 缺 Ollama 时：前端提交按钮禁用，展示本地 LLM 配置提示与一键切换 `video-subtitles-local` 按钮。
3. **`audio-meeting-notes`**（需要：`ffmpeg` + `whisper-cpp` + `ollama-compat`）
   - 步骤：`ffmpeg.extract-audio` → `whisper.transcribe` → `llm.summarize-transcript` → 输出 `*.md` 会议纪要与原始转写文本。

---

### 2.4 `apps/studio`（增量适配，保持 Browser Mode 零破坏）

#### 新增 / 改动文件

- `apps/studio/lib/runtime-client.ts`：启动时检测当前是否由 `dabang-local` 托管（`GET /api/v1/runtime/info`，带 `sessionStorage`/Cookie Token；在 `app.dabang.dev` 静态托管时直接回落 Browser Mode，不产生 404 报错噪音——可通过注入 `<meta name="dabang-runtime" content="local">` 精确识别，零额外无效请求！）。
- `apps/studio/lib/backends/local-runtime-backend.ts`：实现 `ExecutionBackend`，对接 `/api/v1/jobs` 与 SSE 事件流。
- `apps/studio/routes/engines.tsx`（新增 `/engines` 路由）：展示 `ffmpeg` / `whisper-cpp` / `ollama-compat` 状态、本机可用模型、一键下载静态包/Whisper 模型按钮与实时进度条；Browser Mode 下展示 Local Runtime 介绍与一键启动指引。
- `apps/studio/components/WorkspaceFilePicker.tsx`：Local Mode 下直接浏览授权目录勾选文件（多选、按扩展名过滤、显示文件大小），避免把 1GB 视频读入浏览器内存。
- `apps/studio/components/NativeOnlyBanner.tsx`：Browser Mode 访问 `native-only` 模板时渲染双轨引导卡（`bunx` 命令 + Docker Compose 复制 + GitHub 审计链接）。
- `apps/studio/routes/__root.tsx` & `routes/workflows/`: 顶部增加运行模式徽章（`Browser Local` vs `Local Runtime`），模板列表合并展示 018 图片模板 + 019 媒体 AI 模板，并补充 `en` / `zh` 双语词条。

---

### 2.5 Docker 交付（`infra/docker/`，对应 OQ-002）

- **`infra/docker/local-runtime.Dockerfile`**：
  - `stage 1 (builder)`：基于 `oven/bun:1.3-alpine` 构建 `apps/studio` 静态包与 `apps/local-runtime`；
  - `stage 2 (target=core)`：轻量 Bun 运行时 + `apps/studio/dist` + `apps/local-runtime`，挂载 `/workspace` 与 `/models`，用户可自行映射引擎或仅跑图片/LLM 能力；
  - `stage 3 (target=media-ai)`：基于 Debian slim（兼顾 `whisper.cpp` 与 `ffmpeg` 动态库兼容），预装 `ffmpeg`（LGPL 构型）与编译好的 `whisper-cli`，默认**不打入 Whisper 模型文件**（OQ-002），通过挂载卷 `/models` 持久化。
- **`infra/docker/docker-compose.local.yml`**：
  - 预设 `/workspace`、`/models`、`/config` 三个挂载卷；
  - 默认 `127.0.0.1:4173:4173`，附 `extra_hosts: ["host.docker.internal:host-gateway"]` 以便容器内无缝连接宿主机 Ollama（`http://host.docker.internal:11434`），并提供显式注释说明局域网暴露与离线模型预置方式。

---

## 3. 测试与验证策略

1. **单元测试（Vitest，`bun run test`）**：
   - `packages/workflow-core`：新 `Kind` 校验、`Capability` 兼容性、018 全量测试回归；
   - `packages/local-engines`：SRT 解析与分块对齐/故障降级测试、`spawnSafe` 取消与超时强杀测试、`downloader` SHA-256 校验通过/失败删临时文件测试、3 个引擎适配器（Mock 子进程与 Mock HTTP）测试、OQ-003 无 DOM 图片能力单测；
   - `apps/local-runtime`：`WorkspaceGuard` 专项安全测试（`..`、绝对路径、符号链接逃逸、空字节、跨目录写）、Host/Origin/Bearer Token 鉴权测试、`--host 0.0.0.0` 无 Token 拒绝启动测试、JobQueue 串行/单文件失败继续/取消清理测试、MCP `initialize` / `tools/list` / `tools/call` 契约与越界拦截测试；
   - `apps/studio`：Runtime 模式识别测试（`<meta>` 开关）、`/engines` 渲染与安装交互测试、`native-only` 模板 Browser Mode 引导卡测试。
2. **端到端实测**：
   - CLI 实测：`bun run` 启动 `dabang-local serve --dir <fixture>`，在真实浏览器完成视频字幕与翻译流水线（含中途取消检查无残留子进程）；
   - MCP 实测：分别测试 stdio（`dabang-local mcp`）与 Streamable HTTP（`/mcp`）的工具发现、真实调用与越界拦截；
   - Docker 实测：构建并运行 `media-ai` 镜像，在挂载卷内完成端到端字幕生成；
   - 浏览器回归实测：`bun studio:build` 验证 018 静态包体积与页面无报错。

---

## 4. 风险与缓解

| 风险                                                             | 缓解措施                                                                                                                                                                                |
| :--------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 跨平台 `whisper.cpp` 预编译包命名与硬件后端差异大                | 探测优先复用本机 `PATH`（如 macOS `brew install whisper-cpp` 原生 Metal）；托管下载清单严格按 `os + arch` 显式列出并做 SHA-256 锁定，不支持的平台直接退化为明确的安装指引而不静默失败。 |
| 本地小参数 Ollama 模型翻译字幕时偶发破坏 JSON 或丢行             | `subtitles.ts` 使用严格 ID 键控 JSON + 数量/ID 完整性校验 + 自动降级拆小块重试，失败时保留已生成的原语言 SRT 文件避免白跑 Whisper。                                                     |
| `apps/studio` 误引入服务端/Node 依赖导致 Cloudflare 静态构建失败 | 严格划分包边界：`apps/studio` 只依赖 `@repo/workflow-core`（纯类型与浏览器安全代码），绝不直接 import `@repo/local-engines` 或 `@repo/local-runtime`；CI 增加 `bun studio:build` 门禁。 |
| Docker 容器内连不上宿主机 Ollama                                 | Compose 默认配置 `host.docker.internal:host-gateway`，文档与 `/engines` 面板明确提示 Ollama 监听与白名单端点配置。                                                                      |
