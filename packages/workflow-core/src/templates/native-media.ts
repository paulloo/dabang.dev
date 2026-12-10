import type { RecipeV2 } from "../recipe";
import type { WorkflowTemplate } from "./types";

const MEDIA_EXTENSIONS = [
  ".mp4",
  ".mov",
  ".mkv",
  ".webm",
  ".m4a",
  ".mp3",
  ".wav",
  ".flac",
] as const;

export const videoSubtitlesLocal: WorkflowTemplate = {
  id: "video-subtitles-local",
  slug: "video-subtitles-local",
  name: {
    en: "Video Subtitles (Local Whisper)",
    zh: "视频本地出字幕（Whisper）",
  },
  description: {
    en: "Extract 16 kHz audio via native FFmpeg and transcribe offline subtitles with whisper.cpp.",
    zh: "通过本机原生 FFmpeg 抽取 16kHz 音频，并用 whisper.cpp 离线生成 SRT/VTT 字幕。",
  },
  platformNote: {
    en: "Requires Dabang Local Runtime with FFmpeg and whisper.cpp. Zero cloud upload.",
    zh: "需要 Dabang Local Runtime 与本机 FFmpeg、whisper.cpp，全程零云端上传。",
  },
  sourceUrl: "https://github.com/ggml-org/whisper.cpp",
  supportsBackgroundRemoval: false,
  runtime: "native-only",
  requiredEngines: ["ffmpeg", "whisper-cpp"],
  acceptedExtensions: MEDIA_EXTENSIONS,
  summary: {
    aspect: "Audio/Video",
    size: "16kHz mono",
    format: "SRT / VTT",
  },
  workflow: {
    id: "video-subtitles-local",
    version: 1,
    name: "Video Subtitles (Local Whisper)",
    steps: [
      {
        capability: "ffmpeg.extract-audio",
        options: { sampleRate: 16000, channels: 1 },
      },
      {
        capability: "whisper.transcribe",
        options: { model: "ggml-small", language: "auto", format: "srt" },
      },
    ],
  },
};

export const videoSubtitlesTranslate: WorkflowTemplate = {
  id: "video-subtitles-translate",
  slug: "video-subtitles-translate",
  name: {
    en: "Video Subtitles + Local LLM Translation",
    zh: "视频字幕 + 本地大模型翻译",
  },
  description: {
    en: "Transcribe video offline with whisper.cpp, then translate subtitles via your local Ollama or LM Studio model.",
    zh: "先用 whisper.cpp 离线出字幕，再直连本机 Ollama / LM Studio 保留时间轴批量翻译。",
  },
  platformNote: {
    en: "Requires FFmpeg, whisper.cpp, and a running local Ollama or LM Studio endpoint.",
    zh: "需要本机 FFmpeg、whisper.cpp 及正在运行的 Ollama / LM Studio；无本地大模型时可改用纯字幕模板。",
  },
  sourceUrl: "https://ollama.com/",
  supportsBackgroundRemoval: false,
  runtime: "native-only",
  requiredEngines: ["ffmpeg", "whisper-cpp", "ollama-compat"],
  acceptedExtensions: MEDIA_EXTENSIONS,
  summary: {
    aspect: "Audio/Video",
    size: "Bilingual SRT",
    format: "SRT (+Mux)",
  },
  workflow: {
    id: "video-subtitles-translate",
    version: 1,
    name: "Video Subtitles + Local LLM Translation",
    steps: [
      {
        capability: "ffmpeg.extract-audio",
        options: { sampleRate: 16000, channels: 1 },
      },
      {
        capability: "whisper.transcribe",
        options: { model: "ggml-small", language: "auto", format: "srt" },
      },
      {
        capability: "llm.translate-subtitles",
        options: { targetLanguage: "English", bilingual: true, batchSize: 20 },
      },
    ],
  },
};

export const audioMeetingNotes: WorkflowTemplate = {
  id: "audio-meeting-notes",
  slug: "audio-meeting-notes",
  name: {
    en: "Private Meeting Notes (Offline)",
    zh: "隐私会议纪要（全本地）",
  },
  description: {
    en: "Turn meeting recordings into structured Markdown action items and summaries without leaving your machine.",
    zh: "将会议录音或录屏离线转写并经本机大模型整理为结构化 Markdown 纪要与待办。",
  },
  platformNote: {
    en: "Requires FFmpeg, whisper.cpp, and a local Ollama or LM Studio model.",
    zh: "需要本机 FFmpeg、whisper.cpp 及 Ollama / LM Studio 本地模型，敏感会议内容绝不外传。",
  },
  sourceUrl: "https://ollama.com/",
  supportsBackgroundRemoval: false,
  runtime: "native-only",
  requiredEngines: ["ffmpeg", "whisper-cpp", "ollama-compat"],
  acceptedExtensions: MEDIA_EXTENSIONS,
  summary: {
    aspect: "Audio/Video",
    size: "Transcript",
    format: "Markdown",
  },
  workflow: {
    id: "audio-meeting-notes",
    version: 1,
    name: "Private Meeting Notes (Offline)",
    steps: [
      {
        capability: "ffmpeg.extract-audio",
        options: { sampleRate: 16000, channels: 1 },
      },
      {
        capability: "whisper.transcribe",
        options: { model: "ggml-small", language: "auto", format: "srt" },
      },
      {
        capability: "llm.summarize-transcript",
        options: { language: "same", style: "meeting-notes" },
      },
    ],
  },
};

export const NATIVE_MEDIA_TEMPLATES: readonly WorkflowTemplate[] = [
  videoSubtitlesLocal,
  videoSubtitlesTranslate,
  audioMeetingNotes,
];

/** Canonical v2 DAG Recipe demonstrating multi-input muxing ($input.source + $steps.translate.output). */
export const videoSubtitlesTranslateBurnRecipe: RecipeV2 = {
  version: 2,
  id: "video-subtitles-translate-burn",
  name: "Video Subtitles + Local Translate + Mux",
  description:
    "Extract audio, transcribe offline with whisper.cpp, translate via local LLM, and optionally mux subtitles back into the source video.",
  inputs: {
    source: {
      kind: "file-ref",
      accept: [...MEDIA_EXTENSIONS],
      batch: "per-file",
    },
  },
  params: {
    whisperModel: { type: "string", default: "ggml-small" },
    targetLanguage: { type: "string", default: "English" },
    bilingual: { type: "boolean", default: true },
    muxSubtitles: { type: "boolean", default: true },
    muxMode: { type: "string", enum: ["soft", "burn"], default: "soft" },
  },
  steps: [
    {
      id: "extract",
      uses: "ffmpeg.extract-audio",
      in: "$input.source",
      with: { sampleRate: 16000, channels: 1 },
    },
    {
      id: "transcribe",
      uses: "whisper.transcribe",
      in: "$steps.extract.output",
      with: {
        model: "$params.whisperModel",
        language: "auto",
        format: "srt",
      },
    },
    {
      id: "translate",
      uses: "llm.translate-subtitles",
      in: "$steps.transcribe.output",
      with: {
        targetLanguage: "$params.targetLanguage",
        bilingual: "$params.bilingual",
      },
    },
    {
      id: "mux",
      uses: "ffmpeg.mux-subtitles",
      when: "$params.muxSubtitles",
      in: {
        video: "$input.source",
        subtitles: "$steps.translate.output",
      },
      with: {
        mode: "$params.muxMode",
      },
    },
  ],
  outputs: [
    {
      from: "$steps.translate.output",
      role: "review-primary",
      mode: "isolated-dir",
    },
    {
      from: "$steps.mux.output",
      role: "artifact",
      optional: true,
      mode: "isolated-dir",
    },
  ],
};
