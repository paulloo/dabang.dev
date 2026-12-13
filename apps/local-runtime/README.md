# Dabang Local Runtime (`@repo/local-runtime`)

**Open-Core (MIT)** AI-First Local Workflow Harness — local execution daemon, declarative Recipe v2 DAG engine, zero-code Adapter loader (`cli` / `local-http` / `external-mcp`), Studio UI & `/review/<jobId>` visual review host, and async batch **MCP Server** for [Dabang Local](https://dabang.dev).

> 中文摘要：Dabang Local Runtime 是开源（MIT）的 AI-First 本地工作流底座，支持一行 CLI（`dabang`）、Docker 自托管或官方 Agent Skill（`skills/dabang/`），用声明式 Recipe v2 DAG 与零代码 `adapter.yaml` 串联本机 FFmpeg、`whisper.cpp`、Ollama / LM Studio / Strata、Pandoc 及外部本地 MCP Server，并提供毫秒级静态校验、SHA-256 分级信任审批与 Studio `/review/<jobId>` 交互验收界面。

---

## Quick Start

### 1. Run via npm CLI (Node.js 20+ or Bun 1.3+)

```bash
# Inspect available local engines, local LLM providers (Ollama/LM Studio/Strata) & hardware advisor
npx dabang doctor

# Inspect builtin & declarative adapters (including trust status)
npx dabang adapters list

# Statically validate & run a declarative Recipe v2 DAG over local files
npx dabang validate video-subtitles-translate-burn --dir ~/Videos/raw --json
npx dabang run video-subtitles-translate-burn --dir ~/Videos/raw --input "*.mp4"

# Start Local Runtime API + /mcp on 127.0.0.1:4173 (or pass --studio-dist <dir> to host Studio UI)
npx dabang serve --dir ~/Videos/raw
```

> Using Bun? Replace `npx` with `bunx` (`bunx dabang ...`).

### 2. Run from Monorepo Source (with Local Studio UI)

```bash
# 1) Build Studio UI once (for local hosting)
bun studio:build

# 2) Start Local Runtime serving Studio + /review/<jobId> + API + /mcp on 127.0.0.1:4173
bun run local:dev -- --dir ~/Videos/raw

# 3) Build the standalone publishable npm package (apps/local-runtime/dist/npm/)
bun run local:build:npm
```

### Zero-Code External Adapters & Trust Gate

5 offline open-source CLI adapters are built into `packages/local-engines/adapters/` (auto-discovered and auto-trusted, `network: none`): `pandoc`, `imagemagick`, `qpdf`, `tesseract`, and `ocrmypdf`.

To add community or custom adapters (including opt-in examples in `packages/local-engines/adapters/examples/` such as `markitdown.adapter.yaml`, `local-notes-mcp.adapter.yaml`, and `yt-dlp.adapter.yaml` which declares `network: outbound`), drop any `*.adapter.yaml` (`cli`, `local-http`, or local `external-mcp`) into `<workspace>/.dabang/adapters/` or `~/.dabang/adapters/`, then review permissions and pin its SHA-256 hash once:

```bash
npx dabang trust mcp:local-notes --dir ~/workspace
```

### Official Agent Skill (Claude Code / Codex / Cursor / Orca)

Install `skills/dabang/` into your local Agent host(s) with one command (see [`skills/dabang/README.md`](../../skills/dabang/README.md) and [`skills/dabang/examples/`](../../skills/dabang/examples/)):

```bash
npx -y dabang skill install
npx -y dabang skill status
```

Once installed, your Agent automatically follows the harness loop: `adapters list` → compile `recipe.yaml` → `validate` (zero-token self-repair) → async `run` → hand back `http://127.0.0.1:4173/review/<jobId>`.

Open the printed URL containing the one-time `?token=...` — Studio stores the token in `sessionStorage`, strips it from the URL bar, and switches automatically into **Local Runtime Mode**.

### 3. Self-Host via Docker Compose (`media-ai` image)

```bash
DABANG_AUTH_TOKEN="$(openssl rand -hex 24)" \
DABANG_WORKSPACE_HOST_DIR="$HOME/Videos/raw" \
  docker compose -f infra/docker/docker-compose.local.yml up --build
```

- Includes LGPL `ffmpeg` and MIT `whisper-cli`.
- Whisper GGML models are **not** baked into the image; mount `/models` (for air-gapped preloading, put `ggml-small.bin` in `/models/whisper/`) or download opt-in from `/engines` with SHA-256 verification.

---

## Built-in MCP Server (Claude Code / Claude Desktop / Cursor)

No separate `@dabang/mcp` package is required — MCP is built directly into `dabang` and shares the exact same `Capability` registry, Zod JSON Schemas, presets, and `WorkspaceGuard`.

### Stdio mode (recommended for Claude Desktop / Claude Code / Cursor)

```json
{
  "mcpServers": {
    "dabang": {
      "command": "npx",
      "args": ["-y", "dabang", "mcp", "--dir", "/path/to/your/media"]
    }
  }
}
```

### Streamable HTTP mode

When `dabang serve` is running, send JSON-RPC 2.0 MCP requests to:

- Endpoint: `POST http://127.0.0.1:4173/mcp`
- Header: `Authorization: Bearer <session-token>`

### Built-in Tools Exposed

- **AI-First Workflow Harness (v2 DAG + Async Batch)**:
  - `dabang_list_adapters` — inspect all builtin & declarative adapters, trust status, and typed I/O contracts
  - `dabang_validate_recipe` — `<50ms` zero-token static validator returning structured `ValidationDiagnostic[]`
  - `dabang_run_recipe` — validate and asynchronously run a Recipe v2 DAG over workspace globs, returning `jobId` + Studio `reviewUrl`
  - `dabang_job_status` / `dabang_job_cancel` — poll progress/outputs or cancel cleanly
- **Workspace & Engines**:
  - `dabang_list_workspace_files` — list files inside authorized roots
  - `dabang_list_engines` — inspect FFmpeg, whisper.cpp, Ollama / LM Studio / Strata & models
- **Direct Capabilities & Templates** (also accept optional `inputs[]` + `async: true`):
  - `dabang_ffmpeg_extract_audio`, `dabang_ffmpeg_mux_subtitles`, `dabang_ffmpeg_transcode`
  - `dabang_whisper_transcribe`
  - `dabang_llm_translate_subtitles`, `dabang_llm_summarize_transcript`
  - `dabang_image_strip_exif`, `dabang_image_optimize_wasm` (DOM-free Rust/Wasm)
  - `workflow_video_subtitles_local`, `workflow_video_subtitles_translate`, `workflow_audio_meeting_notes`

---

## Security Model (_Trust Before Growth_)

1. **Explicit Workspace Allowlist**: Only files inside `--dir` roots (or Docker `/workspace`) can be read or written. Every path is validated via canonical `realpath` to block `..`, null bytes, and symlink escapes (`path_outside_workspace`).
2. **Loopback-First + Bearer Token**: Binds to `127.0.0.1` by default with an ephemeral 256-bit session token, Host-header DNS rebinding checks, and Origin allowlisting. Binding `--host 0.0.0.0` without `--auth-token` / `DABANG_AUTH_TOKEN` refuses to start.
3. **No Shell Execution**: Native binaries (`ffmpeg`, `whisper-cli`) are always spawned via argv arrays (`shell: false`) with `AbortSignal` cleanup (`SIGTERM` → `SIGKILL`).
4. **Zero Silent Egress**: No telemetry and no outbound network requests unless you explicitly click an opt-in model download (SHA-256 verified) or connect to an allowlisted local LLM endpoint.

## License

`packages/local-engines` and `apps/local-runtime` are released under the **MIT License** (Open-Core).
