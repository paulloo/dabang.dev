import { localizeImageCoreError } from "@repo/image-core";
import type { ImageConvertMessages } from "../messages";
import { WORKER_FAILED, parseSettingsErrorCode } from "../protocol";
import { QUALITY_RANGE, type ConvertSettingsIssue } from "./convert-formats";

export function describeSettingsIssue(
  issue: ConvertSettingsIssue,
  m: ImageConvertMessages,
): string {
  if (issue === "quality") {
    return m.issues.quality(QUALITY_RANGE.min, QUALITY_RANGE.max);
  }
  return m.issues[issue];
}

export function describeWorkerError(
  raw: string,
  m: ImageConvertMessages,
): string {
  if (!raw || raw === WORKER_FAILED) return m.errors.failed;

  const settingsIssue = parseSettingsErrorCode(raw);
  if (settingsIssue) return describeSettingsIssue(settingsIssue, m);

  const localized = localizeImageCoreError(raw);
  if (localized !== raw) return localized;

  if (/decode|imagebitmap|corrupt|invalid image/i.test(raw)) {
    return m.errors.decode;
  }

  return m.errors.failed;
}
