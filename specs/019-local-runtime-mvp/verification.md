# Verification Record: Local Runtime MVP 与内置 MCP Server（019）

**Date**: 2026-12-10  
**Environment**: Linux (WSL2), Bun `1.3.11`, Vitest `4.0.18`, TypeScript `~6.0.2`, Vite `7.3.1`

---

## 1. Automated Verification Results

| Check                                 | Command                                                                                              | Result                                                                         |
| :------------------------------------ | :--------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------- |
| TypeScript Composite Build            | `bunx tsc --build packages/workflow-core packages/local-engines apps/local-runtime apps/studio`      | ✅ 0 errors                                                                    |
| Local Runtime Bundle                  | `bun run local:build`                                                                                | ✅ Bundled 161 modules in 16 ms (`dist/cli.js` 0.81 MB)                        |
| Studio Production Build + Asset Guard | `bun studio:build`                                                                                   | ✅ Built in 6.30 s; `[check-dist-assets]` 290 files verified, zero regressions |
| Unit & Integration Test Suite         | `bun run test -- --run packages/workflow-core packages/local-engines apps/local-runtime apps/studio` | ✅ **49 / 49** test files passed, **385 / 385** tests passed (1.27 s)          |
| ESLint (`--max-warnings=0`)           | `bunx eslint --max-warnings=0 ...` on all new/modified 019 files                                     | ✅ 0 errors, 0 warnings                                                        |

### Test Coverage Breakdown

- `packages/workflow-core`: 15 files / 101 tests (`file-ref`/`subtitles`/`text` kinds, `ExecutionBackend`, 3 native media templates, OQ-001 separation, 018 full regression).
- `packages/local-engines`: 1 file / 11 tests (`spawnSafe` shell-injection & `AbortSignal` cleanup, SHA-256 verified downloader & corruption cleanup, SRT/VTT parser & small-LLM batch-split fallback, localhost allowlist, Ollama/LM Studio detection, FFmpeg & Whisper adapters, Zod `z.toJSONSchema`, OQ-003 DOM-free EXIF stripping & Rust/Wasm WebP encoding).
- `apps/local-runtime`: 1 file / 6 tests (CLI `--host 0.0.0.0` without token rejection, `WorkspaceGuard` traversal / null-byte / symlink escape blocking, Hono Bearer/Host/Origin middleware, end-to-end `video-subtitles-translate` job + SSE flush, stdio & HTTP `/mcp` server, 017 offline ES256 Pro license verification).
- `apps/studio`: 32 files / 267 tests (Browser Mode zero `/api/v1` calls, Local Mode `<meta>` detection & `?token=` scrub, `/engines` page in both modes, `TemplateList` 5 browser + 3 Local Runtime cards, full 018 workflow regression).

---

## 2. Live End-to-End CLI & MCP Smoke Tests

1. **`dabang-local doctor --json`**:
   - Executed `bun run apps/local-runtime/src/cli.ts doctor --json`; cleanly detected host status for `ffmpeg`, `whisper-cpp`, and `ollama-compat` with actionable install hints.
2. **Live Stdio MCP (`dabang-local mcp --dir <tmp>`)**:
   - Spawned real child process over stdin/stdout pipes:
     - `initialize` → `protocolVersion: "2025-03-26"`
     - `tools/list` → 12 tools returned with valid Zod-generated JSON Schemas
     - `tools/call` (`dabang_image_optimize_wasm` on real PNG) → `ok: true`, WebP output file verified on disk inside `dabang-output/`
     - `tools/call` (`dabang_image_strip_exif` on `../../etc/passwd`) → `isError: true`, `path_outside_workspace`
3. **Live HTTP Server (`dabang-local serve --dir <tmp> --port 0`)**:
   - Served built `apps/studio/dist` over real loopback TCP socket:
     - `GET /` injected `<meta name="dabang-runtime" content="local">`
     - `GET /api/v1/runtime/info` without token → `401`; with Bearer token → `200`
     - `POST /mcp` with Bearer token → `200`
4. **Live Native FFmpeg E2E (`/usr/bin/ffmpeg` 4.4.2)**:
   - `dabang-local doctor --json` detected `ffmpeg` (`source: "system-path"`, `version: "4.4.2-0ubuntu0.22.04.1"`).
   - Live stdio MCP `dabang_ffmpeg_extract_audio` on real 640×360 MP4 → generated valid `RIFF` 16000 Hz mono PCM WAV in `dabang-output/`.
   - Live HTTP `/api/v1/jobs` (`ffmpeg.transcode`, `maxWidth: 320`) + SSE `item-done` → generated valid `320×180` MP4 verified by `ffprobe`.
   - Caught & fixed graceful shutdown on `SIGTERM` (`packages/local-engines/src/process.ts` + `apps/local-runtime/src/cli.ts`), verified clean `exitCode: 0` in 4 ms.
5. **Live Windows Host 3-Engine Full Pipeline Verification (RTX 4060 Ti, 2026-12-10)**:
   - `bun run local:doctor` on native Windows detected all 3 engines: `ffmpeg` (`gyan.dev` system-path), `whisper-cpp` (`managed-cache` CUDA 12.4), and `ollama-compat` (`127.0.0.1:11434`, 16 models).
   - Ran `video-subtitles-translate` end-to-end on real 15.0 MB video (`Remento I How it works.mp4`) with `ggml-small` + `gemma3:1b-it-qat`, completing `3/3 · llm.translate-subtitles 100%` and producing `.orig.srt` + `.translated.srt`.

---

## 3. Pending Manual / Host-Specific Checks (Before Promoting `Verified` → `Shipped`)

The WSL dev environment does not have native `ffmpeg`, `whisper-cli`, or a running `ollama` daemon installed, so these real-binary checks should be run once on a host machine with those engines / Docker daemon active:

- [x] Real video subtitle & translation E2E (`ffmpeg` + `whisper-cli` CUDA + running `ollama`) verified on native Windows RTX 4060 Ti (`Remento I How it works.mp4`, 15.0 MB, 3/3 100%).
- [ ] Docker multi-stage build & run: `docker compose -f infra/docker/docker-compose.local.yml up --build` (verifies `core` and `media-ai` targets + `/models` volume mount).
- [ ] Real MCP client connection test in Claude Code / Cursor using the snippet in `apps/local-runtime/README.md`.
