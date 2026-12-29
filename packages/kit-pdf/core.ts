export { PdfToolkitError, decodePdfError, pdfError } from "./src/errors";
export type { PdfError, PdfErrorCode } from "./src/errors";
export type {
  OrganizeOp,
  Quarter,
  SplitGrouping,
  SplitOutput,
} from "./src/types";
export { loadPdf } from "./src/pdf-load";
export { mergePdfs } from "./src/merge";
export { splitPdf } from "./src/split";
export { organizePdf } from "./src/organize";
export { reorderPdf } from "./src/reorder";
export {
  formatPageRange,
  parsePageRange,
  toReorderSequence,
  toSplitSelection,
} from "./src/page-range";
export type { PageRangeParse, PageRangeToken } from "./src/page-range";
export { assertPageSelection } from "./src/page-guard";
export {
  HISTORY_LIMIT,
  createEditState,
  editReducer,
  isDirty,
  normalizeQuarter,
  summarizeEdits,
  toOrganizeOps,
} from "./src/page-edits";
export type {
  EditAction,
  EditState,
  EditSummary,
  EditedPage,
} from "./src/page-edits";
export { toPagePlacement, visibleSize } from "./src/visible-space";
export type { Box, PagePlacement, Size } from "./src/visible-space";
export {
  DEFAULT_PAGE_NUMBER_OPTIONS,
  NUMBER_POSITIONS,
  PAGE_NUMBER_LIMITS,
  formatPageNumber,
  numberPages,
  parseHexColor,
  validatePageNumberOptions,
} from "./src/page-number-options";
export type {
  NumberPosition,
  NumberedPages,
  PageNumberOptions,
} from "./src/page-number-options";
export { pageNumberOrigin } from "./src/page-number-layout";
export { stampPageNumbers } from "./src/stamp-page-numbers";
export type { RasterizeText, RasterizedText } from "./src/stamp-page-numbers";
export {
  OVERLAY_MAX_SIDE,
  OVERLAY_PX_PER_PT,
  overlayPixelSize,
  toPdfWatermarkSettings,
  validateWatermark,
} from "./src/watermark-options";
export { stampWatermark } from "./src/stamp-watermark";
export type { RasterizeOverlay } from "./src/stamp-watermark";
export { stripPdfMetadata } from "./src/strip-metadata";
export type { StripPdfMetadataResult } from "./src/strip-metadata";
