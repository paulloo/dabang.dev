# Feature Specification: AI-First Workflow Harness 与声明式 Recipe（020）

**Feature Branch**: `020-workflow-harness-recipe`  
**Created**: 2026-12-10  
**Status**: In Progress（OQ-001~004 已定稿，2026-12-10 获批进入实现阶段）  
**Depends on**: `018-workflows-templates`（`packages/workflow-core` `Capability` 契约）、`019-local-runtime-mvp`（`apps/local-runtime`、`packages/local-engines`、`WorkspaceGuard`、Job 与内置 MCP）、`docs/adr/004-ai-first-workflow-harness.md`  
**Followed by**: `021`（Pro 自动化：Watch Folder 监听、定时调度、Recipe/预设库管理与同步、可视化调试编排）、`022`（Tauri v2 桌面客户端）  
**Input**: 「基于 ADR-004，将 Dabang Local 从内置工具集合升级为 AI-First Local Workflow Harness：推出轻量声明式 DAG Recipe 语言（v2）、零代码声明式 Adapter 标准（CLI / Local HTTP / 外部 MCP）、毫秒级静态校验与分级信任审批、无头 CLI + 异步批量 MCP + 官方 Agent Skill，以及 Studio `/review/<jobId>` 交互验收闭环，同时收束浏览器端 `plugins/ai-chat`。」

> 给实现者：先读 `docs/adr/004-ai-first-workflow-harness.md`、`packages/workflow-core/src/{kinds,capability,workflow,runner}.ts`、`packages/local-engines/src/types.ts`、`apps/local-runtime/src/mcp/registry-bridge.ts` 与 `apps/local-runtime/src/security/workspace-guard.ts`。  
> 测试命令 **`bun run test`**（不是 `bun test`）；在 `apps/studio` 内新增的、会被测试导入的代码一律使用相对路径，不用 `@/`。

---

## 1. 背景与目标

`019-local-runtime-mvp` 打通了本地守护进程、目录白名单、`ffmpeg` / `whisper.cpp` / `ollama-compat` 与基础 MCP，但也暴露了向「串联市面上现成与未来本地开源项目」演进时的 4 个硬瓶颈：

1. **工作流只能线性串联**：`packages/workflow-core` v1 无法表达多输入依赖（例如 `019` 的 `video-subtitles-translate` 无法在 workflow 定义里同时把原始 `$input` 视频与第 3 步译文字幕送进 `ffmpeg.mux-subtitles`，只能在 MCP 里临时补 `muxMode` 字段）。
2. **新开源工具接入成本高**：`EngineId` 被写死为 3 个枚举值，每接一个新工具都必须改 TypeScript 代码并重新发版；AI 和社区无法 5 分钟零代码把 `pandoc`、`markitdown`、`ImageMagick`、`yt-dlp` 或现有本地 MCP 挂进工作流。
3. **Agent 调用仍有高摩擦与超时风险**：`019` 的 MCP 工具仅接受单个 `inputPath` 且同步阻塞执行，缺少目录/glob 批处理、异步 `jobId` 轮询、面向 AI 自修的结构化静态校验诊断，以及面向 Claude Code / Codex / Cursor / Orca 的即装即用 Skill。
4. **缺少「Agent 执行 ↔ 人类验收」闭环**：Agent 跑完批量文件后只吐 JSON 与输出路径，人类无法快速目视对比、局部修边角并单项重跑。

本切片（020，全量 Open-Core MIT 开源）交付 **6 项核心能力**：

1. **Dabang Recipe v2（轻量声明式 DAG）**：向后兼容 v1 线性工作流；支持步骤 ID、显式引用 `$input` / `$steps.<id>.output`、多输入映射、glob/目录批处理，禁止任意脚本与循环。
2. **零代码声明式 Adapter 标准（`adapter.yaml`）**：支持 `cli`、`local-http`、`external-mcp` 三类零侵入传输，并保留 TypeScript `Capability` SDK 作为复杂有状态/Wasm 能力兜底；开放 `EngineId` 为命名空间字符串；扩展 `Kind` 增加 `file-set` 与 `json`。
3. **毫秒级静态校验与分级信任门禁**：`dabang-local validate` / `plan` 输出机器可读诊断码供 AI 一跳自修；内置 Adapter 免确认，用户/AI 生成的 Adapter 首次加载需 `dabang-local trust`（按 SHA-256 锁定内容）显式授权权限声明。
4. **无头 CLI + 异步批量 MCP + 官方 Agent Skill**：新增 `dabang-local run` / `validate` / `plan` / `trust` / `adapters list`；MCP 支持批量 glob 与异步 `jobId`（`dabang_validate_recipe`、`dabang_run_recipe`、`dabang_job_status`、`dabang_job_cancel`）；交付 `skills/dabang-local/SKILL.md` 官方技能包。
5. **Studio 交互验收界面（`/review/<jobId>`）**：每次 CLI/MCP/Studio 运行结束后持久化作业清单并返回本地验收链接，支持图片前后滑动对比、字幕双栏微调 + 一键重新封装/烧录、Markdown 预览、单文件调参重跑与一键保存为可复用 Recipe。
6. **异构多类型标杆验证 + 引擎泛化 + 浏览器端收束**：
   - 将 `video-subtitles-translate` 升级为 v2 DAG（含 `$input` + `$steps.translate.output` → `ffmpeg.mux-subtitles`）；
   - 用零代码 `adapter.yaml` 接入 1 个文档 CLI（`pandoc` 或 `markitdown`）、1 个外部本地 MCP 示例节点；
   - 将 `ollama-compat` 泛化为通用本地 LLM 探测（Ollama / LM Studio / Strata / 自定义 `localhost` OpenAI-compatible）并加入硬件档位推荐；
   - 降级并从 Studio 主目录移除 `plugins/ai-chat`（保留历史代码归档或移出默认路由，不破坏 `018` 浏览器工作流）。

---

## 2. Non-Goals（本切片不做）

- **常驻文件夹自动监听（Watch Folder）、Cron 定时调度、跨设备 Recipe 库同步与可视化拖拽编辑器**：留待 `021`（Pro）。
- **Tauri v2 桌面端打包、托盘、全局快捷键与 OS 右键菜单**：留待 `022`。
- **图灵完备脚本语言**：不在 Recipe 中支持任意 JS/Python 表达式、`while` 循环或复杂嵌套条件控制流（刻意保持静态可分析性）。
- **中心化在线 Hub / 付费插件分成**：留待 `025`。
- **用户账号、云端文件存储、默认遥测上报**。

---

## 3. User Scenarios

### US1 — AI Agent 通过官方 Skill 编译、校验并零 Token 复跑视频字幕烧录 DAG（P1）

1. 用户在 Claude Code / Codex / Cursor / Orca 中安装了官方 `dabang-local` Skill，对 Agent 说：「把 `~/Videos/raw` 下所有 `.mp4` 提取中文语音，翻成中英双语字幕，并软封装回原视频，输出到新目录」。
2. Agent 依据 Skill 指南，先调用 `dabang-local adapters list --json` 获取可用能力与数据接头，编译出一份 30 行以内的 `recipe.yaml`（v2 DAG：`extract` → `transcribe` → `translate` → `mux`，其中 `mux` 同时引用 `$input` 与 `$steps.translate.output`）。
3. Agent 运行 `dabang-local validate recipe.yaml --dir ~/Videos/raw --json`；校验通过后运行 `dabang-local run recipe.yaml --dir ~/Videos/raw --input "*.mp4"`。
4. 运行结束后 CLI 输出结构化 JSON 摘要、输出目录路径与本地验收链接 `http://127.0.0.1:4173/review/<jobId>`；之后用户再次执行同一份 `recipe.yaml` 时**消耗 0 Token、100% 确定性复现**。

**验收**：整条 4 步 DAG（含多输入合并）完全由声明式 YAML 表达，不再硬编码 `muxMode` 特例；原视频文件零修改。

### US2 — 零代码声明式 Adapter 串联异构外部开源项目（文档 CLI + 本地 LLM + 外部 MCP）（P1）

1. 用户（或 AI）在 `~/.dabang/adapters/` 放入两份零代码 YAML：
   - `pandoc.adapter.yaml`（`transport: cli`，把 `.docx`/`.html`/`.epub` 转为 `text/markdown`）；
   - `local-notes-mcp.adapter.yaml`（`transport: external-mcp`，对接本机已有的任意外部 stdio MCP 工具，例如标签抽取或本地知识库写入）。
2. 运行 `dabang-local trust <adapter>` 审批权限声明后，撰写一条 `private-docs-digest.yaml` Recipe：`pandoc.to-markdown`（CLI）→ `llm.summarize-transcript`（自动连接本机 Ollama / LM Studio / Strata）→ 外部 MCP 节点（或输出结构化 Markdown + JSON）。
3. 对一批私有合同/文档目录执行 `dabang-local run`，全程不上传云端。

**验收**：不修改 `packages/local-engines` 一行 TypeScript 代码，仅靠 `adapter.yaml` 即可把外部 CLI 与外部 MCP 接入 DAG 并参与类型静态校验。

### US3 — 毫秒级静态校验让 AI 一跳自修（P1）

1. AI 生成一份存在 3 处错误的 `recipe.yaml`：步骤 2 输入类型不匹配（上游吐 `subtitles`、下游要 `image`）、某参数枚举值拼错、引用了本机未安装的引擎 `pandoc`。
2. 调用 `dabang-local validate`（或 MCP `dabang_validate_recipe`），在 `< 50 ms` 内返回完整诊断数组（`code`、`stepId`、`field`、`expected`、`actual`、`hint`），不启动任何子进程、不消耗额外模型 Token。
3. AI 根据诊断数组一次修正 Recipe，再次校验通过。

**验收**：所有类型错配、环路检测（cycle）、悬空 `$steps.<id>` 引用、Schema 校验失败、引擎缺失与路径越界均在执行前拦截。

### US4 — 分级信任与敏感动作拦截（P1）

1. 官方内置 Adapter（随 `apps/local-runtime` 发布）无需额外确认即可运行。
2. 当检测到用户新增、修改或 AI 现场生成的 `adapter.yaml` 时，`validate` / `run` 拒绝执行并返回 `adapter_untrusted`，同时打印该 Adapter 的可执行文件、参数模板、目录权限与网络声明及其 SHA-256 指纹。
3. 人类在终端执行 `dabang-local trust <id>`（或在 Studio 确认）后，指纹写入 `~/.dabang/trusted-adapters.json`；若后续该 YAML 被篡改（SHA-256 变化），自动失效并重新要求审批。
4. 任何试图写入原文件覆盖（`output.mode: in-place`）或触发外网下载的 Recipe，默认被拦截，必须显式传入人类确认标志（`--approve-destructive` / Studio 二次确认）。

**验收**：未授权 Adapter 绝不会触发 `Bun.spawn` 或 HTTP 请求；包含 `; rm -rf`、`$(...)` 的恶意参数值在 `argv` 数组模式下无法触发 shell 执行。

### US5 — 异步批量 MCP 稳定跑通长耗时多媒体任务（P1）

1. Agent 通过 MCP 调用 `dabang_run_recipe`，传入 `recipe`（内联 JSON/YAML 或授权目录内路径）与 `inputs: ["raw/*.mp4"]`（5 个大视频）。
2. Local Runtime 立即完成静态校验并入队，返回 `{ jobId, status: "queued", totalItems: 5, reviewUrl: "http://127.0.0.1:4173/review/<jobId>" }`，不阻塞 MCP 连接。
3. Agent 按需调用 `dabang_job_status({ jobId })` 查看逐文件进度、单步失败项与最终输出相对路径，或调用 `dabang_job_cancel({ jobId })` 中止。

**验收**：500 MB+ 多文件任务通过 MCP 执行不超时断连；单文件失败不拖垮整批，失败项保留结构化错误码。

### US6 — Studio `/review/<jobId>` 交互验收与单项重跑（P1）

1. 用户点击 Agent / CLI 返回的 `http://127.0.0.1:4173/review/<jobId>`（带短期一次换票或复用本地会话）。
2. 验收页按输出产物类型自动渲染交互视图：
   - **图片产物**：网格列表 + 单项前后滑动对比 + 文件体积/尺寸差异 + 标记失败项；
   - **字幕产物**：原字幕/译文字幕双栏对照、行内微调文本、点击「重新封装/烧录」触发单文件局部重跑；
   - **Markdown / Text / JSON 产物**：渲染预览 + 原文切换 + 复制/下载。
3. 用户可修改某一项的参数并点击「仅重跑此项」，或点击「保存为可复用 Recipe（导出 YAML）」。

**验收**：`/review/<jobId>` 重启浏览器页签后仍可读取持久化作业清单（保存在输出目录 `.dabang-job.json`）；纯浏览器模式（`app.dabang.dev`）首屏体积不受 `/review` 路由影响（路由级懒加载）。

### US7 — 浏览器端双轨对齐与 `plugins/ai-chat` 收束（P2）

1. `app.dabang.dev` 保留零安装浏览器工具与 `018` 电商图片模板，所有核心文件工具均符合「文件进 → 文件出」原则。
2. `plugins/ai-chat` 从 Studio 默认工具目录和导航中移除（代码标记 `@deprecated` 或移入归档分支），减少用户心智分散与无效维护面。

**验收**：`bun studio:build` 与 `018` 浏览器端测试全通，且首屏 JS 体积只减不增。

---

## 4. 规范设计（Functional Requirements）

### 4.1 统一数据接头（`packages/workflow-core/src/kinds.ts`）

- **FR-001 扩展 `Kind`（向后兼容 018/019）**：
  - 保留 `"bytes"`、`"image"`、`"file-ref"`、`"subtitles"`、`"text"`；
  - 新增 `"file-set"`：`{ kind: "file-set"; items: readonly FileRefValue[] }`（用于目录/多文件汇总或一进多出场景）；
  - 新增 `"json"`：`{ kind: "json"; name: string; data: unknown; schemaId?: string }`（用于元数据、摘要结构化输出、外部 MCP JSON 结果）。
- **FR-002 开放 `EngineId`**：
  - 将 `EngineId` 从硬编码联合类型放宽为 `string`（推荐命名空间或 kebab-case，如 `"ffmpeg"`、`"whisper-cpp"`、`"local-llm"`、`"pandoc"`、`"mcp:notes"`），内置常量继续导出 `"ffmpeg"`、`"whisper-cpp"`、`"ollama-compat"`（保留别名兼容 019）。

### 4.2 Dabang Recipe v2 语法规范（轻量声明式 DAG）

- **FR-003 Recipe v2 Schema（支持 YAML 与 JSON，向后兼容 v1）**：
  - `version: 2`（v1 线性工作流自动在内存归一化为等价 v2 DAG 执行，零破坏 018/019）；
  - 核心字段：
    - `id`、`name`、`description`；
    - `inputs`: 声明入参类型与扩展名过滤（`kind`、`accept`、`batch: "per-file" | "all"`）；
    - `params`: 可选的顶层可覆写参数（支持 `--param key=value` 或 Studio 表单自动渲染）；
    - `steps`: 有序或拓扑可解的节点数组，每项包含 `id`、`uses`（能力 ID）、`in`（单输入引用或具名多输入映射，支持 `$input` 与 `$steps.<stepId>.output`）、`with`（参数对象，支持 `$params.<key>` 引用）、`when`（仅允许极简布尔开关 `$params.<flag>`，禁止任意表达式）；
    - `outputs`: 显式声明哪些步骤产物作为最终交付物落盘并进入 `/review/<jobId>`，以及可选 `mode: "isolated-dir" | "in-place"`（默认恒为 `"isolated-dir"`）。

#### 示例 A：视频出字幕 + 本地翻译 + 烧录回原视频（多输入 DAG）

```yaml
version: 2
id: video-subtitles-translate-burn
name: Video Subtitles + Local Translate + Mux
description: Extract audio, transcribe offline with Whisper, translate via local LLM, and mux back into the source video.

inputs:
  source:
    kind: file-ref
    accept: [".mp4", ".mov", ".mkv", ".webm"]
    batch: per-file

params:
  whisperModel: { type: string, default: "ggml-small" }
  targetLanguage: { type: string, default: "English" }
  bilingual: { type: boolean, default: true }
  muxSubtitles: { type: boolean, default: true }
  muxMode: { type: string, enum: ["soft", "burn"], default: "soft" }

steps:
  - id: extract
    uses: ffmpeg.extract-audio
    in: $input.source
    with:
      sampleRate: 16000
      channels: 1

  - id: transcribe
    uses: whisper.transcribe
    in: $steps.extract.output
    with:
      model: $params.whisperModel
      language: auto
      format: srt

  - id: translate
    uses: llm.translate-subtitles
    in: $steps.transcribe.output
    with:
      targetLanguage: $params.targetLanguage
      bilingual: $params.bilingual

  - id: mux
    uses: ffmpeg.mux-subtitles
    when: $params.muxSubtitles
    in:
      video: $input.source
      subtitles: $steps.translate.output
    with:
      mode: $params.muxMode

outputs:
  - from: $steps.translate.output
    role: review-primary
  - from: $steps.mux.output
    optional: true
```

#### 示例 B：异构外部工具串联（零代码 `pandoc` CLI + 通用本地 LLM + 外部 MCP）

```yaml
version: 2
id: private-docs-digest
name: Private Document Digest (Offline)
description: Convert local documents via Pandoc, summarize with local LLM (Ollama/LM Studio/Strata), and optionally index via an external local MCP server.

inputs:
  doc:
    kind: file-ref
    accept: [".docx", ".html", ".epub", ".rtf"]
    batch: per-file

params:
  language: { type: string, default: "zh" }
  sendToNotesMcp: { type: boolean, default: false }

steps:
  - id: to_md
    uses: pandoc.to-markdown
    in: $input.doc
    with:
      wrap: none

  - id: summarize
    uses: llm.summarize-transcript
    in: $steps.to_md.output
    with:
      language: $params.language
      style: executive-brief

  - id: index_note
    uses: mcp:local-notes.save_digest
    when: $params.sendToNotesMcp
    in: $steps.summarize.output
    with:
      folder: "dabang-digests"

outputs:
  - from: $steps.to_md.output
  - from: $steps.summarize.output
    role: review-primary
```

### 4.3 零代码声明式 Adapter Manifest 规范（`adapter.yaml`）

- **FR-004 发现目录与优先级**：
  - 扫描顺序（高优先级仅允许显式启用）：
    1. 内置官方 Adapters（随 `packages/local-engines` 发布，标记 `trust: "builtin"`）；
    2. 工作区本地目录 `<workspace>/.dabang/adapters/*.adapter.{yaml,json}`（标记 `trust: "workspace"`，必须审批）；
    3. 用户全局目录 `~/.dabang/adapters/*.adapter.{yaml,json}`（标记 `trust: "user"`，必须审批）。
- **FR-005 三种零侵入传输规范**：

#### 1) `transport: cli`（外部二进制，强制 `argv` 数组防注入）

```yaml
apiVersion: dabang.dev/adapter/v1
id: pandoc
name: Pandoc Document Converter
license: GPL-2.0-or-later # 仅探测对接用户本机二进制，绝不打包分发
transport: cli
permissions:
  filesystem: workspace-only
  network: none

detect:
  envOverride: DABANG_PANDOC_PATH
  binary: pandoc
  versionArgs: ["--version"]
  versionRegex: "pandoc\\s+([0-9.]+)"
  installHint: "Install via `brew install pandoc` or https://pandoc.org/installing.html"

capabilities:
  - id: pandoc.to-markdown
    description: Convert a local document (DOCX/HTML/EPUB/RTF) to clean GitHub-Flavored Markdown.
    input: file-ref
    output: text
    outputMime: text/markdown
    optionsSchema:
      type: object
      properties:
        wrap:
          type: string
          enum: ["auto", "none", "preserve"]
          default: "none"
          description: Line wrapping behavior in generated Markdown.
    exec:
      # 严禁 shell 字符串；仅允许白名单占位符（{{in.path}} / {{out.path}} / {{opt.<key>}}）
      argv:
        [
          "{{in.path}}",
          "-t",
          "gfm",
          "--wrap={{opt.wrap}}",
          "-o",
          "{{out.path}}",
        ]
      outputExt: ".md"
      timeoutSec: 120
```

#### 2) `transport: local-http`（本地 OpenAI-compatible / HTTP 服务，兼容 Ollama / LM Studio / Strata / ComfyUI）

```yaml
apiVersion: dabang.dev/adapter/v1
id: local-llm-generic
name: Local OpenAI-Compatible LLM (Ollama / LM Studio / Strata)
transport: local-http
permissions:
  filesystem: none
  network: localhost-only # 仅允许 127.0.0.1 / localhost 或 config.json 显式白名单

detect:
  probes:
    - name: ollama
      url: "http://127.0.0.1:11434/api/tags"
    - name: lm-studio
      url: "http://127.0.0.1:1234/v1/models"
    - name: strata
      url: "http://127.0.0.1:8080/v1/models"
```

#### 3) `transport: external-mcp`（将本机其他 MCP Server 消费为工作流节点）

```yaml
apiVersion: dabang.dev/adapter/v1
id: mcp:local-notes
name: Local Notes MCP Bridge
transport: external-mcp
permissions:
  filesystem: declared-by-server
  network: none

server:
  mode: stdio # 或 streamable-http（限 localhost）
  command: "npx"
  args: ["-y", "@example/local-notes-mcp", "--dir", "{{workspace.root}}"]

capabilities:
  - id: mcp:local-notes.save_digest
    mcpTool: save_note
    description: Save a Markdown digest via an external local MCP server.
    input: text
    output: json
    argMapping:
      title: "{{in.name}}"
      content: "{{in.content}}"
      folder: "{{opt.folder}}"
```

### 4.4 静态校验器与执行计划（`packages/workflow-core` + `apps/local-runtime`）

- **FR-006 面向 AI 的结构化诊断（Static Validator）**：
  - 校验项目：YAML/JSON 语法、Recipe Schema、DAG 拓扑排序与环检测（`dag_cycle`）、`$steps.<id>` 引用存在性（`unknown_step_ref`）、能力存在性（`unknown_capability`）、上下游 `Kind` 兼容与多输入键匹配（`kind_mismatch`）、`optionsSchema` 字段级校验（`invalid_options`）、引擎就绪检查（`engine_missing`）、Adapter 信任状态（`adapter_untrusted`）、输入/输出路径白名单（`path_outside_workspace`）、敏感动作门禁（`approval_required`）。
  - 诊断输出格式（`--json` 与 MCP 统一）：

  ```ts
  export type ValidationDiagnostic = {
    severity: "error" | "warning";
    code: string;
    stepId?: string;
    field?: string;
    expected?: string;
    actual?: string;
    hint: string; // 面向 AI Agent 与人类双可读的一句话修复建议
  };
  ```

- **FR-007 执行计划预览（`dabang-local plan`）**：
  - 在不执行任何外部进程的前提下，展开匹配的输入文件清单、拓扑执行顺序、涉及的引擎与硬件加速后端、预计输出目录与敏感动作提示。

### 4.5 分级信任存储与安全边界

- **FR-008 SHA-256 信任锁定（`~/.dabang/trusted-adapters.json`）**：
  - `dabang-local trust <adapter-id-or-path>` 展示 Adapter 的完整权限摘要（transport、可执行文件/端点、argv 模板、filesystem/network 范围、SHA-256），确认后写入信任表。
  - 运行前重新计算 `adapter.yaml` 的 SHA-256，与信任表不一致立即阻断并返回 `adapter_hash_mismatch`。
- **FR-009 模板插值防注入**：
  - `cli` 类型的 `argv` 模板禁止任何 shell 解析，直接按元素展开为 `string[]` 传给 `Bun.spawn`；
  - `{{in.path}}` / `{{out.path}}` 必须来自 `WorkspaceGuard` 规范化路径或作业隔离临时目录；
  - `{{opt.<key>}}` 必须先通过能力 `optionsSchema` 校验，且禁止向以 `-` 开头的未知 flag 注入额外参数（字符串插值只替换单个 argv 元素，不按空格拆词）。

### 4.6 无头 CLI、异步批量 MCP 与官方 Agent Skill

- **FR-010 新增 CLI 子命令（`apps/local-runtime`）**：
  - `dabang-local validate <recipe> [--dir <path>] [--param k=v] [--json]`
  - `dabang-local plan <recipe> --dir <path> [--input <glob>] [--param k=v] [--json]`
  - `dabang-local run <recipe-or-template> --dir <path> [--input <glob>] [--out <relDir>] [--param k=v] [--approve-destructive] [--json]`
  - `dabang-local trust <adapter-id-or-path> [--revoke] [--list]`
  - `dabang-local adapters list [--json]`
  - `dabang-local doctor` 扩展硬件画像（CPU / RAM / GPU / Apple Silicon Metal / CUDA）与推荐 Whisper / 本地 LLM 档位。
- **FR-011 异步批量 MCP 升级（兼容 019 现有工具）**：
  - 新增核心 Harness MCP 工具：
    - `dabang_list_adapters`（返回全部内置+已信任 Adapter、能力 ID、输入输出 `Kind` 与 `optionsSchema`）
    - `dabang_validate_recipe`（静态校验内联或文件 Recipe，返回 `ValidationDiagnostic[]`）
    - `dabang_run_recipe`（接收 Recipe + 单个或多个 glob `inputs`，立即校验并异步入队，返回 `jobId` + `reviewUrl`）
    - `dabang_job_status`（查询作业及逐文件步骤进度、产物相对路径、失败错误码与 `reviewUrl`）
    - `dabang_job_cancel`（取消运行中作业并清理子进程与临时文件）
  - `019` 既有单能力/模板工具保持兼容，同时新增可选 `async: true` 与 `inputs: string[]` 批量参数。
- **FR-012 官方 Agent Skill 包（`skills/dabang-local/`）**：
  - 在仓库根目录（及 npm/GitHub 发布产物中）维护符合开放 Agent Skill 规范的 `skills/dabang-local/SKILL.md` 与 `references/recipe-syntax.md`、`references/adapter-authoring.md`；
  - 指导 Claude Code / Codex / Cursor / Orca 遵循标准工作流：`list_adapters` → 编译 `recipe.yaml` → `validate`（失败自修）→ `run` → 返回 `reviewUrl` 给用户验收；需要接入新开源工具时引导生成 `adapter.yaml` 并提醒用户 `dabang-local trust`。

### 4.7 Studio 交互验收界面（`/review/<jobId>`）与浏览器端收束

- **FR-013 作业清单持久化**：
  - 每次 `run` / MCP / Studio 作业在输出目录写入 `.dabang-job.json`（含 `jobId`、Recipe 快照、逐文件输入/输出相对路径、各步骤耗时、错误码、产物 MIME 与 `Kind`），由 Local Runtime `GET /api/v1/jobs/:id/review` 提供给 Studio 读取。
- **FR-014 Studio `/review/<jobId>` 交互视图（路由级懒加载）**：
  - 顶部汇总：作业状态、总耗时、成功/失败数、「打开输出目录路径复制」、「导出/保存 Recipe YAML」；
  - 按主产物类型自动切换交互组件：
    - **Image Review**：网格视图 + 点击展开前后滑动对比（Before/After Slider）+ 尺寸/体积压缩率；
    - **Subtitles Review**：时间轴原/译文双栏编辑器 + 修改保存 + 一键触发局部 `ffmpeg.mux-subtitles` 重跑；
    - **Markdown / Text / JSON Review**：渲染态与源码态切换 + 复制/下载；
  - **单项调参重跑**：针对失败项或效果不佳的单项，基于步骤的 `optionsSchema` 自动渲染参数表单并仅重跑该文件（`POST /api/v1/jobs/:id/items/:itemId/rerun`）。
- **FR-015 通用本地 LLM 探测与硬件推荐**：
  - 在 `packages/local-engines` 中将 `ollama-compat` 扩展支持 Ollama (`11434`)、LM Studio (`1234`)、Strata (`8080`) 及 `~/.dabang/config.json` 自定义端点；
  - 在 `doctor` 与 `/engines` 面板展示检测到的内存/加速器及推荐模型档位提示。
- **FR-016 浏览器端模块收束（`plugins/ai-chat`）**：
  - 从 `apps/studio` 默认插件注册表与首页工具目录中移除 `ai-chat`，保留独立归档或标记 `@deprecated`，确保 `app.dabang.dev` 聚焦「文件进 → 文件出」的本地处理与 Recipe 漏斗。

---

## 5. 非功能与安全要求（NFR）

- **NFR-001 零壳执行（No Shell）**：所有 `cli` Adapter 与 `external-mcp` 启动均使用参数数组 `Bun.spawn([...argv])`，禁止 `shell: true` 或 `sh -c`。
- **NFR-002 零未授权执行**：未通过 SHA-256 校验或未在 `trusted-adapters.json` 中的第三方/AI 生成 Adapter 绝不执行，且 `validate` 阶段即显式标出。
- **NFR-003 零默认覆盖**：默认输出恒写入独立 `dabang-output/<jobId>/`，原文件只读；`in-place` 覆盖必须显式人工批准。
- **NFR-004 静态校验性能**：100 节点以内的 DAG Recipe 静态校验耗时 `< 50 ms`，且在未触发网络探测时对公网零请求。
- **NFR-005 浏览器首屏性能预算**：`/review/<jobId>` 与 Recipe YAML 解析逻辑严禁打入 `app.dabang.dev` 根入口包；移除 `plugins/ai-chat` 后根包与构建产物不回归。
- **NFR-006 错误码国际化**：所有新增诊断码与运行时错误码（`dag_cycle`、`kind_mismatch`、`adapter_untrusted`、`adapter_hash_mismatch`、`approval_required` 等）均在 Studio 具备 en / zh 双语本地化文案。

---

## 6. 开源与商业化边界（按 ADR-004 修订）

| 模块 / 能力                                                                                                              | 归属      | 授权                   | 说明                                           |
| :----------------------------------------------------------------------------------------------------------------------- | :-------- | :--------------------- | :--------------------------------------------- |
| Recipe v2 DAG 规范与静态校验器（`packages/workflow-core`）                                                               | Open-Core | MIT                    | 开放标准，供所有 AI Agent 与开发者自由使用     |
| 声明式 Adapter 规范与加载器（`packages/local-engines`）                                                                  | Open-Core | MIT                    | 支持零代码接入外部 CLI / Local HTTP / 外部 MCP |
| Local Runtime CLI（`run`/`validate`/`plan`/`trust`）、异步批量 MCP、官方 Agent Skill                                     | Open-Core | MIT                    | 运行任意自定义及 AI 生成的 Recipe 永久免费     |
| Studio `/review/<jobId>` 交互验收与单项重跑                                                                              | Open-Core | MIT                    | 形成人机协同体验护城河                         |
| Watch Folder 自动监听、定时调度、Recipe/预设库跨设备同步、可视化拖拽调试编排器（`021`）、Tauri 桌面原生效率特性（`022`） | Pro       | 017 离线 ES256 License | 为持续自动化与组织效率付费                     |

---

## 7. 已定稿的设计细节（Open Questions，2026-12-10 确认）

- **OQ-001 Recipe 文件首选格式（已定稿）**：主推 `.yaml` 并原生兼容 `.json`，引入轻量 MIT 协议的纯 JS/TS YAML 解析包（`yaml`），零原生依赖，兼顾人类可读性与 AI Agent 低 Token 编译效率。
- **OQ-002 外部文档 CLI 首选标杆（已定稿）**：以 `pandoc` 作为首个官方零代码 CLI Adapter 标杆（跨平台易装、零 Python 环境强依赖，覆盖 DOCX/HTML/EPUB/RTF），同时在示例目录提供 `markitdown.adapter.yaml` 社区样例。
- **OQ-003 外部 MCP 节点的安全范围（已定稿）**：`external-mcp` 首版严格限制为 `stdio` 与 `localhost` Streamable HTTP，禁止直连公网远程 MCP URL，守住 Local-First 与默认禁外网红线。
- **OQ-004 `plugins/ai-chat` 处置方式（已定稿）**：先从 `apps/studio` 插件注册表（`apps/studio/lib/plugin-registry.ts`）、导航栏（`apps/studio/routes/__root.tsx`）与工具目录测试中彻底移除入口并在 `plugins/ai-chat/package.json` 标记废弃，观察一个周期确认无外部引用后再物理删除目录。

---

## 8. 验收标准（Definition of Done）

- [ ] `bun run test` 全部通过，覆盖：v2 DAG 拓扑排序/环检测/多输入绑定单测、v1 向后兼容单测、`ValidationDiagnostic` 错误码完备性测试、`adapter.yaml`（`cli`/`local-http`/`external-mcp`）加载与参数防注入单测、SHA-256 信任表篡改拦截测试、异步批量 MCP 生命周期测试、`/review/<jobId>` 组件与单项重跑 API 测试。
- [ ] 异构端到端实测 1（媒体 DAG）：通过 `dabang-local validate` + `dabang-local run` 跑通 `video-subtitles-translate-burn.yaml`（含 `$input` + `$steps.translate.output` → `ffmpeg.mux-subtitles`），并在 Studio `/review/<jobId>` 完成字幕双栏修改 + 重新封装。
- [ ] 异构端到端实测 2（零代码外部工具）：零 TS 代码改写，仅放 `pandoc.adapter.yaml` + 一个本地 Mock/真实外部 MCP `adapter.yaml`，完成 `trust` 审批并串联本地 LLM 跑通 `private-docs-digest.yaml`。
- [ ] Agent Skill 实测：在 Claude Code 或 Codex 中加载 `skills/dabang-local/SKILL.md`，仅用自然语言驱动 Agent 完成「查能力 → 写 Recipe → 静态校验 → 异步执行 → 返回 `/review/<jobId>` 链接」。
- [ ] 浏览器端回归：`bun studio:build` 与 `018` 浏览器端测试通过，`ai-chat` 不再出现在 Studio 默认工具目录中，首屏 JS 体积无回归。
- [ ] 文档齐备：更新 `apps/local-runtime/README.md`，提供 `recipe.yaml`、`adapter.yaml` 与 `skills/dabang-local/SKILL.md` 中英文示例。
