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
  return conversion.discardedTracks
    .map((entry) => `${entry.track.type}（${entry.reason}）`)
    .join("、");
}

function buildOutputLog(plan: ConversionPlan): string {
  return (
    `输出：${plan.container.toUpperCase()}（${plan.video.codec} + ${plan.audio.codec}）` +
    (plan.video.width && plan.video.height
      ? ` · ${plan.video.width}×${plan.video.height}（${plan.video.fit}）`
      : " · 保持源尺寸")
  );
}

function validateConversion(
  conversion: Conversion,
  discardedTracksDesc: string,
  onLog?: (line: string) => void,
): void {
  if (conversion.discardedTracks.length > 0) {
    onLog?.(`已丢弃轨道：${discardedTracksDesc}`);
  }
  if (!conversion.isValid) {
    throw new Error(
      `无法转换这个文件。原因：${discardedTracksDesc || "输出不包含任何可用轨道"}。`,
    );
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
    ...(plan.crop ? { crop: plan.crop } : {}),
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
    throw new Error("转换完成但没有产出数据，请重试。");
  }

  return {
    bytes: new Uint8Array(buffer),
    filename: buildOutputName(file.name, EXTENSION_BY_CONTAINER[plan.container]),
    mimeType: MIME_BY_CONTAINER[plan.container],
  };
}
