import { getMessages } from "@repo/i18n";
import {
  fitWithin,
  type ConversionRequest,
  type QualityLevel,
  type SourceInfo,
} from "@repo/video-core";
import { compressMessages } from "../messages";

export type CompressSettings = {
  // Subjective target quality, mapped downstream to mediabunny's QUALITY_*.
  quality: QualityLevel;
  // Downscale so the LONGEST side is at most this many px. 0 = keep source size.
  maxWidth: number;
};

export function settingsError(settings: CompressSettings): string | null {
  if (!Number.isInteger(settings.maxWidth) || settings.maxWidth < 0) {
    return getMessages(compressMessages).invalidResolution;
  }
  return null;
}

// Compression always lands in WebM and never upscales — that is the whole point
// of this tool, so the container is not user-selectable here.
export function toConversionRequest(
  settings: CompressSettings,
  source: SourceInfo,
): ConversionRequest {
  const fitted = fitWithin(source.width, source.height, settings.maxWidth);
  return {
    container: "webm",
    quality: settings.quality,
    target: fitted ? { ...fitted, fit: "contain" } : null,
  };
}
