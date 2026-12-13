# Dabang Recipe v2 DAG Syntax Reference

Dabang Recipes (`version: 2`) are lightweight, acyclic, statically type-checked workflow graphs authored in YAML (or JSON).

## Unified Data Kinds

| Kind        | Meaning                                                                                |
| :---------- | :------------------------------------------------------------------------------------- |
| `file-ref`  | Workspace-relative path reference to a local file (zero-copy, safe for GB-scale media) |
| `file-set`  | Collection of `file-ref` items                                                         |
| `bytes`     | In-memory binary buffer (browser/Wasm pipelines)                                       |
| `image`     | Decoded pixel buffer (browser raster pipelines)                                        |
| `subtitles` | Timestamped SRT or VTT subtitle text                                                   |
| `text`      | Plain text or Markdown (`text/plain`, `text/markdown`)                                 |
| `json`      | Structured JSON payload                                                                |

## References & Guards

- Input reference: `$input.<slot>` (or `$input` when only one input slot is declared)
- Upstream step output: `$steps.<stepId>.output`
- Named multi-input map:
  ```yaml
  in:
    video: $input.source
    subtitles: $steps.translate.output
  ```
- Parameter substitution inside `with`: `$params.<name>`
- Optional step guard: `when: $params.<booleanParam>` (only declared boolean params allowed — no arbitrary expressions or loops)

## Example 1 — Multi-Input Video Subtitles + Local Translate + Mux

```yaml
version: 2
id: video-subtitles-translate-burn
name: Video Subtitles + Local Translate + Mux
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
    with: { sampleRate: 16000, channels: 1 }
  - id: transcribe
    uses: whisper.transcribe
    in: $steps.extract.output
    with: { model: $params.whisperModel, language: auto, format: srt }
  - id: translate
    uses: llm.translate-subtitles
    in: $steps.transcribe.output
    with:
      { targetLanguage: $params.targetLanguage, bilingual: $params.bilingual }
  - id: mux
    uses: ffmpeg.mux-subtitles
    when: $params.muxSubtitles
    in:
      video: $input.source
      subtitles: $steps.translate.output
    with: { mode: $params.muxMode }
outputs:
  - from: $steps.translate.output
    role: review-primary
  - from: $steps.mux.output
    optional: true
```

## Example 2 — Heterogeneous Document CLI + Local LLM + External MCP

```yaml
version: 2
id: private-docs-digest
name: Private Document Digest (Offline)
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
    with: { wrap: none }
  - id: summarize
    uses: llm.summarize-transcript
    in: $steps.to_md.output
    with: { language: $params.language, style: executive-brief }
  - id: index_note
    uses: mcp:local-notes.save_digest
    when: $params.sendToNotesMcp
    in: $steps.summarize.output
    with: { folder: "dabang-digests" }
outputs:
  - from: $steps.to_md.output
  - from: $steps.summarize.output
    role: review-primary
```
