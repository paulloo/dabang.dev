import type { ImageFormat } from "@repo/image-core/io";
import type { ResizeSettings, ResizeSettingsIssue } from "./lib/resize-plan";

export const WORKER_FAILED = "IMAGE_RESIZE_FAILED";

const SETTINGS_ERROR_PREFIX = "SETTINGS:";

export function settingsErrorCode(issue: ResizeSettingsIssue): string {
  return `${SETTINGS_ERROR_PREFIX}${issue}`;
}

export function parseSettingsErrorCode(
  message: string,
): ResizeSettingsIssue | null {
  if (!message.startsWith(SETTINGS_ERROR_PREFIX)) return null;
  const field = message.slice(SETTINGS_ERROR_PREFIX.length);
  if (
    field === "mode" ||
    field === "width" ||
    field === "height" ||
    field === "fit" ||
    field === "sideAxis" ||
    field === "sideLength" ||
    field === "percent" ||
    field === "format" ||
    field === "quality" ||
    field === "background"
  ) {
    return field;
  }
  return null;
}

export type ResizeRequestPayload = {
  file: Blob;
  filename: string;
  mime: string;
  settings: ResizeSettings;
};

export type ResizeResult = {
  bytes: Uint8Array;
  width: number;
  height: number;
  format: ImageFormat;
  clamped: boolean;
};
