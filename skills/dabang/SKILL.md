---
name: dabang
description: Local Execution Engine for AI Agents — call deterministic, zero-upload local capabilities (PDF Kit, Image Kit, Media/OCR/Document Adapters, and Recipe v2 DAGs) via MCP or CLI with structured ExecutionResultEnvelope v1 outputs and SHA-256 artifact verification. Use whenever a user asks to inspect, merge, split, extract text/tables, redact PII, OCR, compress, diff PDFs, strip image EXIF, convert/optimize media, or batch-process local files without writing ad-hoc Python/bash scripts.
---

# Dabang Local — The Local Execution Engine for AI Agents

Dabang Local gives you deterministic, tested, local-first capabilities over MCP and CLI so you **do not waste tokens writing, debugging, or installing dependencies for fragile ad-hoc scripts**.

## Decision Tree (Choose the Fastest Path)

1. **Single-step deterministic task** (e.g. inspect/merge/split/extract/redact/diff PDFs, strip image EXIF, optimize to WebP)
   - **MCP (preferred)**: Call the capability tool directly (e.g. `dabang_pdf_info`, `dabang_pdf_merge`, `dabang_pdf_split`, `dabang_pdf_extract_text`, `dabang_pdf_strip_metadata`, `dabang_pdf_redact`, `dabang_pdf_extract_tables`, `dabang_pdf_diff`, `dabang_image_strip_exif`).
   - **CLI (headless)**: Run `dabang pdf <action>` / `dabang image <action>` / `dabang exec <capability-id>` with `--dir <workspace> --input <file-or-glob> --json`.
   - Every call returns **`ExecutionResultEnvelope v1`** (`ok`, `exitCode`, `summary`, `stats`, `artifacts[].sha256`, `data`, `warnings`, `error`, `reviewUrl`).
2. **Multi-step pipeline or large batch** (e.g. OCR → compress → page-numbers, or video → whisper → translate → burn subtitles)
   - Author or reuse a declarative **Recipe v2 DAG** (`.yaml` / `.json`).
   - Validate statically first (`dabang_validate_recipe` / `dabang validate`) — `<50ms`, zero external execution.
   - Run asynchronously (`dabang_run_recipe` / `dabang run`) and inspect progress via `dabang_job_status`.
3. **Discover what is installed on this machine**
   - MCP: `dabang_list_capabilities` (kits + adapters + entitlements) or `dabang_list_adapters` / `dabang_list_recipes`.
   - CLI: `dabang kit list --json`, `dabang adapters list --dir <workspace> --json`, `dabang doctor --json`.

## Handling Exit Codes & Pro Entitlements

Never loop or write a workaround script blindly when a call returns non-zero:

| `exitCode` | Meaning                                   | What to do                                                                                                           |
| ---------: | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
|        `0` | Success                                   | Verify `artifacts[].relPath` & `sha256`, report `summary` + `reviewUrl`                                              |
|        `1` | Runtime / file error                      | Read `error.code` & `error.message`; check corrupted/encrypted input                                                 |
|        `2` | Invalid arguments / recipe                | Fix options or recipe fields from `error.hint` / `diagnostics` in 1 pass                                             |
|        `3` | Missing optional binary (e.g. `ocrmypdf`) | Surface `error.installHint` to the user                                                                              |
|        `4` | Trust / approval / Pro license required   | Surface `error.hint` (e.g. `dabang trust <id>` or `dabang license import` + `dabang kit install`) — **never bypass** |

## Installing Commercial Pro Kits (Open-Core)

When a Pro capability (e.g. `pdf.redact`, `pdf.extract-tables`, `pdf.diff`) is not installed or licensed:

1. User activates offline ES256 license: `dabang license import --token <es256-jws>`
2. User installs the commercial kit bundle: `dabang kit install <path-or-url> [--sha256 <hex>]`
3. Once installed under `~/.dabang/kits/`, the kit runs **100% offline** with zero telemetry.

## Hard Safety Rules

- **Never overwrite originals by default**: Outputs always land in isolated `dabang-output/<jobId>/`. Only pass `--approve-destructive` / `approveDestructive: true` when the user explicitly asks to overwrite originals.
- **No external uploads**: All processing happens locally inside allowlisted `--dir` workspace roots.
- **Respect trust & license gates**: Never tamper with `~/.dabang/trusted-adapters.json` or `~/.dabang/license.json`.
- **Always hand back verifiable evidence**: Include artifact `relPath`, key `stats`/`metadata`, and `reviewUrl` when relevant.
