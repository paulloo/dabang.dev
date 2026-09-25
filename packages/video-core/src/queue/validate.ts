import { getMessages } from "@repo/i18n";
import { videoCoreMessages } from "../messages";

// Mediabunny reads the input lazily from the Blob and streams frames through the
// hardware codecs, so we are not bound by a wasm heap. This cap is a sanity guard.
const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;

const SUPPORTED_MIME_TYPES = [
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-msvideo",
  "video/x-matroska",
  "video/mpeg",
  "video/ogg",
  "video/3gpp",
  "video/x-flv",
];

const SUPPORTED_EXTENSION_PATTERN =
  /\.(mp4|m4v|mov|webm|avi|mkv|mpe?g|ogv|3gp|flv|wmv)$/i;

export function validateFile(file: File): string | null {
  const hasSupportedType = SUPPORTED_MIME_TYPES.includes(file.type);
  const hasSupportedExtension = SUPPORTED_EXTENSION_PATTERN.test(file.name);
  if (!hasSupportedType && !hasSupportedExtension) {
    return getMessages(videoCoreMessages).validate.unsupported;
  }
  if (file.size > MAX_FILE_BYTES) {
    return getMessages(videoCoreMessages).validate.tooLarge;
  }
  return null;
}
