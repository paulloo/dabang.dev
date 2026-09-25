/**
 * Stable error codes thrown as `Error.message`. The worker can't see the
 * locale and only the message string crosses `postMessage`, so user-facing
 * text is resolved on the main thread (see `describeError` in messages.ts).
 */
export const BG_ERRORS = {
  canvasUnsupported: "bg:canvas-unsupported",
  capabilityPending: "bg:capability-pending",
  notLoaded: "bg:not-loaded",
  maskFormat: "bg:mask-format",
  outOfMemory: "bg:out-of-memory",
  inferenceFailed: "bg:inference-failed",
  invalidPixels: "bg:invalid-pixels",
  invalidPreprocess: "bg:invalid-preprocess",
  invalidMask: "bg:invalid-mask",
  invalidColor: "bg:invalid-color",
  invalidComposite: "bg:invalid-composite",
  processingFailed: "bg:processing-failed",
} as const;

export type BgErrorKey = keyof typeof BG_ERRORS;

const KEY_BY_CODE: ReadonlyMap<string, BgErrorKey> = new Map(
  Object.entries(BG_ERRORS).map(([key, code]) => [code, key as BgErrorKey]),
);

export function bgErrorKeyOf(message: string): BgErrorKey | null {
  return KEY_BY_CODE.get(message) ?? null;
}
