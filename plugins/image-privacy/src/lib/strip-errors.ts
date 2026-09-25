import type { ImagePrivacyMessages, StripErrorKey } from "../messages";
import { STRIP_FAILED } from "../protocol";

// The exact messages lib/strip.ts throws inside the worker, which can't see the
// locale — the main thread maps them back to catalog keys.
function stripErrorKey(message: string): StripErrorKey | null {
  if (message === STRIP_FAILED) return "failed";
  if (message === "Not a JPEG") return "notJpeg";
  if (message === "Not a WebP") return "notWebp";
  if (message.startsWith("Unsupported format:")) return "unsupported";
  return null;
}

/** User-facing text for a strip failure reported by the worker. */
export function describeStripError(
  error: unknown,
  m: ImagePrivacyMessages,
): string {
  if (!(error instanceof Error)) return m.stripErrors.failed;
  const key = stripErrorKey(error.message);
  return key ? m.stripErrors[key] : error.message;
}
