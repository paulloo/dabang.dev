import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { pdfError } from "./errors";
import { parsePageRange } from "./page-range";

export type ExtractedPdfPageText = {
  page: number;
  text: string;
  charCount: number;
  likelyScanned: boolean;
};

export type ExtractPdfTextOptions = {
  /** Optional 1-indexed page range expression, e.g. "1-3,5". Defaults to all pages. */
  pages?: string;
  /** Pages with fewer non-whitespace characters than this threshold are flagged as likely scanned. */
  lowTextThreshold?: number;
};

export type ExtractPdfTextResult = {
  pageCount: number;
  extractedPages: number;
  totalChars: number;
  lowTextPages: number[];
  pages: ExtractedPdfPageText[];
  markdown: string;
};

type PdfJsModule = {
  version?: string;
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(params: Record<string, unknown>): {
    promise: Promise<{
      numPages: number;
      getPage(pageNumber: number): Promise<{
        getTextContent(): Promise<{
          items: { str?: string; hasEOL?: boolean }[];
        }>;
      }>;
      destroy?: () => Promise<void>;
    }>;
    destroy?: () => Promise<void>;
  };
};

let pdfjsLoaded: Promise<{ mod: PdfJsModule; workerMod: unknown }> | null =
  null;

/**
 * Minimal 2D affine DOMMatrix polyfill for pure Node.js environments (where
 * `@napi-rs/canvas` is not installed). Sufficient for pdf.js text extraction.
 */
function ensureNodePdfJsGlobals(): void {
  const g = globalThis as Record<string, unknown>;
  if (typeof g.DOMMatrix === "undefined") {
    class MinimalDOMMatrix {
      a = 1;
      b = 0;
      c = 0;
      d = 1;
      e = 0;
      f = 0;
      constructor(init?: number[] | Float32Array | Float64Array) {
        if (init && init.length >= 6) {
          [this.a, this.b, this.c, this.d, this.e, this.f] = [
            init[0]!,
            init[1]!,
            init[2]!,
            init[3]!,
            init[4]!,
            init[5]!,
          ];
        }
      }
      multiply(other: MinimalDOMMatrix): MinimalDOMMatrix {
        return new MinimalDOMMatrix([
          this.a * other.a + this.c * other.b,
          this.b * other.a + this.d * other.b,
          this.a * other.c + this.c * other.d,
          this.b * other.c + this.d * other.d,
          this.a * other.e + this.c * other.f + this.e,
          this.b * other.e + this.d * other.f + this.f,
        ]);
      }
      translate(tx: number, ty = 0): MinimalDOMMatrix {
        return this.multiply(new MinimalDOMMatrix([1, 0, 0, 1, tx, ty]));
      }
      scale(sx: number, sy = sx): MinimalDOMMatrix {
        return this.multiply(new MinimalDOMMatrix([sx, 0, 0, sy, 0, 0]));
      }
      invertSelf(): MinimalDOMMatrix {
        const det = this.a * this.d - this.b * this.c;
        if (!det) return this;
        const { a, b, c, d, e, f } = this;
        this.a = d / det;
        this.b = -b / det;
        this.c = -c / det;
        this.d = a / det;
        this.e = (c * f - d * e) / det;
        this.f = (b * e - a * f) / det;
        return this;
      }
    }
    g.DOMMatrix = MinimalDOMMatrix;
  }
  if (typeof g.Path2D === "undefined") {
    g.Path2D = class MinimalPath2D {};
  }
}

async function getPdfJs(): Promise<PdfJsModule> {
  if (!pdfjsLoaded) {
    pdfjsLoaded = (async () => {
      ensureNodePdfJsGlobals();
      const origWarn = console.warn;
      const origLog = console.log;
      const isCanvasNoise = (args: unknown[]) =>
        typeof args[0] === "string" &&
        (args[0].includes("@napi-rs/canvas") ||
          args[0].includes("Cannot polyfill"));
      console.warn = (...args: unknown[]) => {
        if (!isCanvasNoise(args)) origWarn(...args);
      };
      console.log = (...args: unknown[]) => {
        if (!isCanvasNoise(args)) origLog(...args);
      };
      let mod: PdfJsModule;
      try {
        mod =
          (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as PdfJsModule;
      } finally {
        console.warn = origWarn;
        console.log = origLog;
      }
      let workerMod: unknown = null;
      try {
        const here = path.dirname(fileURLToPath(import.meta.url));
        const packagedWorker = path.resolve(
          here,
          "../assets/pdf/pdf.worker.mjs",
        );
        const workerPath = existsSync(packagedWorker)
          ? packagedWorker
          : createRequire(import.meta.url).resolve(
              "pdfjs-dist/legacy/build/pdf.worker.mjs",
            );
        const workerHref = pathToFileURL(workerPath).href;
        mod.GlobalWorkerOptions.workerSrc = workerHref;
        workerMod = await import(workerHref);
      } catch {
        // Fallback: pdfjs-dist legacy build resolves its sibling worker automatically.
      }
      return { mod, workerMod };
    })();
  }
  const { mod, workerMod } = await pdfjsLoaded;
  // Isolate globalThis.pdfjsWorker per kit so independent pdfjs-dist versions
  // (e.g. MIT Core vs external Pro kits) coexist cleanly in long-lived MCP processes.
  if (workerMod) {
    (globalThis as Record<string, unknown>).pdfjsWorker = workerMod;
  }
  return mod;
}

export async function extractPdfText(
  bytes: Uint8Array,
  options: ExtractPdfTextOptions = {},
): Promise<ExtractPdfTextResult> {
  const threshold = options.lowTextThreshold ?? 20;
  const pdfjs = await getPdfJs();

  let task: ReturnType<PdfJsModule["getDocument"]>;
  let doc: Awaited<ReturnType<PdfJsModule["getDocument"]>["promise"]>;
  try {
    // Pass a fresh Uint8Array copy so pdf.js never detaches caller buffers.
    task = pdfjs.getDocument({
      data: new Uint8Array(bytes),
      isEvalSupported: false,
      useSystemFonts: true,
      disableFontFace: true,
      verbosity: 0,
    });
    doc = await task.promise;
  } catch (error) {
    const name =
      error && typeof error === "object" && "name" in error
        ? String((error as { name?: unknown }).name)
        : "";
    if (name === "PasswordException") {
      throw pdfError({ code: "encrypted" }, error);
    }
    throw pdfError({ code: "invalid" }, error);
  }

  try {
    const pageCount = doc.numPages;
    if (pageCount === 0) throw pdfError({ code: "empty" });

    let targetPages: number[];
    if (options.pages && options.pages.trim()) {
      const parsed = parsePageRange(options.pages, pageCount);
      if (!parsed.ok) throw pdfError(parsed.error);
      targetPages = [...new Set(parsed.pages)].sort((a, b) => a - b);
    } else {
      targetPages = Array.from({ length: pageCount }, (_, i) => i + 1);
    }

    const pages: ExtractedPdfPageText[] = [];
    const lowTextPages: number[] = [];
    let totalChars = 0;

    for (const pageNum of targetPages) {
      const page = await doc.getPage(pageNum);
      const content = await page.getTextContent();
      const parts: string[] = [];
      for (const item of content.items) {
        if (typeof item.str === "string") {
          parts.push(item.str);
          if (item.hasEOL) parts.push("\n");
        }
      }
      const text = parts
        .join(" ")
        .replace(/ +\n/g, "\n")
        .replace(/\n +/g, "\n")
        .replace(/[ \t]{2,}/g, " ")
        .trim();
      const nonWhitespaceChars = text.replace(/\s+/g, "").length;
      const likelyScanned = nonWhitespaceChars < threshold;
      if (likelyScanned) lowTextPages.push(pageNum);
      totalChars += nonWhitespaceChars;
      pages.push({
        page: pageNum,
        text,
        charCount: nonWhitespaceChars,
        likelyScanned,
      });
    }

    const markdown = pages
      .map((p) => `## Page ${p.page}\n\n${p.text || "_(no extractable text)_"}`)
      .join("\n\n");

    return {
      pageCount,
      extractedPages: pages.length,
      totalChars,
      lowTextPages,
      pages,
      markdown,
    };
  } finally {
    if (typeof doc.destroy === "function") {
      await doc.destroy().catch(() => {});
    } else if (task && typeof task.destroy === "function") {
      await task.destroy().catch(() => {});
    }
  }
}
