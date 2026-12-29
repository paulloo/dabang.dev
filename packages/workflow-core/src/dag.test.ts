import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  normalizeWorkflowToRecipe,
  runRecipeDag,
  validateRecipe,
  videoSubtitlesTranslateBurnRecipe,
  type AnyValue,
  type CapabilitySpec,
  type EngineAvailability,
  type RecipeV2,
} from "../index";
import { parseRecipeText, stringifyRecipeYaml } from "../recipe-yaml";

function makeMediaCapabilities(): Map<string, CapabilitySpec> {
  const map = new Map<string, CapabilitySpec>();
  map.set("ffmpeg.extract-audio", {
    id: "ffmpeg.extract-audio",
    requiredEngines: ["ffmpeg"],
    input: "file-ref",
    output: "file-ref",
    optionsSchema: z.object({
      sampleRate: z.number().int().default(16000),
      channels: z.number().int().default(1),
    }),
  });
  map.set("whisper.transcribe", {
    id: "whisper.transcribe",
    requiredEngines: ["whisper-cpp"],
    input: "file-ref",
    output: "subtitles",
    optionsSchema: z.object({
      model: z.string().default("ggml-small"),
      language: z.string().default("auto"),
      format: z.enum(["srt", "vtt"]).default("srt"),
    }),
  });
  map.set("llm.translate-subtitles", {
    id: "llm.translate-subtitles",
    requiredEngines: ["ollama-compat"],
    input: "subtitles",
    output: "subtitles",
    optionsSchema: z.object({
      targetLanguage: z.string().default("English"),
      bilingual: z.boolean().default(true),
    }),
  });
  map.set("ffmpeg.mux-subtitles", {
    id: "ffmpeg.mux-subtitles",
    requiredEngines: ["ffmpeg"],
    inputs: { video: "file-ref", subtitles: "subtitles" },
    output: "file-ref",
    optionsSchema: z.object({
      mode: z.enum(["soft", "burn"]).default("soft"),
    }),
  });
  return map;
}

describe("Recipe v2 DAG validator & runner", () => {
  it("lets text-consuming steps accept subtitles (audio-meeting-notes)", () => {
    const caps = makeMediaCapabilities();
    caps.set("llm.summarize-transcript", {
      id: "llm.summarize-transcript",
      requiredEngines: ["ollama-compat"],
      input: "text",
      output: "text",
      optionsSchema: z.object({ language: z.string().default("same") }),
    });
    const recipe: RecipeV2 = {
      version: 2,
      id: "meeting-notes",
      name: "Meeting notes",
      inputs: {
        media: { kind: "file-ref", accept: [".m4a"], batch: "per-file" },
      },
      params: {},
      steps: [
        {
          id: "transcribe",
          uses: "whisper.transcribe",
          in: "$input.media",
          with: {},
        },
        {
          id: "summary",
          uses: "llm.summarize-transcript",
          in: "$steps.transcribe.output",
          with: {},
        },
      ],
      outputs: [
        {
          from: "$steps.summary.output",
          role: "review-primary",
          mode: "isolated-dir",
        },
      ],
    };
    const result = validateRecipe(recipe, { capabilities: caps });
    expect(
      result.diagnostics.filter((d) => d.code === "kind_mismatch"),
    ).toEqual([]);
    expect(result.ok).toBe(true);

    // The reverse direction (text into a subtitles-only step) is still rejected.
    const reverse: RecipeV2 = {
      ...recipe,
      steps: [
        {
          id: "summary",
          uses: "llm.summarize-transcript",
          in: "$input.media",
          with: {},
        },
        {
          id: "translate",
          uses: "llm.translate-subtitles",
          in: "$steps.summary.output",
          with: {},
        },
      ],
      outputs: [
        {
          from: "$steps.translate.output",
          role: "review-primary",
          mode: "isolated-dir",
        },
      ],
    };
    expect(
      validateRecipe(reverse, { capabilities: caps }).diagnostics.some(
        (d) => d.code === "kind_mismatch",
      ),
    ).toBe(true);
  });
  it("validates multi-input video-subtitles-translate-burn DAG and round-trips YAML", () => {
    const yamlText = stringifyRecipeYaml(videoSubtitlesTranslateBurnRecipe);
    const parsed = parseRecipeText(yamlText, "yaml");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const result = validateRecipe(parsed.data, {
      capabilities: makeMediaCapabilities(),
    });
    expect(result.ok).toBe(true);
    expect(result.executionOrder).toEqual([
      "extract",
      "transcribe",
      "translate",
      "mux",
    ]);
    expect(result.requiredEngines).toEqual([
      "ffmpeg",
      "whisper-cpp",
      "ollama-compat",
    ]);
  });

  it("detects circular dependencies (dag_cycle)", () => {
    const caps = new Map<string, CapabilitySpec>([
      [
        "text.transform",
        {
          id: "text.transform",
          input: "text",
          output: "text",
          optionsSchema: z.object({}),
        },
      ],
    ]);
    const cyclic: RecipeV2 = {
      version: 2,
      id: "cyclic",
      name: "Cyclic",
      inputs: { doc: { kind: "text", batch: "per-file" } },
      steps: [
        { id: "a", uses: "text.transform", in: "$steps.b.output" },
        { id: "b", uses: "text.transform", in: "$steps.a.output" },
      ],
      outputs: [{ from: "$steps.b.output", mode: "isolated-dir" }],
    };

    const res = validateRecipe(cyclic, { capabilities: caps });
    expect(res.ok).toBe(false);
    expect(res.diagnostics.some((d) => d.code === "dag_cycle")).toBe(true);
  });

  it("reports machine-readable diagnostics for kind_mismatch, invalid_options, unknown_step_ref, untrusted & destructive gates", () => {
    const caps = makeMediaCapabilities();
    const engines = new Map<string, EngineAvailability>([
      ["ffmpeg", { available: true, trust: "builtin" }],
      [
        "whisper-cpp",
        {
          available: false,
          trust: "builtin",
          installHint: "brew install whisper-cpp",
        },
      ],
      ["ollama-compat", { available: true, trust: "untrusted" }],
    ]);

    const broken = {
      version: 2,
      id: "broken",
      name: "Broken Recipe",
      inputs: { src: { kind: "file-ref", batch: "per-file" } },
      steps: [
        {
          id: "s1",
          uses: "whisper.transcribe",
          in: "$input.src",
          with: { format: "docx" },
        },
        {
          id: "s2",
          uses: "ffmpeg.extract-audio",
          in: "$steps.s1.output", // subtitles -> expects file-ref (kind_mismatch!)
        },
        {
          id: "s3",
          uses: "llm.translate-subtitles",
          in: "$steps.ghost.output", // unknown_step_ref
        },
      ],
      outputs: [{ from: "$steps.s1.output", mode: "in-place" }],
    };

    const res = validateRecipe(broken, {
      capabilities: caps,
      engines,
      approveDestructive: false,
    });
    expect(res.ok).toBe(false);
    const codes = new Set(res.diagnostics.map((d) => d.code));
    expect(codes.has("invalid_options")).toBe(true);
    expect(codes.has("kind_mismatch")).toBe(true);
    expect(codes.has("unknown_step_ref")).toBe(true);
    expect(codes.has("engine_missing")).toBe(true);
    expect(codes.has("adapter_untrusted")).toBe(true);
    expect(codes.has("approval_required")).toBe(true);
  });

  it("auto-normalizes v1 linear workflows cleanly", () => {
    const v1 = {
      id: "legacy-linear",
      version: 1 as const,
      name: "Legacy",
      steps: [
        {
          capability: "ffmpeg.extract-audio",
          options: { sampleRate: 16000, channels: 1 },
        },
        {
          capability: "whisper.transcribe",
          options: { model: "ggml-tiny", language: "auto", format: "srt" },
        },
      ],
    };

    const normalized = normalizeWorkflowToRecipe(v1, { inputKind: "file-ref" });
    expect(normalized.version).toBe(2);
    expect(normalized.steps.map((s) => s.id)).toEqual(["step_1", "step_2"]);

    const validated = validateRecipe(v1, {
      capabilities: makeMediaCapabilities(),
      v1InputKind: "file-ref",
    });
    expect(validated.ok).toBe(true);
    expect(validated.executionOrder).toEqual(["step_1", "step_2"]);
  });

  it("executes multi-input DAG and supports partial rerun from `mux` using seeded subtitle output", async () => {
    const caps = makeMediaCapabilities();
    const validated = validateRecipe(videoSubtitlesTranslateBurnRecipe, {
      capabilities: caps,
    });
    expect(validated.ok).toBe(true);
    if (!validated.recipe) return;

    const executed: string[] = [];
    const sourceVideo: AnyValue = {
      kind: "file-ref",
      rootId: "default",
      relPath: "clip.mp4",
      name: "clip.mp4",
      mime: "video/mp4",
      size: 1024,
    };

    const firstRun = await runRecipeDag({
      recipe: validated.recipe,
      executionOrder: validated.executionOrder,
      resolvedParams: validated.resolvedParams,
      resolvedStepOptions: validated.resolvedStepOptions,
      inputs: { source: sourceVideo },
      signal: new AbortController().signal,
      executeStep: async ({ step, input }) => {
        executed.push(step.id);
        if (step.id === "extract") {
          return {
            kind: "file-ref",
            rootId: "default",
            relPath: "tmp/clip.wav",
            name: "clip.wav",
            mime: "audio/wav",
            size: 512,
          };
        }
        if (step.id === "transcribe") {
          return {
            kind: "subtitles",
            name: "clip.srt",
            format: "srt",
            content: "1\n00:00:00,000 --> 00:00:01,000\n你好\n",
          };
        }
        if (step.id === "translate") {
          return {
            kind: "subtitles",
            name: "clip.en.srt",
            format: "srt",
            content: "1\n00:00:00,000 --> 00:00:01,000\nHello\n",
          };
        }
        // mux receives named map { video, subtitles }
        expect("video" in input && "subtitles" in input).toBe(true);
        return {
          kind: "file-ref",
          rootId: "default",
          relPath: "dabang-output/clip.muxed.mp4",
          name: "clip.muxed.mp4",
          mime: "video/mp4",
          size: 1200,
        };
      },
    });

    expect(executed).toEqual(["extract", "transcribe", "translate", "mux"]);
    expect(firstRun.outputs).toHaveLength(2);

    // Now rerun ONLY `mux` after user edits the translated subtitles in /review/<jobId>.
    const rerunExecuted: string[] = [];
    const editedSubtitles: AnyValue = {
      kind: "subtitles",
      name: "clip.en.srt",
      format: "srt",
      content: "1\n00:00:00,000 --> 00:00:01,000\nHello Edited\n",
    };

    const rerun = await runRecipeDag({
      recipe: validated.recipe,
      executionOrder: validated.executionOrder,
      resolvedParams: validated.resolvedParams,
      resolvedStepOptions: validated.resolvedStepOptions,
      inputs: { source: sourceVideo },
      seedStepOutputs: {
        ...firstRun.stepOutputs,
        translate: editedSubtitles,
      },
      fromStepId: "mux",
      signal: new AbortController().signal,
      executeStep: async ({ step, input }) => {
        rerunExecuted.push(step.id);
        const map = input as Record<string, AnyValue>;
        expect(map.subtitles?.kind).toBe("subtitles");
        if (map.subtitles?.kind === "subtitles") {
          expect(map.subtitles.content).toContain("Hello Edited");
        }
        return {
          kind: "file-ref",
          rootId: "default",
          relPath: "dabang-output/clip.muxed.v2.mp4",
          name: "clip.muxed.v2.mp4",
          mime: "video/mp4",
          size: 1250,
        };
      },
    });

    expect(rerunExecuted).toEqual(["mux"]);
    expect(rerun.steps.map((s) => `${s.stepId}:${s.status}`)).toEqual([
      "extract:reused",
      "transcribe:reused",
      "translate:reused",
      "mux:done",
    ]);
  });

  it("validates a 100-node DAG in under 50ms (NFR-004)", () => {
    const caps = new Map<string, CapabilitySpec>([
      [
        "noop.text",
        {
          id: "noop.text",
          input: "text",
          output: "text",
          optionsSchema: z.object({ tag: z.string().optional() }),
        },
      ],
    ]);
    const steps = Array.from({ length: 100 }, (_, i) => ({
      id: `s_${i + 1}`,
      uses: "noop.text",
      in: i === 0 ? "$input.doc" : `$steps.s_${i}.output`,
      with: { tag: `step-${i + 1}` },
    }));
    const bigRecipe: RecipeV2 = {
      version: 2,
      id: "perf-100",
      name: "Perf 100",
      inputs: { doc: { kind: "text", batch: "per-file" } },
      steps,
      outputs: [{ from: "$steps.s_100.output", mode: "isolated-dir" }],
    };

    const start = performance.now();
    const res = validateRecipe(bigRecipe, { capabilities: caps });
    const elapsed = performance.now() - start;
    expect(res.ok).toBe(true);
    expect(res.executionOrder).toHaveLength(100);
    expect(elapsed).toBeLessThan(50);
  });
});
