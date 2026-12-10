---
name: dabang-local
description: Orchestrate local-first file, media, document, and AI workflows through Dabang Local Harness (declarative Recipe v2 DAGs, zero-code Adapters, static validation, async batch MCP/CLI, and Studio /review visual inspection). Use whenever a user wants to batch-process local images, audio, video, subtitles, PDFs, or documents privately on their machine without writing fragile ad-hoc bash/FFmpeg glue scripts.
---

# Dabang Local — AI-First Local Workflow Harness

Dabang Local is a **deterministic, local-first execution harness** that lets you compose existing local open-source tools (FFmpeg, whisper.cpp, Ollama / LM Studio / Strata, Pandoc, ImageMagick, QPDF, Tesseract OCR, OCRmyPDF, external local MCP servers, and Wasm image tools) into statically validated, zero-token-repeatable **Recipe v2 DAGs** — with strict filesystem boundaries and a local visual review UI (`/review/<jobId>`).

## Core Operating Loop (Follow in Order)

1. **Discover available adapters, saved recipes & typed contracts**
   - MCP: call `dabang_list_adapters` and `dabang_list_recipes` (reuse the user's saved recipes by ID whenever one already fits — 0-token, deterministic!).
   - CLI: run `dabang-local adapters list --dir <workspace> --json` and `dabang-local recipes list --json`.
2. **Compile a declarative Recipe v2 DAG (`.yaml` or `.json`)**
   - Prefer an existing saved recipe ID, builtin template (`video-subtitles-translate-burn`), or starter recipe in [`examples/`](./examples/) (`docs-to-markdown-digest`, `image-batch-webp-watermark`, `image-ocr-summary`, `pdf-ocr-optimize`), or author a compact YAML recipe (`version: 2`) wiring `$input.<slot>` and `$steps.<id>.output`.
   - When the user asks to save a verified recipe for reuse, call `dabang_save_recipe` (or `dabang-local recipes save <file>`).
   - Keep recipes strictly declarative — never write arbitrary bash/Python glue when a Recipe DAG fits.
   - See [references/recipe-syntax.md](./references/recipe-syntax.md) for the exact grammar and examples.
3. **Statically validate BEFORE executing (0-token self-repair)**
   - MCP: call `dabang_validate_recipe({ recipe, params })`.
   - CLI: run `dabang-local validate recipe.yaml --dir <workspace> --json`.
   - If validation fails, read every item in `diagnostics` (`code`, `stepId`, `field`, `expected`, `actual`, `hint`) and fix the recipe in one pass.
4. **Execute asynchronously for batches / media**
   - MCP: call `dabang_run_recipe({ recipe, inputs: ["*.mp4"], params })` → returns `{ jobId, status, totalItems, outputDir, reviewUrl }` immediately. Poll `dabang_job_status({ jobId })` when needed, or cancel with `dabang_job_cancel({ jobId })`.
   - CLI: run `dabang-local run recipe.yaml --dir <workspace> --input "*.mp4" --json`.
5. **Hand off to the human via Studio Review URL**
   - Always include the returned `reviewUrl` (`http://127.0.0.1:<port>/review/<jobId>`) in your final message so the human can visually inspect before/after diffs, tweak subtitles inline, re-run single items, or save the recipe for zero-token reuse.

## Integrating a New Local Open-Source Tool (Zero-Code Adapter)

If the user asks to use a local CLI binary, local HTTP server, or local MCP server not yet registered:

1. Author a minimal `*.adapter.yaml` in `<workspace>/.dabang/adapters/` or `~/.dabang/adapters/` following [references/adapter-authoring.md](./references/adapter-authoring.md).
2. **Stop and ask the human to approve trust**: Dabang Local intentionally blocks untrusted user/AI-generated adapters (`adapter_untrusted`) until the human inspects permissions and runs:
   ```bash
   dabang-local trust <adapter-id> --dir <workspace>
   ```
   Never attempt to bypass trust pinning or tamper with `~/.dabang/trusted-adapters.json`.

## Hard Safety Rules

- **Never overwrite originals by default**: Leave `outputs[].mode` as `"isolated-dir"` (`dabang-output/<jobId>/`). Only set `mode: "in-place"` and pass `approveDestructive: true` / `--approve-destructive` when the user explicitly requests overwriting source files.
- **No external uploads**: All processing happens locally inside the allowlisted `--dir` workspace.
- **No shell injection**: Declarative CLI adapters use strict `argv` arrays; never wrap commands in `sh -c` or `cmd /c`.
