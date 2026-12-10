# `dabang-local` Agent Skill

Official Agent Skill for **Dabang Local** — an open-core (MIT) AI-First Local Workflow Harness that lets AI coding agents orchestrate local open-source media, document, PDF, OCR, image, and LLM tools through statically validated **Recipe v2 DAGs** instead of fragile ad-hoc shell scripts.

## One-Command Install

From the `dabang.dev` repository root:

```bash
# Install into ~/.agents/skills/dabang-local plus any detected agent homes (~/.claude, ~/.codex, ~/.cursor)
bun run local:skill -- install

# Inspect installation status across supported agents
bun run local:skill -- status

# Install explicitly for a specific host or all hosts
bun run local:skill -- install --agent claude
bun run local:skill -- install --agent all

# Install into a project-local skill folder
bun run local:skill -- install --target ./my-project/.agents/skills

# Remove installed copies cleanly
bun run local:skill -- uninstall
```

Or copy this directory (`skills/dabang-local/`) manually into your agent's skills directory (`~/.agents/skills/dabang-local`, `~/.claude/skills/dabang-local`, `~/.codex/skills/dabang-local`, or `~/.cursor/skills/dabang-local`).

## Pair with Built-in MCP Server (Recommended)

Add Dabang Local Runtime as a stdio MCP server in Claude Code / Claude Desktop / Cursor / Codex:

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
        "/path/to/your/workspace"
      ]
    }
  }
}
```

## Built-in Zero-Code Adapters (Offline, Auto-Trusted)

| Adapter ID    | Binary / Engine | Key Capabilities                                                                    | Network          |
| :------------ | :-------------- | :---------------------------------------------------------------------------------- | :--------------- |
| `ffmpeg`      | `ffmpeg`        | `ffmpeg.extract-audio`, `ffmpeg.mux-subtitles` (`soft`/`burn`), `ffmpeg.transcode`  | `none`           |
| `whisper-cpp` | `whisper-cli`   | `whisper.transcribe` (offline GGML SRT/VTT)                                         | `none`           |
| `ollama`      | Local LLM HTTP  | `llm.translate-subtitles`, `llm.summarize-transcript` (Ollama / LM Studio / Strata) | `localhost-only` |
| `wasm-image`  | Built-in Rust   | `image.strip-exif`, `image.optimize-wasm`                                           | `none`           |
| `pandoc`      | `pandoc`        | `pandoc.to-markdown` (DOCX / HTML / EPUB / RTF → GFM Markdown)                      | `none`           |
| `imagemagick` | `magick`        | `imagemagick.convert` (WebP), `imagemagick.to-jpeg`, `imagemagick.watermark-text`   | `none`           |
| `qpdf`        | `qpdf`          | `qpdf.linearize`, `qpdf.extract-pages`, `qpdf.decrypt`                              | `none`           |
| `tesseract`   | `tesseract`     | `tesseract.ocr-text`, `tesseract.ocr-tsv`                                           | `none`           |
| `ocrmypdf`    | `ocrmypdf`      | `ocrmypdf.add-text-layer` (searchable scanned PDFs)                                 | `none`           |

### Opt-In Community Examples (`packages/local-engines/adapters/examples/`)

Copy into `<workspace>/.dabang/adapters/` or `~/.dabang/adapters/`, inspect permissions, and approve once with `bun run local:trust -- <adapter-id> --dir <workspace>`:

- `markitdown.adapter.yaml` — Microsoft MarkItDown CLI (`network: none`)
- `local-notes-mcp.adapter.yaml` — External local stdio MCP bridge (`network: none`)
- `yt-dlp.adapter.yaml` — Media downloader from workspace `.url.txt` batch files (**`network: outbound`** — intentionally opt-in, never auto-trusted)

## Included Example Recipes (`examples/`)

- [`examples/docs-to-markdown-digest.recipe.yaml`](./examples/docs-to-markdown-digest.recipe.yaml) — Pandoc → local LLM executive brief
- [`examples/image-batch-webp-watermark.recipe.yaml`](./examples/image-batch-webp-watermark.recipe.yaml) — ImageMagick batch WebP optimize + optional watermark
- [`examples/image-ocr-summary.recipe.yaml`](./examples/image-ocr-summary.recipe.yaml) — Tesseract offline OCR → local LLM digest
- [`examples/pdf-ocr-optimize.recipe.yaml`](./examples/pdf-ocr-optimize.recipe.yaml) — OCRmyPDF searchable layer → QPDF fast-web linearize

Validate any example instantly in `<50ms`:

```bash
bun run local:validate -- skills/dabang-local/examples/image-batch-webp-watermark.recipe.yaml --json
```
