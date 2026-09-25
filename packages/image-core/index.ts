export type {
  BatchSummary,
  ImageDimensions,
  QueueItem,
  QueueStatus,
  SizedResult,
} from "./src/queue/types";
export type { FileConstraints, FileMessage } from "./src/queue/validate";
export {
  MAX_IMAGE_BYTES,
  WEB_RASTER,
  WIDE_RASTER,
  createFileValidator,
} from "./src/queue/validate";
export type { OutputNameOptions } from "./src/queue/format";
export {
  buildOutputName,
  formatBytes,
  splitExtension,
  uniqueName,
} from "./src/queue/format";
export { buildSummary } from "./src/queue/summary";

export type { FittedSize, FormatSpec, ImageFormat } from "./src/io/formats";
export {
  DEFAULT_QUALITY,
  IMAGE_FORMATS,
  MAX_IMAGE_PIXELS,
  MAX_IMAGE_SIDE,
  clampToPixelBudget,
  resolveBackground,
  resolveQuality,
} from "./src/io/formats";
export type {
  DecodeOptions,
  DecodedImage,
  EncodeOptions,
} from "./src/io/canvas";
export {
  decodeToImageData,
  encodeImageData,
  encodeImageDataToBytes,
} from "./src/io/canvas";
export type { ZipEntry } from "./src/io/download";
export { buildZip, downloadBlob, downloadZip } from "./src/io/download";
export type { ObjectUrlRegistry } from "./src/ui/use-object-urls";
export { useObjectUrls } from "./src/ui/use-object-urls";

export {
  BoltIcon,
  ChevronIcon,
  CloseIcon,
  DownloadIcon,
  ImageIcon,
  LockIcon,
  RetryIcon,
  ShieldIcon,
  SparkIcon,
  SpinnerIcon,
  UploadIcon,
} from "./src/ui/icons";
export type { FileDrop, FileSink } from "./src/ui/use-file-drop";
export { useFileDrop } from "./src/ui/use-file-drop";
export type { ImageDropZoneProps } from "./src/ui/ImageDropZone";
export { ImageDropZone } from "./src/ui/ImageDropZone";
export type { BatchSummaryPanelProps } from "./src/ui/BatchSummaryPanel";
export { BatchSummaryPanel } from "./src/ui/BatchSummaryPanel";

export type { ImageCoreErrorCode } from "./src/io/errors";
export { IMAGE_CORE_ERRORS } from "./src/io/errors";
export type { BatchNoun } from "./src/messages";
export { imageCoreMessages, localizeImageCoreError } from "./src/messages";
