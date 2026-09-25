import type { SettingsIssue, WebpEncodeSettings } from "./lib/encode-settings";

export type ResizeRequestPayload = {
  fileBytes: ArrayBuffer;
  targetWidth: number;
  encode: WebpEncodeSettings;
};

export type ResizeResult = {
  bytes: Uint8Array;
  // Reported by the Wasm core, which already knows the post-orientation size.
  // Saves the UI a full decode of the result just to label it.
  width: number;
  height: number;
};

/**
 * Worker error messages are codes, not text: the worker can't see the locale,
 * so the main thread translates them (see lib/worker-errors.ts).
 */
export const WORKER_FAILED = "error:failed";
export const SETTINGS_ERROR_PREFIX = "error:settings:";

export function settingsErrorCode(issue: SettingsIssue): string {
  return `${SETTINGS_ERROR_PREFIX}${issue}`;
}

/** Errors the Rust core reports, keyed the same way as the message catalog. */
export type WasmErrorCode =
  | "empty"
  | "tooLarge"
  | "unsupported"
  | "invalidWidth"
  | "tooTall";
