import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  extractPdfText,
  inspectPdf,
  mergePdfs,
  pdfKitManifest,
  splitPdf,
  stripPdfMetadata,
} from "../index";

async function makeSamplePdf(
  pages: { text?: string; width?: number; height?: number }[],
  meta?: { title?: string; author?: string; creator?: string },
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  if (meta?.title) doc.setTitle(meta.title);
  if (meta?.author) doc.setAuthor(meta.author);
  if (meta?.creator) doc.setCreator(meta.creator);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const spec of pages) {
    const page = doc.addPage([spec.width ?? 595, spec.height ?? 842]);
    if (spec.text) {
      page.drawText(spec.text, { x: 48, y: 760, size: 14, font });
    }
  }
  return doc.save();
}

describe("@repo/kit-pdf", () => {
  it("inspects page dimensions, metadata, and scanned page detection", async () => {
    const bytes = await makeSamplePdf(
      [{ text: "Hello Dabang Local PDF Kit contract page one." }, { text: "" }],
      { title: "Invoice #42", author: "Alice" },
    );

    const info = await inspectPdf(bytes, { detectText: true });
    expect(info.encrypted).toBe(false);
    expect(info.pageCount).toBe(2);
    expect(info.metadata.title).toBe("Invoice #42");
    expect(info.metadata.author).toBe("Alice");
    expect(info.pages).toHaveLength(2);
    expect(info.textStats?.lowTextPages).toEqual([2]);
    expect(info.pages[0]?.likelyScanned).toBe(false);
    expect(info.pages[1]?.likelyScanned).toBe(true);
  });

  it("extracts text per page and generates markdown output", async () => {
    const bytes = await makeSamplePdf([
      { text: "Clause 1: Confidentiality obligations apply locally." },
      { text: "Clause 2: Zero cloud uploads." },
    ]);

    const res = await extractPdfText(bytes);
    expect(res.pageCount).toBe(2);
    expect(res.pages[0]?.text).toContain("Confidentiality");
    expect(res.pages[1]?.text).toContain("Zero cloud uploads");
    expect(res.lowTextPages).toEqual([]);
    expect(res.markdown).toContain("## Page 1");
    expect(res.markdown).toContain("## Page 2");
  });

  it("strips privacy metadata fields completely", async () => {
    const bytes = await makeSamplePdf([{ text: "Clean me" }], {
      title: "Secret Plan",
      author: "John Doe",
      creator: "Private App",
    });

    const cleaned = await stripPdfMetadata(bytes);
    expect(cleaned.removedFields).toContain("title");
    expect(cleaned.removedFields).toContain("author");
    expect(cleaned.removedFields).toContain("creator");

    const after = await inspectPdf(cleaned.bytes, { detectText: false });
    expect(after.metadata.title ?? "").toBe("");
    expect(after.metadata.author ?? "").toBe("");
    expect(after.metadata.creator ?? "").toBe("");
    expect(after.pageCount).toBe(1);
  });

  it("merges and splits PDFs deterministically", async () => {
    const a = await makeSamplePdf([
      { text: "Doc A Page 1" },
      { text: "Doc A Page 2" },
    ]);
    const b = await makeSamplePdf([{ text: "Doc B Page 1" }]);

    const merged = await mergePdfs([a, b]);
    const mergedInfo = await inspectPdf(merged, { detectText: false });
    expect(mergedInfo.pageCount).toBe(3);

    const parts = await splitPdf(merged, [[1, 2], [3]], "per-range");
    expect(parts).toHaveLength(2);
    expect(
      (await inspectPdf(parts[0]!.bytes, { detectText: false })).pageCount,
    ).toBe(2);
    expect(
      (await inspectPdf(parts[1]!.bytes, { detectText: false })).pageCount,
    ).toBe(1);
  });

  it("exposes 5 free capabilities in pdfKitManifest", () => {
    expect(pdfKitManifest.id).toBe("pdf");
    expect(pdfKitManifest.capabilities.map((c) => c.id)).toEqual([
      "pdf.info",
      "pdf.merge",
      "pdf.split",
      "pdf.extract-text",
      "pdf.strip-metadata",
    ]);
    expect(
      pdfKitManifest.capabilities.every((c) => c.entitlement === "free"),
    ).toBe(true);
  });
});
