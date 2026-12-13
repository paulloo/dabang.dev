import { localizeImageCoreError } from "@repo/image-core";
import type { ImageResizeMessages } from "../messages";
import { WORKER_FAILED, parseSettingsErrorCode } from "../protocol";
import {
  DIMENSION_RANGE,
  PERCENT_RANGE,
  QUALITY_RANGE,
  type ResizeSettingsIssue,
} from "./resize-plan";

export function describeSettingsIssue(
  issue: ResizeSettingsIssue,
  m: ImageResizeMessages,
): string {
  if (issue === "width" || issue === "height" || issue === "sideLength") {
    return m.issues[issue](DIMENSION_RANGE.min, DIMENSION_RANGE.max);
  }
  if (issue === "percent") {
    return m.issues.percent(PERCENT_RANGE.min, PERCENT_RANGE.max);
  }
  if (issue === "quality") {
    return m.issues.quality(QUALITY_RANGE.min, QUALITY_RANGE.max);
  }
  return m.issues[issue];
}

export function describeWorkerError(
  raw: string,
  m: ImageResizeMessages,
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
