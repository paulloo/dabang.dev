/**
 * Every image plugin validates dropped files the same way — MIME allowlist OR
 * extension fallback, then a byte cap — but each accepts a different format set
 * and phrases its rejection differently. So the shape is shared and the policy
 * is data.
 */
export type FileConstraints = {
  mimeTypes: readonly string[];
  /** Fallback for files the OS handed us with an empty or wrong `type`. */
  extensionPattern: RegExp;
  maxBytes: number;
  typeError: string;
  sizeError: string;
};

export const MAX_IMAGE_BYTES = 100 * 1024 * 1024;

/**
 * What every browser can decode via `createImageBitmap` and re-encode via
 * `canvas.convertToBlob`. Plugins that round-trip pixels must stay here.
 */
export const WEB_RASTER: FileConstraints = {
  mimeTypes: ["image/jpeg", "image/png", "image/webp"],
  extensionPattern: /\.(jpe?g|png|webp)$/i,
  maxBytes: MAX_IMAGE_BYTES,
  typeError: "仅支持 JPEG、PNG、WebP",
  sizeError: "文件超过 100MB 上限",
};

/**
 * The wider set image-optimize accepts, because its Rust decoder handles more
 * input formats than it emits.
 */
export const WIDE_RASTER: FileConstraints = {
  mimeTypes: [
    "image/jpeg",
    "image/png",
    "image/bmp",
    "image/webp",
    "image/gif",
    "image/tiff",
    "image/x-icon",
    "image/vnd.microsoft.icon",
  ],
  extensionPattern: /\.(jpe?g|png|bmp|webp|gif|tiff?|ico)$/i,
  maxBytes: MAX_IMAGE_BYTES,
  typeError: "格式不支持",
  sizeError: "超过 100 MB",
};

/**
 * Builds a validator returning null when the file is acceptable, or the
 * user-facing reason it is not.
 */
export function createFileValidator(
  constraints: FileConstraints,
): (file: File) => string | null {
  const { mimeTypes, extensionPattern, maxBytes, typeError, sizeError } =
    constraints;

  return (file: File): string | null => {
    const hasSupportedType = mimeTypes.includes(file.type);
    const hasSupportedExtension = extensionPattern.test(file.name);
    if (!hasSupportedType && !hasSupportedExtension) return typeError;
    if (file.size > maxBytes) return sizeError;
    return null;
  };
}
