import { EncryptedPDFError, PDFDocument, PDFName } from "pdf-lib";
import { pdfError } from "./errors";
import { normalizeQuarter } from "./page-edits";
import { visibleSize } from "./visible-space";
import { extractPdfText } from "./extract-text";

export type PdfPageInfo = {
  page: number;
  widthPt: number;
  heightPt: number;
  rotation: 0 | 90 | 180 | 270;
  visibleWidthPt: number;
  visibleHeightPt: number;
  charCount?: number;
  likelyScanned?: boolean;
};

export type PdfMetadataSummary = {
  title: string | null;
  author: string | null;
  subject: string | null;
  keywords: string | null;
  creator: string | null;
  producer: string | null;
  creationDate: string | null;
  modificationDate: string | null;
  hasXmpMetadata: boolean;
};

export type PdfInspectResult = {
  byteSize: number;
  encrypted: boolean;
  pageCount: number;
  metadata: PdfMetadataSummary;
  pages: PdfPageInfo[];
  textStats?: {
    totalChars: number;
    lowTextPages: number[];
    likelyScannedDocument: boolean;
  };
};

function safeDateIso(fn: () => Date | undefined): string | null {
  try {
    const d = fn();
    return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
  } catch {
    return null;
  }
}

export async function inspectPdf(
  bytes: Uint8Array,
  options?: { detectText?: boolean; lowTextThreshold?: number },
): Promise<PdfInspectResult> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    if (error instanceof EncryptedPDFError) {
      return {
        byteSize: bytes.byteLength,
        encrypted: true,
        pageCount: 0,
        metadata: {
          title: null,
          author: null,
          subject: null,
          keywords: null,
          creator: null,
          producer: null,
          creationDate: null,
          modificationDate: null,
          hasXmpMetadata: false,
        },
        pages: [],
      };
    }
    throw pdfError({ code: "invalid" }, error);
  }

  const pageCount = doc.getPageCount();
  const hasXmpMetadata = doc.catalog.has(PDFName.of("Metadata"));
  const metadata: PdfMetadataSummary = {
    title: doc.getTitle() ?? null,
    author: doc.getAuthor() ?? null,
    subject: doc.getSubject() ?? null,
    keywords: doc.getKeywords() ?? null,
    creator: doc.getCreator() ?? null,
    producer: doc.getProducer() ?? null,
    creationDate: safeDateIso(() => doc.getCreationDate()),
    modificationDate: safeDateIso(() => doc.getModificationDate()),
    hasXmpMetadata,
  };

  const pages: PdfPageInfo[] = [];
  for (let i = 0; i < pageCount; i++) {
    const page = doc.getPage(i);
    const crop = page.getCropBox();
    const rotation = normalizeQuarter(page.getRotation().angle);
    const vis = visibleSize(crop, rotation);
    pages.push({
      page: i + 1,
      widthPt: Math.round(crop.width * 100) / 100,
      heightPt: Math.round(crop.height * 100) / 100,
      rotation,
      visibleWidthPt: Math.round(vis.width * 100) / 100,
      visibleHeightPt: Math.round(vis.height * 100) / 100,
    });
  }

  if (options?.detectText && pageCount > 0) {
    const threshold = options.lowTextThreshold ?? 20;
    const extracted = await extractPdfText(bytes, {
      lowTextThreshold: threshold,
    });
    for (const p of extracted.pages) {
      const target = pages[p.page - 1];
      if (target) {
        target.charCount = p.charCount;
        target.likelyScanned = p.likelyScanned;
      }
    }
    return {
      byteSize: bytes.byteLength,
      encrypted: false,
      pageCount,
      metadata,
      pages,
      textStats: {
        totalChars: extracted.totalChars,
        lowTextPages: extracted.lowTextPages,
        likelyScannedDocument:
          pageCount > 0 && extracted.lowTextPages.length === pageCount,
      },
    };
  }

  return {
    byteSize: bytes.byteLength,
    encrypted: false,
    pageCount,
    metadata,
    pages,
  };
}
