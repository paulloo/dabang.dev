export type {
  DownloadProgress,
  EngineAccelerator,
  EngineSource,
  EngineStatus,
  LocalEngineConfig,
  ManagedAssetSpec,
} from "./src/types";

export {
  DEFAULT_LLM_ENDPOINTS,
  defaultHomeDir,
  loadLocalEngineConfig,
  savePersistedConfig,
} from "./src/config";
export type { PersistedLocalConfig } from "./src/config";

export {
  findInPath,
  isExecutableFile,
  spawnSafe,
  terminateActiveChildren,
} from "./src/process";
export type { SpawnSafeOptions, SpawnSafeResult } from "./src/process";

export { downloadVerifiedAsset } from "./src/downloader";
export type { DownloadAssetOptions } from "./src/downloader";

export {
  WHISPER_MODEL_MANIFEST,
  findWhisperModelSpec,
  platformInstallHint,
} from "./src/manifest";

export {
  chunkCues,
  formatSubtitles,
  parseBatchTranslationJson,
  parseSubtitles,
  subtitlesToPlainText,
} from "./src/subtitles";
export type { SubtitleCue } from "./src/subtitles";

export {
  detectFfmpeg,
  escapeFfmpegSubtitlesFilterPath,
  extractAudioWithFfmpeg,
  muxSubtitlesWithFfmpeg,
  parseFfmpegTimeSeconds,
  parseFfmpegVersion,
  resolveFfmpegExecutable,
  transcodeWithFfmpeg,
} from "./src/adapters/ffmpeg";
export type {
  ExtractAudioOptions,
  FfmpegDeps,
  MuxSubtitlesOptions,
  TranscodeOptions,
} from "./src/adapters/ffmpeg";

export {
  detectAcceleratorFromOutput,
  detectWhisperCpp,
  installWhisperModel,
  listAvailableWhisperCatalog,
  listInstalledWhisperModels,
  parseWhisperProgress,
  resolveWhisperExecutable,
  transcribeWithWhisper,
  whisperModelsDir,
} from "./src/adapters/whisper-cpp";
export type {
  TranscribeOptions,
  WhisperDeps,
} from "./src/adapters/whisper-cpp";

export {
  chatCompletionLocal,
  detectOllamaCompat,
  isAllowlistedLlmEndpoint,
  summarizeTranscriptLocal,
  translateSubtitlesLocal,
} from "./src/adapters/ollama-compat";
export type {
  OllamaCompatDeps,
  TranslateSubtitlesOptions,
} from "./src/adapters/ollama-compat";

export {
  NATIVE_CAPABILITY_DESCRIPTORS,
  extractAudioOptionsSchema,
  muxSubtitlesOptionsSchema,
  optimizeImageWasmOptionsSchema,
  stripExifOptionsSchema,
  summarizeTranscriptOptionsSchema,
  transcodeVideoOptionsSchema,
  translateSubtitlesOptionsSchema,
  whisperTranscribeOptionsSchema,
} from "./src/capabilities/media";
export type { NativeCapabilityDescriptor } from "./src/capabilities/media";

export {
  optimizeImageToWebpNative,
  stripImageMetadataNative,
} from "./src/capabilities/portable-image";

import { detectFfmpeg, type FfmpegDeps } from "./src/adapters/ffmpeg";
import {
  detectOllamaCompat,
  type OllamaCompatDeps,
} from "./src/adapters/ollama-compat";
import { detectWhisperCpp, type WhisperDeps } from "./src/adapters/whisper-cpp";
import type { EngineStatus, LocalEngineConfig } from "./src/types";

export async function detectAllLocalEngines(
  config: LocalEngineConfig,
  deps?: {
    ffmpeg?: FfmpegDeps;
    whisper?: WhisperDeps;
    ollama?: OllamaCompatDeps;
  },
): Promise<EngineStatus[]> {
  return Promise.all([
    detectFfmpeg(config, deps?.ffmpeg),
    detectWhisperCpp(config, deps?.whisper),
    detectOllamaCompat(config, deps?.ollama),
  ]);
}
