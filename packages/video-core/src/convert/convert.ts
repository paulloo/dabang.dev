import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
  type OutputFormat,
} from "mediabunny";
import { formatList, getMessages } from "@repo/i18n";
import { videoCoreMessages } from "../messages";
import { buildOutputName } from "../queue/format";
import type { ConversionOutput, ConvertCallbacks } from "../queue/types";
import type { Container, ConversionPlan } from "./plan";

// Encoding runs on the browser's native WebCodecs pipeline (hardware-accelerated
// where available). Frames stream through the encoder instead of being buffered
// in a fixed wasm heap, which is why this replaced the ffmpeg.wasm path.

export const MIME_BY_CONTAINER: Record<Container, string> = {
  mp4: "video/mp4",
  webm: "video/webm",
};

export const EXTENSION_BY_CONTAINER: Record<Container, string> = {
  mp4: "mp4",
  webm: "webm",
};

function outputFormatFor(container: Container): OutputFormat {
  return container === "mp4" ? new Mp4OutputFormat() : new WebMOutputFormat();
}

function describeDiscarded(conversion: Conversion): string {
  const m = getMessages(videoCoreMessages).convert;
  return formatList(
    conversion.discardedTracks.map((entry) =>
      m.discardedTrack(entry.track.type, entry.reason),
    ),
  );
}

function buildOutputLog(plan: ConversionPlan): string {
  const m = getMessages(videoCoreMessages).convert;
  const size =
    plan.video.width && plan.video.height
      ? m.outputSize(
          plan.video.width,
          plan.video.height,
          plan.video.fit ?? "fill",
        )
      : m.keepSourceSize;
  return m.outputLog(
    plan.container.toUpperCase(),
    plan.video.codec,
    plan.audio.codec,
    size,
  );
}

function validateConversion(
  conversion: Conversion,
  discardedTracksDesc: string,
  onLog?: (line: string) => void,
): void {
  const m = getMessages(videoCoreMessages).convert;
  if (conversion.discardedTracks.length > 0) {
    onLog?.(m.discardedTracks(discardedTracksDesc));
  }
  if (!conversion.isValid) {
    throw new Error(m.invalid(discardedTracksDesc || m.noUsableTracks));
  }
}

export async function convertVideo(
  file: File,
  plan: ConversionPlan,
  callbacks: ConvertCallbacks = {},
): Promise<ConversionOutput> {
  const { onProgress, onLog } = callbacks;

  const input = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(file),
  });

  const output = new Output({
    format: outputFormatFor(plan.container),
    target: new BufferTarget(),
  });

  const conversion = await Conversion.init({
    input,
    output,
    video: plan.video,
    audio: plan.audio,
  });

  onLog?.(buildOutputLog(plan));

  const discardedTracksDesc = describeDiscarded(conversion);
  validateConversion(conversion, discardedTracksDesc, onLog);

  if (onProgress) {
    conversion.onProgress = (progress) => {
      onProgress(Math.min(1, Math.max(0, progress)));
    };
  }

  await conversion.execute();

  const buffer = output.target.buffer;
  if (!buffer) {
    throw new Error(getMessages(videoCoreMessages).convert.emptyOutput);
  }

  return {
    bytes: new Uint8Array(buffer),
    filename: buildOutputName(
      file.name,
      EXTENSION_BY_CONTAINER[plan.container],
    ),
    mimeType: MIME_BY_CONTAINER[plan.container],
  };
}
