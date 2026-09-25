import { localizeImageCoreError } from "@repo/image-core";
import type { ImageAdjustMessages } from "../messages";
import { SETTINGS_ERROR_PREFIX, WORKER_ERRORS } from "../protocol";
import { FIELD_RANGES, type SettingsField } from "./adjust-options";

function isSettingsField(value: string): value is SettingsField {
  return value in FIELD_RANGES;
}

/** Translates an out-of-range field into the catalog's copy. */
export function describeFieldError(
  field: SettingsField,
  m: ImageAdjustMessages,
): string {
  const { min, max } = FIELD_RANGES[field];
  return m.fieldErrors[field](min, max);
}

/**
 * Turns what the worker reported — a protocol code, an image-core error or
 * anything else — into user-facing text in the catalog's locale.
 */
export function describeWorkerError(
  message: string,
  m: ImageAdjustMessages,
): string {
  if (message === WORKER_ERRORS.failed) return m.errors.failed;
  if (message === WORKER_ERRORS.noImage) return m.errors.noImage;
  if (message.startsWith(SETTINGS_ERROR_PREFIX)) {
    const field = message.slice(SETTINGS_ERROR_PREFIX.length);
    if (isSettingsField(field)) return describeFieldError(field, m);
  }
  return localizeImageCoreError(message);
}
