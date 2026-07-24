import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  Output,
  QUALITY_HIGH,
  QUALITY_LOW,
  QUALITY_MEDIUM,
  WebMOutputFormat,
  canEncodeVideo,
  type Quality,
  type VideoCodec,
} from "mediabunny";
import {
  buildOutputName,
  fitWithin,
  type CompressSettings,
  type QualityLevel,
} from "./video-batch";

// Encoding runs on the browser's native WebCodecs pipeline (hardware-accelerated
// where available). Frames stream through the encoder instead of being buffered
// in a fixed wasm heap, which is why this replaced the ffmpeg.wasm path: no
// 32 MB core download, no "memory access out of bounds" on large/long videos.

const QUALITY_BY_LEVEL: Record<QualityLevel, Quality> = {
  low: QUALITY_LOW,
  medium: QUALITY_MEDIUM,
  high: QUALITY_HIGH,
};

export type CompressOutput = {
  bytes: Uint8Array;
  filename: string;
};

export type CompressCallbacks = {
  onProgress?: (ratio: number) => void;
  onLog?: (line: string) => void;
};

// WebM carries VP9 (better compression) or VP8 (more universally encodable).
// Prefer VP9 and fall back only if this browser can't encode it at that size.
async function pickVideoCodec(
  width: number,
  height: number,
  bitrate: Quality,
): Promise<VideoCodec> {
  const canVp9 = await canEncodeVideo("vp9", { width, height, bitrate });
  return canVp9 ? "vp9" : "vp8";
}

function describeDiscarded(conversion: Conversion): string {
  return conversion.discardedTracks
    .map((entry) => `${entry.track.type}（${entry.reason}）`)
    .join("、");
}

export async function compressFile(
  file: File,
  settings: CompressSettings,
  callbacks: CompressCallbacks = {},
): Promise<CompressOutput> {
  const { onProgress, onLog } = callbacks;

  const input = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(file),
  });
  const videoTrack = await input.getPrimaryVideoTrack();
  if (!videoTrack) {
    throw new Error("这个文件里没有找到视频轨道。");
  }

  // Ask the browser directly whether it can decode this track. This is an exact
  // runtime check — far better than guessing from the container — and it is what
  // lets HEVC work on machines whose OS/browser supports it.
  if (!(await videoTrack.canDecode())) {
    const codec = (await videoTrack.getCodec()) ?? "未知";
    throw new Error(
      `当前浏览器无法解码该视频的编码格式（${codec}）。如果是 HEVC/H.265，请换用支持它的浏览器/系统，或先转成 H.264。`,
    );
  }

  const sourceWidth = await videoTrack.getDisplayWidth();
  const sourceHeight = await videoTrack.getDisplayHeight();
  const target = fitWithin(sourceWidth, sourceHeight, settings.maxWidth);
  const width = target?.width ?? sourceWidth;
  const height = target?.height ?? sourceHeight;

  const quality = QUALITY_BY_LEVEL[settings.quality];
  const codec = await pickVideoCodec(width, height, quality);

  onLog?.(
    `源：${sourceWidth}×${sourceHeight}（${(await videoTrack.getCodec()) ?? "未知"}）` +
      ` → 输出：${width}×${height}（${codec} + opus，画质 ${settings.quality}）`,
  );

  const output = new Output({
    format: new WebMOutputFormat(),
    target: new BufferTarget(),
  });

  const conversion = await Conversion.init({
    input,
    output,
    video: {
      codec,
      bitrate: quality,
      // Only pass dimensions when an actual downscale is needed, so smaller
      // sources are never upscaled.
      ...(target ? { width, height, fit: "contain" as const } : {}),
    },
    audio: { codec: "opus", bitrate: quality },
  });

  if (conversion.discardedTracks.length > 0) {
    onLog?.(`已丢弃轨道：${describeDiscarded(conversion)}`);
  }
  if (!conversion.isValid) {
    throw new Error(
      `无法转换这个文件。原因：${describeDiscarded(conversion) || "输出不包含任何可用轨道"}。`,
    );
  }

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
    filename: buildOutputName(file.name),
  };
}
