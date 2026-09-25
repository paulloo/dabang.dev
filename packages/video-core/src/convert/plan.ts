import {
  QUALITY_HIGH,
  QUALITY_LOW,
  QUALITY_MEDIUM,
  canEncodeAudio,
  canEncodeVideo,
  type AudioCodec,
  type CropRectangle,
  type Quality,
  type VideoCodec,
} from "mediabunny";
import { getMessages } from "@repo/i18n";
import { videoCoreMessages, type PlanFallback } from "../messages";
import type { SourceInfo } from "../queue/types";
import type { Dimensions, FitMode } from "./geometry";

export type Container = "mp4" | "webm";
export type QualityLevel = "low" | "medium" | "high";

// What a plugin asks for. `container: "source"` means "keep whatever the input
// was"; the plugin does not need to know the extension→container mapping.
export type ConversionRequest = {
  container: Container | "source";
  quality: QualityLevel;
  target: (Dimensions & { fit: FitMode }) | null;
  /**
   * Optional rectangular region of the SOURCE to keep, in source display pixels.
   * mediabunny clamps it to the source's own dimensions, so it can never be used
   * to pad — only to crop. Applied before the resize to `target`.
   */
  crop?: CropRectangle;
};

// The settled decision. convertVideo() executes this without second-guessing it.
// `crop` lives inside `video` (not at the top level) because that's where
// mediabunny's `Conversion.init` expects it — `ConversionVideoOptions.crop`,
// not `ConversionOptions.crop`. Mirroring mediabunny's own shape here makes it
// impossible for convertVideo() to spread `crop` at the wrong nesting level.
export type ConversionPlan = {
  container: Container;
  video: {
    codec: VideoCodec;
    bitrate: Quality;
    width?: number;
    height?: number;
    fit?: FitMode;
    /**
     * Optional rectangular region of the SOURCE to keep, in source display
     * pixels. mediabunny clamps it to the source's own dimensions, so it can
     * never be used to pad — only to crop. Applied before the resize to the
     * width/height/fit above.
     */
    crop?: CropRectangle;
  };
  audio: {
    codec: AudioCodec;
    bitrate: Quality;
  };
};

export type PlanOutcome = {
  plan: ConversionPlan;
  // Locale-independent reason; render it with `describePlanFallback` (or the
  // catalog) so the notice follows the language toggle.
  fallback: PlanFallback | null;
  // The same notice resolved in the locale active when the plan was picked.
  // Kept for backward compatibility.
  fallbackNotice: string | null;
};

// Injected so the browser capability check is testable.
export type EncodeProbe = {
  video: (
    codec: VideoCodec,
    config: { width: number; height: number; bitrate: Quality },
  ) => Promise<boolean>;
  audio: (codec: AudioCodec, config: { bitrate: Quality }) => Promise<boolean>;
};

export const browserEncodeProbe: EncodeProbe = {
  video: (codec, config) => canEncodeVideo(codec, config),
  audio: (codec, config) => canEncodeAudio(codec, config),
};

export const H264_FALLBACK: PlanFallback = "h264-unavailable";

export function describePlanFallback(fallback: PlanFallback): string {
  return getMessages(videoCoreMessages).plan.fallback[fallback];
}

const QUALITY_BY_LEVEL: Record<QualityLevel, Quality> = {
  low: QUALITY_LOW,
  medium: QUALITY_MEDIUM,
  high: QUALITY_HIGH,
};

const CONTAINER_BY_EXTENSION: Record<string, Container> = {
  webm: "webm",
  ogv: "webm",
};

// Everything that is not a WebM-family file lands in MP4: it is the widest
// interchange container, and MOV/MKV/AVI users expect something playable.
export function sourceContainer(filename: string): Container {
  const extension = filename.split(".").pop()?.toLowerCase() ?? "";
  return CONTAINER_BY_EXTENSION[extension] ?? "mp4";
}

async function pickWebmCodec(
  probe: EncodeProbe,
  config: { width: number; height: number; bitrate: Quality },
): Promise<VideoCodec> {
  if (await probe.video("vp9", config)) return "vp9";
  if (await probe.video("vp8", config)) return "vp8";
  throw new Error(getMessages(videoCoreMessages).plan.noWebmEncoder);
}

async function buildWebmPlan(
  probe: EncodeProbe,
  config: { width: number; height: number; bitrate: Quality },
  bitrate: Quality,
  dimensions: Partial<{ width: number; height: number; fit: FitMode }>,
  cropOption: Partial<{ crop: CropRectangle }>,
): Promise<ConversionPlan> {
  return {
    container: "webm",
    video: {
      codec: await pickWebmCodec(probe, config),
      bitrate,
      ...dimensions,
      ...cropOption,
    },
    audio: { codec: "opus", bitrate },
  };
}

export async function pickOutputPlan(
  request: ConversionRequest,
  source: SourceInfo,
  filename: string,
  probe: EncodeProbe = browserEncodeProbe,
): Promise<PlanOutcome> {
  const bitrate = QUALITY_BY_LEVEL[request.quality];
  const width = request.target?.width ?? source.width;
  const height = request.target?.height ?? source.height;
  const config = { width, height, bitrate };

  const desired =
    request.container === "source"
      ? sourceContainer(filename)
      : request.container;

  const dimensions = request.target
    ? {
        width: request.target.width,
        height: request.target.height,
        fit: request.target.fit,
      }
    : {};

  const cropOption = request.crop ? { crop: request.crop } : {};

  if (desired === "mp4") {
    const canAvc = await probe.video("avc", config);
    const canAac = await probe.audio("aac", { bitrate });
    if (canAvc && canAac) {
      return {
        plan: {
          container: "mp4",
          video: { codec: "avc", bitrate, ...dimensions, ...cropOption },
          audio: { codec: "aac", bitrate },
        },
        fallback: null,
        fallbackNotice: null,
      };
    }
    return {
      plan: await buildWebmPlan(probe, config, bitrate, dimensions, cropOption),
      fallback: H264_FALLBACK,
      fallbackNotice: describePlanFallback(H264_FALLBACK),
    };
  }

  return {
    plan: await buildWebmPlan(probe, config, bitrate, dimensions, cropOption),
    fallback: null,
    fallbackNotice: null,
  };
}
