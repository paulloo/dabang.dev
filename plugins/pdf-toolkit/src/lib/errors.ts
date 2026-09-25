/**
 * @file Language-neutral error codes. Workers cannot see the UI locale, so every
 * user-facing failure travels as a code (plus parameters) and is translated on
 * the main thread by `error-messages.ts`.
 */

type Range = { min: number; max: number };

export type PdfError =
  | { code: "failed" }
  | { code: "renderFailed" }
  | { code: "encrypted" }
  | { code: "invalid" }
  | { code: "empty" }
  | { code: "pageOutOfRange"; page: number; pageCount: number }
  | { code: "keepOnePage" }
  | { code: "reorderKeepOnePage" }
  | { code: "selectOnePage" }
  | { code: "noCanvas" }
  | { code: "logoUnreadable" }
  | { code: "mergeNeedsTwo" }
  | { code: "noActivePdf" }
  | { code: "rangeRequired" }
  | { code: "rangeUnrecognized"; raw: string }
  | { code: "rangeStartsAtOne" }
  | { code: "rangeReversed"; start: number; end: number }
  | { code: "rangeDuplicate"; page: number }
  | { code: "dpiRequired" }
  | { code: "dpiInteger" }
  | ({ code: "dpiRange" } & Range)
  | { code: "pageSizeUnreadable" }
  | { code: "thumbnailEncode" }
  | { code: "imageEncodeFailed" }
  | { code: "imageFormatUnsupported" }
  | { code: "templateMissingN" }
  | { code: "templateTooLong"; max: number }
  | ({ code: "startAtRange" } & Range)
  | ({ code: "fontSizeRange" } & Range)
  | ({ code: "marginRange" } & Range)
  | { code: "colorFormat" }
  | { code: "watermarkTextRequired" }
  | { code: "watermarkLogoRequired" }
  | { code: "notPdf" }
  | { code: "fileTooLarge"; maxMb: number };

export type PdfErrorCode = PdfError["code"];

// Prefix keeps coded messages distinguishable from third-party error text after
// the worker boundary flattens everything to `message: string`.
const PREFIX = "pdf-toolkit-error:";

export class PdfToolkitError extends Error {
  readonly detail: PdfError;

  constructor(detail: PdfError, options?: ErrorOptions) {
    super(`${PREFIX}${JSON.stringify(detail)}`, options);
    this.name = "PdfToolkitError";
    this.detail = detail;
  }
}

export function pdfError(detail: PdfError, cause?: unknown): PdfToolkitError {
  return new PdfToolkitError(
    detail,
    cause === undefined ? undefined : { cause },
  );
}

function isErrorShape(value: unknown): value is { code: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { code?: unknown }).code === "string"
  );
}

/**
 * Recovers the coded detail from a thrown value, including errors re-created
 * from a worker message. Returns null for anything not produced by this plugin.
 * The caller still validates `code` against its catalog.
 */
export function decodePdfError(error: unknown): { code: string } | null {
  if (error instanceof PdfToolkitError) return error.detail;
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : null;
  if (!message?.startsWith(PREFIX)) return null;
  try {
    const parsed: unknown = JSON.parse(message.slice(PREFIX.length));
    return isErrorShape(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
