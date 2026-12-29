import path from "node:path";
import { failure } from "@repo/workflow-core";
import { platformInstallHint } from "../manifest";
import {
  findInPath,
  isExecutableFile,
  spawnSafe,
  type SpawnSafeOptions,
  type SpawnSafeResult,
} from "../process";
import type { EngineStatus, LocalEngineConfig } from "../types";

const LOCAL_INPUT_FLAGS = ["-nostdin", "-protocol_whitelist", "file,pipe,data"];

export type FfmpegDeps = {
  spawn?: (
    executable: string,
    argv: readonly string[],
    options?: SpawnSafeOptions,
  ) => Promise<SpawnSafeResult>;
  findInPath?: typeof findInPath;
  isExecutable?: typeof isExecutableFile;
};

export function parseFfmpegVersion(output: string): string | undefined {
  const match = /ffmpeg version\s+([^\s]+)/i.exec(output);
  return match?.[1];
}

export function parseFfmpegTimeSeconds(line: string): number | null {
  const match = /time=(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(line);
  if (!match) return null;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

export async function resolveFfmpegExecutable(
  config: LocalEngineConfig,
  deps: FfmpegDeps = {},
): Promise<{ path: string; source: EngineStatus["source"] } | null> {
  const checkExec = deps.isExecutable ?? isExecutableFile;
  const searchPath = deps.findInPath ?? findInPath;

  const override = config.binaryOverrides?.ffmpeg;
  if (override && (await checkExec(override))) {
    return { path: override, source: "env-override" };
  }

  const fromPath = await searchPath(["ffmpeg"]);
  if (fromPath) {
    return { path: fromPath, source: "system-path" };
  }

  const exeName = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
  const managed = path.join(config.enginesDir, "ffmpeg", exeName);
  if (await checkExec(managed)) {
    return { path: managed, source: "managed-cache" };
  }

  return null;
}

export async function detectFfmpeg(
  config: LocalEngineConfig,
  deps: FfmpegDeps = {},
): Promise<EngineStatus> {
  const run = deps.spawn ?? spawnSafe;
  const resolved = await resolveFfmpegExecutable(config, deps);
  if (!resolved) {
    return {
      id: "ffmpeg",
      kind: "binary",
      available: false,
      source: "missing",
      installable: false,
      installHint: platformInstallHint("ffmpeg"),
      license: "LGPL-2.1+",
      errorCode: "engine_missing",
    };
  }

  try {
    const res = await run(resolved.path, ["-version"]);
    const version = parseFfmpegVersion(res.stdout || res.stderr);
    return {
      id: "ffmpeg",
      kind: "binary",
      available: res.exitCode === 0,
      source: resolved.source,
      executablePath: resolved.path,
      version,
      accelerator: "cpu",
      installable: false,
      license: "LGPL-2.1+",
      ...(res.exitCode === 0 ? {} : { errorCode: "process_failed" }),
    };
  } catch {
    return {
      id: "ffmpeg",
      kind: "binary",
      available: false,
      source: resolved.source,
      executablePath: resolved.path,
      installable: false,
      installHint: platformInstallHint("ffmpeg"),
      license: "LGPL-2.1+",
      errorCode: "process_failed",
    };
  }
}

export type ExtractAudioOptions = {
  inputPath: string;
  outputPath: string;
  sampleRate?: number;
  channels?: number;
  signal?: AbortSignal;
  onProgress?: (pct: number) => void;
};

export async function extractAudioWithFfmpeg(
  config: LocalEngineConfig,
  options: ExtractAudioOptions,
  deps: FfmpegDeps = {},
): Promise<string> {
  const resolved = await resolveFfmpegExecutable(config, deps);
  if (!resolved) throw failure("engine_missing");

  const run = deps.spawn ?? spawnSafe;
  const sampleRate = String(options.sampleRate ?? 16000);
  const channels = String(options.channels ?? 1);

  const argv = [
    "-y",
    "-hide_banner",
    "-loglevel",
    "info",
    ...LOCAL_INPUT_FLAGS,
    "-i",
    options.inputPath,
    "-vn",
    "-acodec",
    "pcm_s16le",
    "-ar",
    sampleRate,
    "-ac",
    channels,
    options.outputPath,
  ];

  let durationSeconds = 0;
  const res = await run(resolved.path, argv, {
    signal: options.signal,
    onStderrLine: (line) => {
      const durMatch = /Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(
        line,
      );
      if (durMatch) {
        durationSeconds =
          Number(durMatch[1]) * 3600 +
          Number(durMatch[2]) * 60 +
          Number(durMatch[3]);
      }
      if (durationSeconds > 0 && options.onProgress) {
        const current = parseFfmpegTimeSeconds(line);
        if (current !== null) {
          options.onProgress(
            Math.min(99, Math.round((current / durationSeconds) * 100)),
          );
        }
      }
    },
  });

  if (res.exitCode !== 0) {
    throw failure("process_failed");
  }
  options.onProgress?.(100);
  return options.outputPath;
}

export type MuxSubtitlesOptions = {
  videoPath: string;
  subtitlesPath: string;
  outputPath: string;
  mode: "soft" | "burn";
  signal?: AbortSignal;
  onProgress?: (pct: number) => void;
};

/**
 * Escapes a local file path for the *filter option* level of FFmpeg's
 * `subtitles=` syntax (drive-letter colons and quotes). Wrap the result with
 * {@link quoteFfmpegFilterGraphValue} before embedding it in `-vf`.
 */
export function escapeFfmpegSubtitlesFilterPath(filePath: string): string {
  return filePath
    .replaceAll("\\", "/")
    .replaceAll(":", "\\:")
    .replaceAll("'", "\\'");
}

/**
 * Quotes a value for the *filtergraph* level. Inside single quotes `,;[]` are
 * literal; a literal quote is emitted as `'\''` (close, escaped quote, reopen).
 */
export function quoteFfmpegFilterGraphValue(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export async function muxSubtitlesWithFfmpeg(
  config: LocalEngineConfig,
  options: MuxSubtitlesOptions,
  deps: FfmpegDeps = {},
): Promise<string> {
  const resolved = await resolveFfmpegExecutable(config, deps);
  if (!resolved) throw failure("engine_missing");

  const run = deps.spawn ?? spawnSafe;
  const argv =
    options.mode === "soft"
      ? [
          "-y",
          "-hide_banner",
          ...LOCAL_INPUT_FLAGS,
          "-i",
          options.videoPath,
          ...LOCAL_INPUT_FLAGS,
          "-i",
          options.subtitlesPath,
          "-c",
          "copy",
          "-c:s",
          "mov_text",
          "-disposition:s:0",
          "default",
          "-movflags",
          "+faststart",
          options.outputPath,
        ]
      : [
          "-y",
          "-hide_banner",
          ...LOCAL_INPUT_FLAGS,
          "-i",
          options.videoPath,
          "-vf",
          `subtitles=${quoteFfmpegFilterGraphValue(escapeFfmpegSubtitlesFilterPath(options.subtitlesPath))}`,
          "-c:v",
          "libx264",
          "-crf",
          "20",
          "-preset",
          "veryfast",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "copy",
          "-movflags",
          "+faststart",
          options.outputPath,
        ];

  let durationSeconds = 0;
  const res = await run(resolved.path, argv, {
    signal: options.signal,
    onStderrLine: (line) => {
      const durMatch = /Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(
        line,
      );
      if (durMatch) {
        durationSeconds =
          Number(durMatch[1]) * 3600 +
          Number(durMatch[2]) * 60 +
          Number(durMatch[3]);
      }
      if (durationSeconds > 0 && options.onProgress) {
        const current = parseFfmpegTimeSeconds(line);
        if (current !== null) {
          options.onProgress(
            Math.min(99, Math.round((current / durationSeconds) * 100)),
          );
        }
      }
    },
  });
  if (res.exitCode !== 0) throw failure("process_failed");
  options.onProgress?.(100);
  return options.outputPath;
}

export type TranscodeOptions = {
  inputPath: string;
  outputPath: string;
  maxWidth?: number;
  crf?: number;
  signal?: AbortSignal;
};

export async function transcodeWithFfmpeg(
  config: LocalEngineConfig,
  options: TranscodeOptions,
  deps: FfmpegDeps = {},
): Promise<string> {
  const resolved = await resolveFfmpegExecutable(config, deps);
  if (!resolved) throw failure("engine_missing");

  const run = deps.spawn ?? spawnSafe;
  const argv = [
    "-y",
    "-hide_banner",
    ...LOCAL_INPUT_FLAGS,
    "-i",
    options.inputPath,
  ];
  if (options.maxWidth) {
    argv.push("-vf", `scale='min(${options.maxWidth},iw)':-2`);
  }
  argv.push(
    "-c:v",
    "libx264",
    "-crf",
    String(options.crf ?? 23),
    "-preset",
    "medium",
    "-c:a",
    "aac",
    "-movflags",
    "+faststart",
    options.outputPath,
  );
  const res = await run(resolved.path, argv, { signal: options.signal });
  if (res.exitCode !== 0) throw failure("process_failed");
  return options.outputPath;
}
