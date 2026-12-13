import { getMessages } from "@repo/i18n";
import {
  IMAGE_FORMATS,
  MAX_IMAGE_BYTES,
  buildOutputName,
  buildSummary,
  createFileValidator,
  formatBytes,
  imageCoreMessages,
  type BatchSummary,
  type FileConstraints,
  type ImageDimensions,
  type ImageFormat,
  type QueueItem as BaseQueueItem,
  type QueueStatus,
} from "@repo/image-core";

export type { BatchSummary, ImageDimensions, QueueStatus };
export { buildSummary, formatBytes };

export const INPUT_ACCEPT =
  "image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif,.jpg,.jpeg,.png,.webp,.gif,.bmp,.avif";

const validationMessages = () => getMessages(imageCoreMessages).validation;

export const RESIZE_RASTER: FileConstraints = {
  mimeTypes: [
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
    "image/bmp",
    "image/avif",
  ],
  extensionPattern: /\.(jpe?g|png|webp|gif|bmp|avif)$/i,
  maxBytes: MAX_IMAGE_BYTES,
  typeError: () => validationMessages().wideType,
  sizeError: () => validationMessages().wideSize,
};

export const validateFile = createFileValidator(RESIZE_RASTER);

export type ResizedResult = {
  url: string;
  bytes: Uint8Array;
  size: number;
  filename: string;
  format: ImageFormat;
  dimensions: ImageDimensions;
  clamped: boolean;
  durationMs: number;
};

export type QueueItem = BaseQueueItem<ResizedResult> & {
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
    status: "pending",
    result: null,
    error: null,
  };
}

export function buildResizeOutputName(
  filename: string,
  width: number,
  height: number,
  format: ImageFormat,
): string {
  return buildOutputName(filename, {
    suffix: `-${width}x${height}`,
    extension: IMAGE_FORMATS[format].extension,
    sanitize: true,
  });
}
