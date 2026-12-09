import { z } from "zod";
import type { EngineId } from "@repo/workflow-core";

export const extractAudioOptionsSchema = z.object({
  sampleRate: z
    .number()
    .int()
    .min(8000)
    .max(48000)
    .default(16000)
    .describe(
      "Target audio sample rate in Hz (16000 recommended for Whisper).",
    ),
  channels: z
    .number()
    .int()
    .min(1)
    .max(2)
    .default(1)
    .describe("Audio channel count (1 = mono, 2 = stereo)."),
});

export const whisperTranscribeOptionsSchema = z.object({
  model: z
    .string()
    .min(1)
    .default("ggml-small")
    .describe(
      "Installed whisper.cpp GGML model name (e.g. ggml-tiny, ggml-base, ggml-small).",
    ),
  language: z
    .string()
    .min(1)
    .default("auto")
    .describe(
      "ISO language code (e.g. en, zh, ja) or 'auto' for auto-detection.",
    ),
  format: z
    .enum(["srt", "vtt"])
    .default("srt")
    .describe("Subtitle output format."),
});

export const translateSubtitlesOptionsSchema = z.object({
  targetLanguage: z
    .string()
    .min(1)
    .default("English")
    .describe(
      "Target translation language name (e.g. English, Simplified Chinese, Japanese).",
    ),
  bilingual: z
    .boolean()
    .default(true)
    .describe(
      "Keep original text above the translated text in each subtitle cue.",
    ),
  batchSize: z
    .number()
    .int()
    .min(1)
    .max(50)
    .default(20)
    .describe("Number of subtitle cues translated per local LLM request."),
  model: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Optional local LLM model name (defaults to the first available Ollama/LM Studio model).",
    ),
  endpoint: z
    .string()
    .url()
    .optional()
    .describe("Optional allowlisted local LLM endpoint URL."),
});

export const summarizeTranscriptOptionsSchema = z.object({
  language: z
    .string()
    .min(1)
    .default("same")
    .describe("Summary language ('same' keeps the transcript language)."),
  style: z
    .enum(["meeting-notes", "bullet-summary"])
    .default("meeting-notes")
    .describe("Markdown summary layout style."),
  model: z
    .string()
    .min(1)
    .optional()
    .describe("Optional local LLM model name."),
  endpoint: z
    .string()
    .url()
    .optional()
    .describe("Optional allowlisted local LLM endpoint URL."),
});

export const muxSubtitlesOptionsSchema = z.object({
  mode: z
    .enum(["soft", "burn"])
    .default("soft")
    .describe(
      "Soft-mux subtitle track ('soft') or burn subtitles into video frames ('burn').",
    ),
});

export const transcodeVideoOptionsSchema = z.object({
  maxWidth: z
    .number()
    .int()
    .min(320)
    .max(3840)
    .optional()
    .describe(
      "Optional maximum output width in pixels (preserves aspect ratio).",
    ),
  crf: z
    .number()
    .int()
    .min(14)
    .max(40)
    .default(23)
    .describe(
      "Constant Rate Factor quality (lower = higher quality, 23 is balanced).",
    ),
});

export const stripExifOptionsSchema = z.object({
  keepOrientation: z
    .boolean()
    .default(false)
    .describe(
      "Reserved flag; lossless metadata stripping removes EXIF/XMP/GPS segments.",
    ),
});

export const optimizeImageWasmOptionsSchema = z.object({
  targetWidth: z
    .number()
    .int()
    .min(64)
    .max(8192)
    .default(1200)
    .describe("Target output width in pixels (aspect ratio preserved)."),
  quality: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(82)
    .describe("WebP compression quality (1-100)."),
});

export type NativeCapabilityDescriptor = {
  id: string;
  title: string;
  description: string;
  runtime: "native-only" | "any";
  requiredEngines: readonly EngineId[];
  optionsSchema: z.ZodType;
};

export const NATIVE_CAPABILITY_DESCRIPTORS: readonly NativeCapabilityDescriptor[] =
  [
    {
      id: "ffmpeg.extract-audio",
      title: "Extract Audio (FFmpeg)",
      description:
        "Extract uncompressed mono PCM WAV audio from a local video or audio file using native FFmpeg.",
      runtime: "native-only",
      requiredEngines: ["ffmpeg"],
      optionsSchema: extractAudioOptionsSchema,
    },
    {
      id: "ffmpeg.transcode",
      title: "Transcode / Compress Video (FFmpeg)",
      description:
        "Resize and compress a local video file with native FFmpeg (H.264 + AAC) without browser memory limits.",
      runtime: "native-only",
      requiredEngines: ["ffmpeg"],
      optionsSchema: transcodeVideoOptionsSchema,
    },
    {
      id: "whisper.transcribe",
      title: "Transcribe Subtitles (whisper.cpp)",
      description:
        "Transcribe a local audio or video file into timestamped SRT/VTT subtitles offline using whisper.cpp.",
      runtime: "native-only",
      requiredEngines: ["whisper-cpp"],
      optionsSchema: whisperTranscribeOptionsSchema,
    },
    {
      id: "llm.translate-subtitles",
      title: "Translate Subtitles (Local LLM)",
      description:
        "Translate an SRT/VTT subtitle file locally via Ollama or LM Studio while preserving timestamps.",
      runtime: "native-only",
      requiredEngines: ["ollama-compat"],
      optionsSchema: translateSubtitlesOptionsSchema,
    },
    {
      id: "llm.summarize-transcript",
      title: "Summarize Transcript (Local LLM)",
      description:
        "Summarize a transcript or subtitle file into structured Markdown notes via local Ollama or LM Studio.",
      runtime: "native-only",
      requiredEngines: ["ollama-compat"],
      optionsSchema: summarizeTranscriptOptionsSchema,
    },
    {
      id: "image.strip-exif",
      title: "Strip Image Metadata / EXIF",
      description:
        "Losslessly strip EXIF, GPS, XMP, and comment metadata from a local JPEG, PNG, or WebP image.",
      runtime: "any",
      requiredEngines: [],
      optionsSchema: stripExifOptionsSchema,
    },
    {
      id: "image.optimize-wasm",
      title: "Resize & Optimize Image to WebP",
      description:
        "Resize a local JPEG/PNG image and encode it to WebP locally using Rust/Wasm (no browser required).",
      runtime: "any",
      requiredEngines: [],
      optionsSchema: optimizeImageWasmOptionsSchema,
    },
  ];
