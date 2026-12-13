import type {
  ConvertSettings,
  ConvertSettingsIssue,
  TargetFormat,
} from "./lib/convert-formats";

export const WORKER_FAILED = "IMAGE_CONVERT_FAILED";

const SETTINGS_ERROR_PREFIX = "SETTINGS:";

export function settingsErrorCode(issue: ConvertSettingsIssue): string {
  return `${SETTINGS_ERROR_PREFIX}${issue}`;
}

export function parseSettingsErrorCode(
  message: string,
): ConvertSettingsIssue | null {
  if (!message.startsWith(SETTINGS_ERROR_PREFIX)) return null;
  const field = message.slice(SETTINGS_ERROR_PREFIX.length);
  if (
    field === "format" ||
    field === "quality" ||
    field === "background" ||
    field === "icoSize"
  ) {
    return field;
  }
  return null;
}

export type ConvertRequestPayload = {
  file: Blob;
  settings: ConvertSettings;
};

export type ConvertResult = {
  bytes: Uint8Array;
  width: number;
  height: number;
  format: TargetFormat;
  clamped: boolean;
};
