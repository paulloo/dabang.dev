export * from "./core";

export { inspectPdf } from "./src/info";
export type {
  PdfInspectResult,
  PdfMetadataSummary,
  PdfPageInfo,
} from "./src/info";
export { extractPdfText } from "./src/extract-text";
export type {
  ExtractPdfTextOptions,
  ExtractPdfTextResult,
  ExtractedPdfPageText,
} from "./src/extract-text";

export {
  pdfExtractTextOptionsSchema,
  pdfInfoOptionsSchema,
  pdfKitManifest,
  pdfMergeOptionsSchema,
  pdfSplitOptionsSchema,
  pdfStripMetadataOptionsSchema,
} from "./src/capabilities";
