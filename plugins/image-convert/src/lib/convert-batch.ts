import { getMessages } from "@repo/i18n";
import {
  MAX_IMAGE_BYTES,
  buildOutputName,
  buildSummary,
  createFileValidator,
  formatBytes,
  imageCoreMessages,
  type BatchSummary,
  type FileConstraints,
  type ImageDimensions,
  type QueueItem as BaseQueueItem,
  type QueueStatus,
} from "@repo/image-core";
import {
  TARGET_FORMAT_SPECS,
  detectSourceFormatLabel,
  type TargetFormat,
} from "./convert-formats";

export type { BatchSummary, ImageDimensions, QueueStatus };
export { buildSummary, formatBytes };

export const INPUT_ACCEPT =
  "image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif,image/x-icon,image/vnd.microsoft.icon,.jpg,.jpeg,.png,.webp,.gif,.bmp,.avif,.ico";

const validationMessages = () => getMessages(imageCoreMessages).validation;

export const CONVERT_RASTER: FileConstraints = {
  mimeTypes: [
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
    "image/bmp",
    "image/avif",
    "image/x-icon",
    "image/vnd.microsoft.icon",
  ],
  extensionPattern: /\.(jpe?g|png|webp|gif|bmp|avif|ico)$/i,
  maxBytes: MAX_IMAGE_BYTES,
  typeError: () => validationMessages().wideType,
  sizeError: () => validationMessages().wideSize,
};

export const validateFile = createFileValidator(CONVERT_RASTER);

export type ConvertedResult = {
  url: string;
  bytes: Uint8Array;
  size: number;
  filename: string;
  format: TargetFormat;
  dimensions: ImageDimensions;
  clamped: boolean;
  durationMs: number;
};

export type QueueItem = BaseQueueItem<ConvertedResult> & {
  sourceFormat: string;
  sourceDimensions: ImageDimensions | null;
};

export function createQueueItem(
  file: File,
  sourceUrl: string,
  sourceDimensions: ImageDimensions | null,
): QueueItem {
  return {
    id: crypto.randomUUID(),
    file,
    sourceUrl,
    sourceDimensions,
    sourceFormat: detectSourceFormatLabel(file),
    status: "pending",
    result: null,
    error: null,
  };
}

export function buildConvertOutputName(
  filename: string,
  format: TargetFormat,
): string {
  return buildOutputName(filename, {
    extension: TARGET_FORMAT_SPECS[format].extension,
    sanitize: true,
  });
}
