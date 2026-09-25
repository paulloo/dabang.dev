import type { ImageFormat } from "@repo/image-core/io";
import type { AdjustSettings, SettingsField } from "./lib/adjust-options";

/**
 * Decodes a file and caches a downscaled proxy inside the worker, so subsequent
 * slider moves never pay for decoding again.
 */
export type LoadPayload = {
  file: Blob;
  /** Longest side of the preview proxy. */
  maxSide: number;
};

export type LoadResult = {
  /** Untouched proxy pixels, RGBA. */
  bytes: Uint8Array;
  width: number;
  height: number;
  sourceWidth: number;
  sourceHeight: number;
  /** proxy / source, needed to scale radii so the preview matches the export. */
  ratio: number;
  /** The source exceeded the pixel budget and the export will be smaller. */
  clamped: boolean;
};

/** Runs the filter against the cached proxy. Requires a prior `load`. */
export type PreviewPayload = {
  settings: AdjustSettings;
};

export type PreviewResult = {
  bytes: Uint8Array;
  width: number;
  height: number;
};

/** Re-decodes at full resolution and encodes. Requires a prior `load`. */
export type ExportPayload = {
  settings: AdjustSettings;
  format: ImageFormat;
  quality: number;
};

export type ExportResult = {
  bytes: Uint8Array;
  width: number;
  height: number;
  clamped: boolean;
};

/**
 * Worker error messages are codes, not text: the worker can't see the locale,
 * so the main thread translates them (see lib/worker-errors.ts).
 */
export const WORKER_ERRORS = {
  failed: "error:failed",
  noImage: "error:no-image",
} as const;
export const SETTINGS_ERROR_PREFIX = "error:settings:";

export function settingsErrorCode(field: SettingsField): string {
  return `${SETTINGS_ERROR_PREFIX}${field}`;
}
