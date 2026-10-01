// JSON-only, described option schema: used for presets now and as the
// agent/MCP tool input schema later (docs/roadmap/agent-access.md).
import { z } from "zod";

export const VIDEO_COMPRESS_PRESET_NAMESPACE = "dev.dabang.video.compress";
export const OPTIONS_VERSION = 1;
export const MAX_WIDTH_VALUES = [0, 1920, 1280, 854, 640] as const;

export const optionsSchema = z
  .object({
    quality: z.enum(["low", "medium", "high"]).describe("Subjective output quality; lower means smaller files."),
    maxWidth: z
      .literal(MAX_WIDTH_VALUES)
      .describe("Cap for the longest side in pixels; 0 keeps the source size. Never upscales."),
  })
  .describe("Compress a video to WebM locally.");

export type VideoCompressOptions = z.infer<typeof optionsSchema>;

export const DEFAULT_OPTIONS: VideoCompressOptions = { quality: "medium", maxWidth: 1280 };
