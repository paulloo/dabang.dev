import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  ALL_WORKFLOW_TEMPLATES,
  NATIVE_MEDIA_TEMPLATES,
  WORKFLOW_ERROR_CODES,
  WORKFLOW_TEMPLATES,
  defineCapability,
  findAnyTemplate,
  findTemplate,
  validateWorkflow,
  type AnyCapability,
} from "../../index";

describe("native media templates & workflow-core 019 contracts", () => {
  it("preserves the 5 browser WORKFLOW_TEMPLATES and adds 3 native-only media templates", () => {
    expect(WORKFLOW_TEMPLATES).toHaveLength(5);
    expect(NATIVE_MEDIA_TEMPLATES).toHaveLength(3);
    expect(ALL_WORKFLOW_TEMPLATES).toHaveLength(8);

    for (const template of NATIVE_MEDIA_TEMPLATES) {
      expect(template.runtime).toBe("native-only");
      expect(template.requiredEngines?.length).toBeGreaterThanOrEqual(2);
      expect(findTemplate(template.id)).toBeNull();
      expect(findAnyTemplate(template.id)).toEqual(template);
    }
  });

  it("separates pure local subtitles from LLM-translated subtitles per OQ-001", () => {
    const pure = findAnyTemplate("video-subtitles-local");
    const translated = findAnyTemplate("video-subtitles-translate");
    expect(pure?.requiredEngines).toEqual(["ffmpeg", "whisper-cpp"]);
    expect(translated?.requiredEngines).toEqual([
      "ffmpeg",
      "whisper-cpp",
      "ollama-compat",
    ]);
  });

  it("validates native file-ref -> subtitles -> text pipelines", () => {
    const extract = defineCapability({
      id: "ffmpeg.extract-audio",
      runtime: "native-only",
      requiredEngines: ["ffmpeg"],
      input: "file-ref",
      output: "file-ref",
      optionsSchema: z.object({ sampleRate: z.number(), channels: z.number() }),
      async run(v) {
        return v;
      },
    });
    const transcribe = defineCapability({
      id: "whisper.transcribe",
      runtime: "native-only",
      requiredEngines: ["whisper-cpp"],
      input: "file-ref",
      output: "subtitles",
      optionsSchema: z.object({
        model: z.string(),
        language: z.string(),
        format: z.enum(["srt", "vtt"]),
      }),
      async run(v) {
        return {
          kind: "subtitles",
          name: `${v.name}.srt`,
          format: "srt",
          content: "",
        };
      },
    });
    const summarize = defineCapability({
      id: "llm.summarize-transcript",
      runtime: "native-only",
      requiredEngines: ["ollama-compat"],
      input: "subtitles",
      output: "text",
      optionsSchema: z.object({ language: z.string(), style: z.string() }),
      async run(v) {
        return {
          kind: "text",
          name: `${v.name}.md`,
          mime: "text/markdown",
          content: "",
        };
      },
    });

    const registry = new Map<string, AnyCapability>([
      [extract.id, extract],
      [transcribe.id, transcribe],
      [summarize.id, summarize],
    ]);

    const meeting = findAnyTemplate("audio-meeting-notes")!;
    const result = validateWorkflow(meeting.workflow, registry, {
      inputKind: "file-ref",
      outputKinds: ["subtitles", "text", "file-ref"],
    });
    expect(result.ok).toBe(true);
  });

  it("includes all 019 native error codes", () => {
    for (const code of [
      "engine_missing",
      "ollama_unreachable",
      "path_outside_workspace",
      "process_failed",
      "checksum_mismatch",
      "unsupported_runtime",
    ] as const) {
      expect(WORKFLOW_ERROR_CODES).toContain(code);
    }
  });
});
