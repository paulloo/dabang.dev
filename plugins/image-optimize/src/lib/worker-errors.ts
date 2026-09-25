import { imageOptimizeMessages, type ImageOptimizeMessages } from "../messages";
import {
  SETTINGS_ERROR_PREFIX,
  WORKER_FAILED,
  type WasmErrorCode,
} from "../protocol";
import { SETTINGS_RANGES, type SettingsIssue } from "./encode-settings";

const WASM_CODES: readonly WasmErrorCode[] = [
  "empty",
  "tooLarge",
  "unsupported",
  "invalidWidth",
  "tooTall",
];

// The prebuilt Rust core reports errors in Chinese; its exact strings are the
// zh catalog entries, so matching against them avoids duplicating the text.
const wasmText = imageOptimizeMessages.zh.errors;
const DECODE_PREFIX = wasmText.decode("");

function isSettingsIssue(value: string): value is SettingsIssue {
  return value in SETTINGS_RANGES;
}

/** Translates a settings issue code into the given catalog's copy. */
export function describeSettingsIssue(
  issue: SettingsIssue,
  m: ImageOptimizeMessages,
): string {
  const { min, max } = SETTINGS_RANGES[issue];
  return m.issues[issue](min, max);
}

/**
 * Turns whatever the worker reported — a protocol code, a Rust core message or
 * an arbitrary error — into user-facing text in the catalog's locale.
 */
export function describeWorkerError(
  message: string,
  m: ImageOptimizeMessages,
): string {
  if (message === WORKER_FAILED) return m.errors.failed;
  if (message.startsWith(SETTINGS_ERROR_PREFIX)) {
    const issue = message.slice(SETTINGS_ERROR_PREFIX.length);
    if (isSettingsIssue(issue)) return describeSettingsIssue(issue, m);
  }
  const code = WASM_CODES.find((key) => wasmText[key] === message);
  if (code) return m.errors[code];
  if (message.startsWith(DECODE_PREFIX)) {
    return m.errors.decode(message.slice(DECODE_PREFIX.length));
  }
  return message;
}
