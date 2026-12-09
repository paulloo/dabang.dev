# ADR-003 Dual-Track Local Runtime Platform (Self-Hosted First → Desktop)

**Status:** Accepted  
**Date:** 2026-12-10  
**Tags:** architecture, local-runtime, self-hosted, desktop, mcp, open-core, security

## Problem

Dabang Local's initial platform architecture ([ADR-002](./002-dabang-local-studio-platform.md)) runs exclusively inside the browser sandbox (Web Worker + Wasm + WebGPU + WebCodecs). While zero-install browser execution is ideal for low-friction acquisition and lightweight file tasks, it hits hard structural ceilings when expanding toward "everything local" (media pipelines, local speech-to-text, local LLMs, large-folder batching, and directory watching):

- Browser Wasm heap limits (~2–4 GB) and single-tab lifecycle constraints cause OOM or poor UX on large video/audio files and multi-hundred-file batches.
- Browser sandboxes cannot directly leverage native hardware engines (native FFmpeg, `whisper.cpp` with Apple Silicon Metal / CUDA, user-installed Ollama / LM Studio) or watch local directories continuously.
- Building a separate standalone CLI/MCP server (`020 @dabang/mcp`) disconnected from Studio would fragment capabilities across two runtimes and duplicate execution logic.

At the same time, abandoning the browser app for a desktop-only installer would destroy top-of-funnel conversion from `dabang.dev`, and bundling every third-party native binary across all OS/GPU combinations on day one would create unsustainable maintenance overhead for a small studio.

## Decision

Upgrade Dabang Local to a **dual-track, single-UI local capability platform** built around one shared frontend (`apps/studio`) and one shared capability contract (`packages/workflow-core`):

1. **Dual-Track Funnel**:
   - `dabang.dev` (`apps/web`): pure marketing, SEO, scenario template showcase, and local capability/engine directory.
   - `app.dabang.dev` (`apps/studio` in **Browser Mode**): zero-install interactive trial and lightweight local processing (top-of-funnel acquisition).
   - **Dabang Local Runtime (`apps/local-runtime`, `dabang-local`)**: optional native execution host for heavy media pipelines, local LLMs, workspace directory batching/watching, and Agent access.
2. **Self-Hosted First → Tauri v2 Desktop**:
   - Ship the first native runtime as a lightweight Bun + Hono local daemon distributed via `bunx` CLI and Docker (`core` and `media-ai` images) that serves the identical `apps/studio` SPA and exposes local execution APIs.
   - Once engine adapters and multimedia workflows stabilize, wrap the same `apps/studio` + Local Runtime inside **Tauri v2** for mainstream non-technical users (system tray, global shortcut, OS context menu, drag-and-drop watch folders).
3. **v1 Killer Wedge — Local AI Multimedia Automation**:
   - Focus v1 of the Local Runtime on end-to-end local media pipelines that clearly beat the browser ceiling: native **FFmpeg** + **whisper.cpp** subtitle generation + **localhost LLM proxy (Ollama / LM Studio)** translation & summarization + workspace directory batching, extending existing image/video workflows.
4. **Tiered Hybrid Engine Provisioning**:
   - **Heavy external services** (Ollama, LM Studio, future ComfyUI): detect & connect only (never bundle); provide health checks and setup guidance in Studio UI.
   - **Core pipeline binaries** (`ffmpeg`, `whisper.cpp`): prefer existing binaries in user `PATH`; when absent, support opt-in on-demand static binary download into `~/.dabang/engines/` with checksum verification.
   - **Docker images**: ship both a slim `core` tag and a batteries-included `media-ai` tag (`ffmpeg` + `whisper.cpp` preinstalled).
5. **Capability-Core + Built-in Outbound MCP Server**:
   - Keep `packages/workflow-core`'s `Capability` contract as the internal execution backbone (typed binary/file handles, Zod `optionsSchema`, cancellation, progress), extended with a pluggable `ExecutionBackend` (`browser` vs `native-local`).
   - Merge the previously planned standalone `020 (@dabang/mcp)` into Local Runtime as a built-in outbound MCP server (stdio + Streamable HTTP) exposing registered capabilities, templates, and workflows to Claude Code / Cursor / local Agents.
   - Defer inbound consumption of arbitrary external MCP servers as workflow nodes to v2.
6. **Open-Core Trust & Monetization Boundary**:
   - **Open source (MIT / Apache-2.0)**: Local Runtime core, engine adapters, `plugin-sdk`, and `workflow-core` — ensuring full auditability for self-hosted and developer users (_Trust Before Growth_).
   - **Commercial / Pro (offline ES256 License from `017`)**: custom workflow editor (`020`), watch-folder/scheduled automation, and future Tauri desktop power features. Single-run local processing and built-in templates remain permanently free with no file-size or count caps.
7. **Default-Deny Security & Filesystem Boundary**:
   - Explicit workspace directory allowlist (`--dir` in CLI, `/workspace` mount in Docker); strict canonical path containment against traversal/symlink escapes.
   - Bind to `127.0.0.1` by default with a per-session bearer token; LAN/NAS exposure (`0.0.0.0`) requires explicit opt-in and authentication.
   - Local service proxying (e.g., Ollama / LM Studio) restricted to an explicit host/port allowlist.

## Alternatives (brief)

- **Browser-only forever**: Keeps zero-install simplicity, but hits hard ceilings on large video, local Whisper/LLM pipelines, and filesystem automation; leaves high-value Pro workflows unbuildable.
- **Desktop-only pivot (drop browser Studio)**: Eliminates Wasm dual-maintenance, but severely harms cold-start acquisition due to installer download friction and OS code-signing warnings.
- **Desktop First (Tauri/Electron before Self-Hosted)**: Reaches non-technical creators earlier, but front-loads cross-platform signing, notarization, and updater complexity before validating engine adapters and pipelines.
- **Pure MCP-Native architecture (every engine as an isolated MCP server)**: Maximizes protocol uniformity, but MCP's JSON-RPC transport is poorly suited for high-throughput binary media pipelines, zero-copy previews, and shared browser/native capability code.
- **Closed-source Local Runtime**: Protects source code, but conflicts with self-hosted community trust expectations for software with local filesystem and localhost execution privileges.

## Impact

- **Positive**:
  - Preserves existing investment in `apps/web`, `apps/studio`, `packages/workflow-core`, `017` offline ES256 licensing, and `018` templates.
  - Eliminates duplication between Studio's local backend and the planned MCP server by unifying both inside Local Runtime.
  - Unlocks self-hosted (`bunx` / Docker / NAS) distribution channels immediately while laying a direct sidecar foundation for Tauri v2 desktop.
  - Open-Core establishes verifiable trust for local filesystem and localhost engine execution without eroding Pro monetization.
- **Negative/Risks**:
  - Introduces a second execution environment (`browser` vs `native-local`) that capability authors and Studio UI must cleanly distinguish (capability availability matrix & graceful fallback).
  - Managing platform-specific static binary downloads (`ffmpeg`, `whisper.cpp`) and checksums requires disciplined release automation and license vetting (avoiding GPL/AGPL bundling violations in proprietary layers).
  - Running cold-start browser launch in parallel with Local Runtime MVP requires strict scope discipline so MVP stays focused on the 3 core engines (FFmpeg, Whisper, Ollama) and does not sprawl.

## Links

- Code/Docs:
  - [Dabang Local Blueprint](../roadmap/dabang-local-blueprint.md)
  - [Agent Access Roadmap](../roadmap/agent-access.md)
  - [Local Runtime MVP Spec](../../specs/019-local-runtime-mvp/spec.md)
  - [Workflow Core Capability Contract](../../packages/workflow-core/src/capability.ts)
- Related ADRs:
  - [ADR-002 Dabang Local Studio As A Coexisting Product Line](./002-dabang-local-studio-platform.md)
