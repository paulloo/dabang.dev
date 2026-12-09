# Dabang Local Runtime (`@repo/local-runtime`)

**Open-Core (MIT)** local execution daemon, Studio UI host, and built-in **MCP Server** for [Dabang Local](https://dabang.dev).

> 中文摘要：Dabang Local Runtime 是开源（MIT）的本地运行底座，支持一行 CLI 或 Docker 自托管，托管同一套 `apps/studio` 界面，打通本机原生 FFmpeg、`whisper.cpp`、Ollama / LM Studio 代理与内置对外 MCP Server（stdio / Streamable HTTP），默认仅绑定 `127.0.0.1` 且严格校验授权工作目录白名单。

---

## Quick Start

### 1. Run via Bun CLI

```bash
# 1) Build Studio UI once (for local hosting)
bun studio:build

# 2) Inspect available local engines (FFmpeg, whisper.cpp, Ollama / LM Studio)
bun run local:doctor

# 3) Start Local Runtime serving Studio + API + /mcp on 127.0.0.1:4173
bun run local:dev -- --dir ~/Videos/raw
```

Open the printed URL containing the one-time `?token=...` — Studio stores the token in `sessionStorage`, strips it from the URL bar, and switches automatically into **Local Runtime Mode**.

### 2. Self-Host via Docker Compose (`media-ai` image)

```bash
DABANG_AUTH_TOKEN="$(openssl rand -hex 24)" \
DABANG_WORKSPACE_HOST_DIR="$HOME/Videos/raw" \
  docker compose -f infra/docker/docker-compose.local.yml up --build
```

- Includes LGPL `ffmpeg` and MIT `whisper-cli`.
- Whisper GGML models are **not** baked into the image; mount `/models` (for air-gapped preloading, put `ggml-small.bin` in `/models/whisper/`) or download opt-in from `/engines` with SHA-256 verification.

---

## Built-in MCP Server (Claude Code / Claude Desktop / Cursor)

No separate `@dabang/mcp` package is required — MCP is built directly into `dabang-local` and shares the exact same `Capability` registry, Zod JSON Schemas, presets, and `WorkspaceGuard`.

### Stdio mode (recommended for Claude Desktop / Claude Code / Cursor)

```json
{
  "mcpServers": {
    "dabang-local": {
      "command": "bun",
      "args": [
        "run",
        "/path/to/dabang.dev/apps/local-runtime/src/cli.ts",
        "mcp",
        "--dir",
        "/path/to/your/media"
      ]
    }
  }
}
```

### Streamable HTTP mode

When `dabang-local serve` is running, send JSON-RPC 2.0 MCP requests to:

- Endpoint: `POST http://127.0.0.1:4173/mcp`
- Header: `Authorization: Bearer <session-token>`

### Built-in Tools Exposed

- `dabang_list_workspace_files` — list files inside authorized roots
- `dabang_list_engines` — inspect FFmpeg, whisper.cpp, Ollama/LM Studio & models
- `dabang_ffmpeg_extract_audio`, `dabang_ffmpeg_transcode`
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
