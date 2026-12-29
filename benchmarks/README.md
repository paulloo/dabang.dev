# Dabang Local Agent Execution Benchmarks

Public, reproducible A/B benchmark suite for evaluating **AI Agent self-written scripts (Group A)** vs **Dabang Local deterministic capabilities (Group B)** per [BENCHMARK-SPEC.md](../docs/BENCHMARK-SPEC.md).

## Tasks (`pdf-v1`)

| Task   | Description                                                                     | Capabilities Exercised                                                |
| ------ | ------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| **T1** | Batch-merge 12 rotated invoices + page numbers + strip metadata                 | `pdf.merge`, `pdf.organize`, `pdf.page-numbers`, `pdf.strip-metadata` |
| **T2** | 25-page spec report text + structured table extraction + scanned page detection | `pdf.info`, `pdf.extract-text`, `pdf.extract-tables`                  |
| **T3** | 3 mixed contracts PII auto-redaction + zero-leak audit report                   | `pdf.redact`                                                          |
| **T4** | Offline scanned PDF OCR + compression verification                              | `pdf.ocr`, `pdf.compress`                                             |
| **T5** | Two-version agreement diff (v1 vs v2) with clause/page/metadata changes         | `pdf.diff`                                                            |

## Commands

```bash
# 1. Generate synthetic deterministic fixtures (zero private/copyrighted data)
bun run benchmarks/generate-fixtures.ts

# 2. Run Dabang Local deterministic benchmark & ground-truth verification
bun run benchmarks/run.ts --suite pdf-v1 --runs 1

# 3. Compare Group A baseline JSON vs Group B Dabang JSON
bun run benchmarks/run.ts --compare path/to/group-a.json path/to/group-b.json
```
