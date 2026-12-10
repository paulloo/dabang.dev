# ADR-004 AI-First Local Workflow Harness (Declarative Recipe DAG + Zero-Invasion Adapter Standard)

**Status:** Accepted  
**Date:** 2026-12-10  
**Tags:** architecture, ai-first, harness, recipe, dag, adapters, mcp, security, open-core

## Problem

[ADR-003](./003-local-runtime-platform.md) established the dual-track `Browser Mode + Local Runtime` platform and proved the `Capability + Workflow` architecture with `018` (e-commerce images) and `019` (FFmpeg + whisper.cpp + Ollama media pipelines + built-in MCP).

However, building single-purpose tools and hardcoding TypeScript adapters hits three structural ceilings in the late-2026 AI Agent ecosystem:

1. **Shrinking leverage of one-off tools**: AI coding/desktop agents (Claude Code, Codex, Cursor, Orca, OpenWorker) allow anyone to build simple single-purpose utilities quickly, while general local inference (Ollama, LM Studio, Strata) has commoditized standalone chat apps like `plugins/ai-chat`.
2. **Unstructured Agent execution wastes tokens and fails unpredictably**: Asking an Agent to compose raw `ffmpeg`, `whisper-cli`, `pandoc`, or image scripts via ad-hoc bash commands burns tokens on trial-and-error, pollutes the host environment, lacks strict filesystem boundaries, and leaves humans with raw output folders instead of an interactive review experience.
3. **Hardcoded linear pipelines cannot compose external open-source tools**:
   - `packages/workflow-core` `version: 1` workflows are strictly linear (`step[i]` → `step[i+1]`), making multi-input steps like `ffmpeg.mux-subtitles` (original `$input` video + `$steps.translate.output` subtitles) impossible to express cleanly.
   - `EngineId` is a closed union (`"ffmpeg" | "whisper-cpp" | "ollama-compat"`) requiring TypeScript code changes inside the monorepo for every new open-source tool.
   - `019`'s MCP tools currently accept only a single `inputPath` and block synchronously until completion, which breaks on long video/batch runs.
   - Locking custom workflows behind a paid Pro gate (original `020` plan) would block AI Agents and the open-source community from adopting Dabang's workflow standard.

## Decision

Elevate Dabang Local from a browser/local tool collection into an **AI-First Local Workflow Harness** — a deterministic, local-first execution and review layer that connects existing and future open-source local tools into composable, statically verifiable workflows for both AI Agents and humans:

1. **Dual-Entry Synergy (Agent Harness + Studio Review Surface)**:
   - **AI Agent ecosystem** (official Agent Skills + headless CLI `run`/`validate`/`plan` + async batch MCP) becomes a first-class primary interface and acquisition engine.
   - **`apps/studio`** serves dual duty: `app.dabang.dev` remains the zero-install browser acquisition funnel, while local Studio becomes the **interactive configuration & visual review surface (`/review/<jobId>`)** returned after Agent/CLI runs.
2. **Lightweight Declarative DAG Recipe Language (`recipe.yaml` / `version: 2`)**:
   - Extend `packages/workflow-core` from strictly linear `v1` (kept backward-compatible) to a **lightweight declarative DAG (`v2`)**: named step IDs, explicit input bindings (`$input`, `$steps.<id>.output`, multi-input maps), and workspace glob/directory batching.
   - **No arbitrary code, loops, or Turing-complete scripting**: constrain expressiveness deliberately so the language functions as an **Agent Harness** — enabling 100% millisecond-level, zero-token **static validation** (`validate` / `plan`) with machine-readable diagnostics for one-hop AI self-repair, and **compile-once, run-forever (0-token)** deterministic local execution.
3. **Zero-Invasion Declarative Adapter Standard + TS SDK Escape Hatch**:
   - Do not ask upstream open-source projects to rewrite for Dabang. Standardize a zero-code declarative **Adapter Manifest (`adapter.yaml`)** covering 80% of local tools across three transports:
     - `cli` (binaries such as `ffmpeg`, `pandoc`, `markitdown`, `qpdf`, `ImageMagick`, `yt-dlp`),
     - `local-http` (local services such as Ollama, LM Studio, Strata, ComfyUI, local FastAPI/OpenAI-compatible servers),
     - `external-mcp` (existing local stdio / Streamable HTTP MCP servers wrapped as workflow nodes).
   - Keep the existing TypeScript `Capability` SDK (`@repo/workflow-core` / `@repo/plugin-sdk`) as the escape hatch for stateful/in-memory/browser-Wasm capabilities (e.g., pixel compositing, chunked subtitle alignment).
   - Unify only pipeline **Data Kinds** (`file-ref`, `file-set`, `bytes`, `image`, `subtitles`, `text`, `json`) across heterogeneous adapters, and open `EngineId` from a closed union to namespaced strings.
4. **Structured Defense + Tiered Trust Approval (`Trust Before Growth`)**:
   - All declarative `cli` adapters enforce structured `argv` arrays (shell interpolation forbidden), `WorkspaceGuard` canonical path containment, and default-deny network (`network: none` by default; `localhost` allowlist or explicit `outbound` declaration required).
   - **Official built-in / signed adapters** execute without extra prompts.
   - **User-authored or AI-generated adapters** require explicit one-time human trust approval (`dabang-local trust` or Studio prompt) displaying the exact executable, argument template, filesystem scope, and network declaration, pinned by SHA-256 hash.
5. **Safe-by-Default Execution & Human-in-the-Loop Review Loop**:
   - Runs write exclusively to an isolated output directory (`dabang-output/<jobId>/`) by default and never overwrite originals; once static validation passes, Agent/CLI runs may execute immediately without blocking prompts.
   - Explicit pre-run human approval is mandatory only for sensitive operations: overwriting/deleting source files, trusting a new/modified third-party adapter, or triggering network downloads.
   - Every completed or partial job returns a structured JSON summary plus a local **Studio Interactive Review URL (`http://127.0.0.1:<port>/review/<jobId>`)** for visual diffing, inline subtitle/text tweaks, single-item re-runs, and one-click saving as a reusable Recipe.
6. **Re-Aligned Open-Core vs. Pro Monetization Boundary**:
   - **Open-Core (MIT, permanently free)**: Recipe DAG spec & static validator, declarative Adapter spec, Local Runtime, CLI (`run`/`validate`/`plan`/`trust`/`serve`/`mcp`), official Agent Skills, running arbitrary custom/AI-generated Recipes, and basic `/review/<jobId>` inspection.
   - **Commercial / Pro (`017` offline ES256 License)**: pay for **continuous automation & organizational efficiency** — Watch Folder automation, scheduled/cron jobs, unlimited saved & cross-device synced Recipe/preset libraries, Studio visual Recipe debugger/editor, future Tauri v2 desktop native integrations (tray, context menu, shortcuts), and team/private adapter registries.
7. **Browser Module Focus & Pruning**:
   - Retain `app.dabang.dev` as the zero-install browser funnel and align browser capabilities (`image-*`, `pdf-toolkit`, `video-*`, `018` templates) with the same Recipe contract.
   - Deprecate/sunset non-"file-in → file-out" modules that collide head-on with commoditized local chat tools (specifically `plugins/ai-chat`).
8. **First Validation Milestone (`020-workflow-harness-recipe`)**:
   - Validate the standard with heterogeneous real-world nodes rather than abstract theory: migrate `video-subtitles-translate` (adding `$input` + `$steps.translate.output` → `ffmpeg.mux-subtitles`) to a v2 DAG Recipe, onboard a document CLI (`pandoc` / `markitdown`) via zero-code `adapter.yaml`, generalize local LLM discovery (Ollama / LM Studio / Strata), consume an external local MCP node, and ship async batch MCP + official Agent Skill + Studio `/review/<jobId>`.

## Alternatives (brief)

- **Studio-first drag-and-drop visual workflow editor as `020` (previous plan)**: High frontend engineering cost, poor fit for AI Agent authoring and Git versioning, and locks custom workflows behind Pro—blocking standard adoption.
- **Turing-complete / embedded scripting DSL (JS/Python inside workflows)**: Maximizes flexibility, but breaks zero-token static validation, increases AI generation error rates, and weakens the sandbox/trust guarantee.
- **Pure headless CLI/MCP (drop Studio UI)**: Loses Dabang's strongest moat against raw scripts and Agent frameworks—visual human-in-the-loop review (`/review/<jobId>`) and zero-install browser acquisition (`app.dabang.dev`).
- **Require TypeScript SDK plugins for every external tool**: Prevents AI Agents and community users from integrating existing open-source CLI/HTTP tools in minutes without compiling code.
- **Keep `020` custom Recipes behind Pro License**: Prevents AI Agents from freely compiling and running Recipes, killing ecosystem adoption of the Harness language.

## Impact

- **Positive**:
  - Positions Dabang Local higher on the leverage stack (language + adapter standard + deterministic runtime + visual review) where AI Agents amplify rather than commoditize the product.
  - Builds directly on existing `packages/workflow-core`, `packages/local-engines`, `apps/local-runtime`, `017` ES256 licensing, and `018` templates without a rewrite.
  - Eliminates token-heavy Agent bash trial-and-error via static `validate`/`plan` diagnostics and turns repeated AI tasks into zero-token deterministic Recipes.
  - Opens a viral distribution channel through Agent Skills (Claude Code, Codex, Cursor, Orca) alongside `app.dabang.dev`.
- **Negative/Risks**:
  - Introducing declarative `cli`/`local-http`/`external-mcp` adapters expands the security surface; strict `argv` templating, SHA-256 trust pinning, and `WorkspaceGuard` invariants must be thoroughly unit- and fuzz-tested.
  - Supporting both `v1` linear workflows and `v2` DAG recipes adds schema/runner maintenance overhead until `v1` templates migrate cleanly.
  - Re-drawing the Open-Core boundary shifts Pro revenue dependence onto Watch Folder automation, saved Recipe libraries, visual debugging, and Tauri desktop UX—making `021` automation/Pro ergonomics critical after `020`.

## Links

- Code/Docs:
  - [Dabang Local Blueprint](../roadmap/dabang-local-blueprint.md)
  - [Agent Access Roadmap](../roadmap/agent-access.md)
  - [Spec 020: AI-First Workflow Harness & Declarative Recipe](../../specs/020-workflow-harness-recipe/spec.md)
  - [Spec Ledger](../../specs/README.md)
  - [Workflow Core Contract](../../packages/workflow-core/src/workflow.ts)
- Related ADRs:
  - [ADR-002 Dabang Local Studio As A Coexisting Product Line](./002-dabang-local-studio-platform.md)
  - [ADR-003 Dual-Track Local Runtime Platform (Self-Hosted First → Desktop)](./003-local-runtime-platform.md)
