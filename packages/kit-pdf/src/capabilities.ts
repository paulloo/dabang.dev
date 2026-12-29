import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  failure,
  type FileRefValue,
  type KitCapabilityDefinition,
  type KitManifest,
} from "@repo/workflow-core";
import { extractPdfText } from "./extract-text";
import { inspectPdf } from "./info";
import { mergePdfs } from "./merge";
import { parsePageRange, toSplitSelection } from "./page-range";
import { loadPdf } from "./pdf-load";
import { splitPdf } from "./split";
import { stripPdfMetadata } from "./strip-metadata";

function stemOf(filename: string): string {
  const base = path.basename(filename);
  const ext = path.extname(base);
  return ext ? base.slice(0, -ext.length) : base;
}

export const pdfInfoOptionsSchema = z.object({
  detectText: z
    .boolean()
    .default(true)
    .describe("Inspect text layer per page to flag likely scanned pages."),
  lowTextThreshold: z
    .number()
    .int()
    .min(1)
    .max(500)
    .default(20)
    .describe(
      "Character count below which a page is flagged as likely scanned.",
    ),
});

export const pdfMergeOptionsSchema = z.object({
  outputName: z
    .string()
    .min(1)
    .max(120)
    .default("merged.pdf")
    .describe("Output merged PDF file name inside the job output directory."),
});

export const pdfSplitOptionsSchema = z.object({
  range: z
    .string()
    .optional()
    .describe(
      'Page range expression (e.g. "1-2,4-5"). Omit to split every page or use `every`.',
    ),
  grouping: z
    .enum(["per-range", "single"])
    .default("per-range")
    .describe(
      '"per-range" emits one PDF per comma-separated range; "single" combines selected pages into one PDF.',
    ),
  every: z
    .number()
    .int()
    .min(1)
    .max(1000)
    .optional()
    .describe(
      "Split into fixed-size chunks of N pages (when range is omitted).",
    ),
});

export const pdfExtractTextOptionsSchema = z.object({
  pages: z
    .string()
    .optional()
    .describe(
      'Optional 1-indexed page range (e.g. "1-3,5"). Defaults to all pages.',
    ),
  format: z
    .enum(["json", "markdown"])
    .default("json")
    .describe("Output format: structured JSON (default) or Markdown text."),
  lowTextThreshold: z.number().int().min(1).max(500).default(20),
});

export const pdfStripMetadataOptionsSchema = z.object({});

const pdfInfoCapability: KitCapabilityDefinition = {
  id: "pdf.info",
  kit: "pdf",
  cliAlias: "info",
  title: "Inspect PDF Structure & Metadata",
  description:
    "Inspect PDF page count, page dimensions/rotations, encryption status, metadata, and detect scanned pages needing OCR.",
  runtime: "any",
  entitlement: "free",
  inputMode: "per-file",
  input: "file-ref",
  output: "json",
  requiredEngines: [],
  permissions: { filesystem: "read-only", network: "none" },
  optionsSchema: pdfInfoOptionsSchema,
  async execute({ input, options, ctx }) {
    if (!("kind" in input) || input.kind !== "file-ref") {
      throw failure("kind_mismatch");
    }
    const parsed = pdfInfoOptionsSchema.parse(options);
    const absIn = await ctx.resolveRead(input.relPath, input.rootId);
    const raw = await readFile(absIn);
    const info = await inspectPdf(new Uint8Array(raw), {
      detectText: parsed.detectText,
      lowTextThreshold: parsed.lowTextThreshold,
    });
    const warnings: string[] = [];
    if (info.encrypted) {
      warnings.push(
        "PDF is password-encrypted; unlock before editing or extracting text.",
      );
    } else if (info.textStats && info.textStats.lowTextPages.length > 0) {
      warnings.push(
        `${info.textStats.lowTextPages.length} page(s) have little or no extractable text (${info.textStats.lowTextPages.join(", ")}); OCR may be required.`,
      );
    }
    return {
      value: {
        kind: "json",
        name: `${stemOf(input.name)}.info.json`,
        data: info,
        schemaId: "dabang.pdf.info.v1",
      },
      summary: info.encrypted
        ? `${input.name}: encrypted PDF (${info.byteSize} bytes)`
        : `${input.name}: ${info.pageCount} page(s), ${info.byteSize} bytes${info.textStats?.lowTextPages.length ? `, ${info.textStats.lowTextPages.length} likely scanned page(s)` : ""}`,
      warnings,
      metadata: {
        pageCount: info.pageCount,
        encrypted: info.encrypted,
        lowTextPages: info.textStats?.lowTextPages ?? [],
      },
    };
  },
};

const pdfMergeCapability: KitCapabilityDefinition = {
  id: "pdf.merge",
  kit: "pdf",
  cliAlias: "merge",
  title: "Merge Multiple PDFs",
  description:
    "Merge multiple PDF files (in input order) into a single PDF document locally with zero external dependencies.",
  runtime: "any",
  entitlement: "free",
  inputMode: "file-set",
  input: "file-set",
  output: "file-ref",
  requiredEngines: [],
  permissions: { filesystem: "workspace-write", network: "none" },
  optionsSchema: pdfMergeOptionsSchema,
  async execute({ input, options, ctx }) {
    if (!("kind" in input) || input.kind !== "file-set") {
      throw failure("kind_mismatch");
    }
    if (input.items.length < 2) {
      throw failure("invalid_options");
    }
    const parsed = pdfMergeOptionsSchema.parse(options);
    const outName = parsed.outputName.toLowerCase().endsWith(".pdf")
      ? path.basename(parsed.outputName)
      : `${path.basename(parsed.outputName)}.pdf`;

    const buffers: Uint8Array[] = [];
    const sourceMap: {
      file: string;
      startPage: number;
      endPage: number;
      pageCount: number;
    }[] = [];
    let cursor = 1;
    for (const item of input.items) {
      const absIn = await ctx.resolveRead(item.relPath, item.rootId);
      const raw = new Uint8Array(await readFile(absIn));
      const doc = await loadPdf(raw);
      const count = doc.getPageCount();
      sourceMap.push({
        file: item.relPath,
        startPage: cursor,
        endPage: cursor + count - 1,
        pageCount: count,
      });
      cursor += count;
      buffers.push(raw);
    }

    const merged = await mergePdfs(buffers);
    const out = await ctx.outputPath(outName);
    await writeFile(out.absPath, merged);
    const totalPages = cursor - 1;

    return {
      value: {
        kind: "file-ref",
        rootId: ctx.rootId,
        relPath: out.relPath,
        name: path.basename(out.relPath),
        mime: "application/pdf",
        size: merged.byteLength,
      },
      summary: `Merged ${input.items.length} PDF(s) into ${out.relPath} (${totalPages} total page(s))`,
      metadata: {
        totalPages,
        sourceCount: input.items.length,
        sources: sourceMap,
      },
    };
  },
};

const pdfSplitCapability: KitCapabilityDefinition = {
  id: "pdf.split",
  kit: "pdf",
  cliAlias: "split",
  title: "Split PDF by Page Ranges or Chunks",
  description:
    "Split a PDF into separate files by page range expression (e.g. '1-2,3-5') or fixed page chunks.",
  runtime: "any",
  entitlement: "free",
  inputMode: "per-file",
  input: "file-ref",
  output: "file-set",
  requiredEngines: [],
  permissions: { filesystem: "workspace-write", network: "none" },
  optionsSchema: pdfSplitOptionsSchema,
  async execute({ input, options, ctx }) {
    if (!("kind" in input) || input.kind !== "file-ref") {
      throw failure("kind_mismatch");
    }
    const parsed = pdfSplitOptionsSchema.parse(options);
    const absIn = await ctx.resolveRead(input.relPath, input.rootId);
    const raw = new Uint8Array(await readFile(absIn));
    const doc = await loadPdf(raw);
    const pageCount = doc.getPageCount();

    let groups: number[][];
    if (parsed.range && parsed.range.trim()) {
      const rangeParsed = parsePageRange(parsed.range, pageCount);
      if (!rangeParsed.ok) throw failure("invalid_options");
      groups = toSplitSelection(rangeParsed).groups;
    } else {
      const chunk = parsed.every ?? 1;
      groups = [];
      for (let start = 1; start <= pageCount; start += chunk) {
        const end = Math.min(pageCount, start + chunk - 1);
        const pages: number[] = [];
        for (let p = start; p <= end; p++) pages.push(p);
        groups.push(pages);
      }
    }

    const parts = await splitPdf(raw, groups, parsed.grouping);
    const stem = stemOf(input.name);
    const items: FileRefValue[] = [];
    for (const part of parts) {
      const safeLabel = part.label.replace(/[^0-9a-zA-Z_-]+/g, "_");
      const out = await ctx.outputPath(`${stem}.p${safeLabel}.pdf`);
      await writeFile(out.absPath, part.bytes);
      items.push({
        kind: "file-ref",
        rootId: ctx.rootId,
        relPath: out.relPath,
        name: path.basename(out.relPath),
        mime: "application/pdf",
        size: part.bytes.byteLength,
      });
    }

    return {
      value: {
        kind: "file-set",
        name: `${stem}.split`,
        items,
      },
      summary: `Split ${input.name} (${pageCount} page(s)) into ${items.length} PDF file(s)`,
      metadata: {
        sourcePages: pageCount,
        outputFiles: items.length,
      },
    };
  },
};

const pdfExtractTextCapability: KitCapabilityDefinition = {
  id: "pdf.extract-text",
  kit: "pdf",
  cliAlias: "extract-text",
  title: "Extract PDF Text (Structured JSON/Markdown)",
  description:
    "Extract per-page text from a PDF locally using pdf.js (zero external binaries) and report low-text scanned pages.",
  runtime: "any",
  entitlement: "free",
  inputMode: "per-file",
  input: "file-ref",
  output: "json",
  requiredEngines: [],
  permissions: { filesystem: "read-only", network: "none" },
  optionsSchema: pdfExtractTextOptionsSchema,
  async execute({ input, options, ctx }) {
    if (!("kind" in input) || input.kind !== "file-ref") {
      throw failure("kind_mismatch");
    }
    const parsed = pdfExtractTextOptionsSchema.parse(options);
    const absIn = await ctx.resolveRead(input.relPath, input.rootId);
    const raw = new Uint8Array(await readFile(absIn));
    const extracted = await extractPdfText(raw, {
      pages: parsed.pages,
      lowTextThreshold: parsed.lowTextThreshold,
    });

    const warnings: string[] = [];
    if (extracted.lowTextPages.length > 0) {
      warnings.push(
        `Low text on page(s) ${extracted.lowTextPages.join(", ")}. Consider running OCR (ocrmypdf.ocr / pdf.ocr).`,
      );
    }

    if (parsed.format === "markdown") {
      return {
        value: {
          kind: "text",
          name: `${stemOf(input.name)}.md`,
          mime: "text/markdown",
          content: extracted.markdown,
        },
        summary: `Extracted ${extracted.totalChars} char(s) from ${extracted.extractedPages}/${extracted.pageCount} page(s) of ${input.name}`,
        warnings,
        metadata: {
          pageCount: extracted.pageCount,
          extractedPages: extracted.extractedPages,
          totalChars: extracted.totalChars,
          lowTextPages: extracted.lowTextPages,
        },
      };
    }

    return {
      value: {
        kind: "json",
        name: `${stemOf(input.name)}.text.json`,
        data: {
          source: input.relPath,
          pageCount: extracted.pageCount,
          extractedPages: extracted.extractedPages,
          totalChars: extracted.totalChars,
          lowTextPages: extracted.lowTextPages,
          pages: extracted.pages,
        },
        schemaId: "dabang.pdf.extract-text.v1",
      },
      summary: `Extracted ${extracted.totalChars} char(s) from ${extracted.extractedPages}/${extracted.pageCount} page(s) of ${input.name}`,
      warnings,
      metadata: {
        pageCount: extracted.pageCount,
        extractedPages: extracted.extractedPages,
        totalChars: extracted.totalChars,
        lowTextPages: extracted.lowTextPages,
      },
    };
  },
};

const pdfStripMetadataCapability: KitCapabilityDefinition = {
  id: "pdf.strip-metadata",
  kit: "pdf",
  cliAlias: "strip-metadata",
  title: "Strip PDF Privacy Metadata",
  description:
    "Remove Author, Creator, Producer, timestamps, and XMP metadata streams from a PDF locally.",
  runtime: "any",
  entitlement: "free",
  inputMode: "per-file",
  input: "file-ref",
  output: "file-ref",
  requiredEngines: [],
  permissions: { filesystem: "workspace-write", network: "none" },
  optionsSchema: pdfStripMetadataOptionsSchema,
  async execute({ input, options, ctx }) {
    if (!("kind" in input) || input.kind !== "file-ref") {
      throw failure("kind_mismatch");
    }
    pdfStripMetadataOptionsSchema.parse(options);
    const absIn = await ctx.resolveRead(input.relPath, input.rootId);
    const raw = new Uint8Array(await readFile(absIn));
    const cleaned = await stripPdfMetadata(raw);
    const out = await ctx.outputPath(`${stemOf(input.name)}.clean.pdf`);
    await writeFile(out.absPath, cleaned.bytes);
    return {
      value: {
        kind: "file-ref",
        rootId: ctx.rootId,
        relPath: out.relPath,
        name: path.basename(out.relPath),
        mime: "application/pdf",
        size: cleaned.bytes.byteLength,
      },
      summary: `Stripped ${cleaned.removedFields.length} metadata field(s) from ${input.name} -> ${out.relPath}`,
      metadata: {
        removedFields: cleaned.removedFields,
        hadXmpMetadata: cleaned.hadXmpMetadata,
        originalBytes: cleaned.originalBytes,
        outputBytes: cleaned.outputBytes,
      },
    };
  },
};

export const pdfKitManifest: KitManifest = {
  schemaVersion: 1,
  id: "pdf",
  name: "Dabang PDF Kit (Free Core)",
  version: "0.1.0",
  description:
    "Zero-dependency pure JS/TS PDF inspection, merging, splitting, text extraction, and metadata stripping.",
  license: "MIT",
  capabilities: [
    pdfInfoCapability,
    pdfMergeCapability,
    pdfSplitCapability,
    pdfExtractTextCapability,
    pdfStripMetadataCapability,
  ],
};
