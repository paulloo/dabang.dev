import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  extractAudioOptionsSchema,
  extractAudioWithFfmpeg,
  muxSubtitlesWithFfmpeg,
  summarizeTranscriptLocal,
  summarizeTranscriptOptionsSchema,
  transcribeWithWhisper,
  translateSubtitlesLocal,
  translateSubtitlesOptionsSchema,
  whisperTranscribeOptionsSchema,
  type FfmpegDeps,
  type LocalEngineConfig,
  type OllamaCompatDeps,
  type WhisperDeps,
} from "@repo/local-engines";
import { failure, type JobOutputRef } from "@repo/workflow-core";
import {
  buildHarnessCatalog,
  buildSingleCapabilityRecipe,
  runRecipeDagForItem,
  type HarnessDeps,
} from "../harness/registry";
import { TrustStore } from "../security/trust-store";
import { guessMime, type WorkspaceGuard } from "../security/workspace-guard";

export type NativeRunnerDeps = {
  ffmpeg?: FfmpegDeps;
  whisper?: WhisperDeps;
  ollama?: OllamaCompatDeps;
} & HarnessDeps;

export type RunNativeItemInput = {
  jobId: string;
  targetType: "template" | "capability";
  targetId: string;
  rootId: string;
  relPath: string;
  relPaths?: readonly string[];
  outputSubdir?: string;
  options?: Record<string, unknown>;
  signal: AbortSignal;
  onStep?: (stepIndex: number, stepCount: number, capabilityId: string) => void;
  onStepProgress?: (stepIndex: number, pct: number, detail?: string) => void;
  onLog?: (
    level: "info" | "warn" | "error",
    message: string,
    stepIndex?: number,
  ) => void;
};

export type RunNativeItemResult = {
  outputs: JobOutputRef[];
  summary: string;
};

function stemOf(filename: string): string {
  const base = path.basename(filename);
  const ext = path.extname(base);
  return ext ? base.slice(0, -ext.length) : base;
}

async function recordOutput(
  workspace: WorkspaceGuard,
  rootId: string,
  absPath: string,
  mime?: string,
): Promise<JobOutputRef> {
  const root = workspace.getRoot(rootId);
  const info = await stat(absPath);
  const relPath = path.relative(root.realPath, absPath).replaceAll("\\", "/");
  const name = path.basename(absPath);
  return {
    name,
    mime: mime ?? guessMime(name),
    relPath,
    size: info.size,
  };
}

/**
 * Compatibility adapter over the unified CapabilityRegistry / DAG execution engine.
 * Single-capability runs delegate directly to `runRecipeDagForItem` (eliminating duplicate
 * capability implementations); legacy 019 media templates preserve their exact step logs
 * and filenames.
 */
export async function runNativeItem(
  workspace: WorkspaceGuard,
  engineConfig: LocalEngineConfig,
  input: RunNativeItemInput,
  deps: NativeRunnerDeps = {},
): Promise<RunNativeItemResult> {
  if (input.signal.aborted) throw failure("cancelled");

  const opts = input.options ?? {};

  // Single capability execution: delegate cleanly to unified CapabilityRegistry + DAG runner.
  if (input.targetType === "capability") {
    const trustStore = new TrustStore(engineConfig.homeDir);
    const catalog = await buildHarnessCatalog(
      workspace,
      engineConfig,
      trustStore,
      deps,
    );
    const cap = catalog.capabilities.get(input.targetId);
    if (!cap) throw failure("unknown_capability");

    const parsedOpts = cap.optionsSchema
      ? (cap.optionsSchema.parse(opts) as Record<string, unknown>)
      : opts;
    const recipe = buildSingleCapabilityRecipe(cap, parsedOpts);
    const dagRes = await runRecipeDagForItem(
      {
        jobId: input.jobId,
        rootId: input.rootId,
        relPath: input.relPath,
        relPaths: input.relPaths,
        outputSubdir: input.outputSubdir,
        recipe,
        validation: {
          ok: true,
          recipe,
          resolvedParams: {},
          resolvedStepOptions: { run: parsedOpts },
          executionOrder: ["run"],
          requiredEngines: [...(cap.requiredEngines ?? [])],
          sensitiveActions: [],
          diagnostics: [],
        },
        catalog,
        workspace,
        engineConfig,
        signal: input.signal,
        onStep: input.onStep,
        onStepProgress: input.onStepProgress,
        onLog: input.onLog,
      },
      deps,
    );
    return {
      outputs: dagRes.outputs.map(({ name, mime, relPath, size }) => ({
        name,
        mime,
        relPath,
        size,
      })),
      summary: dagRes.summary,
    };
  }

  // Legacy 019 composite media templates.
  const resolvedIn = await workspace.resolveRead(input.relPath, input.rootId);
  const outDir = await workspace.ensureOutputDir(
    input.jobId,
    input.rootId,
    input.outputSubdir,
  );
  const stem = stemOf(resolvedIn.relPath);
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "dabang-job-"));

  try {
    if (input.targetId === "video-subtitles-local") {
      const audioOpts = extractAudioOptionsSchema.parse(opts);
      const whisperOpts = whisperTranscribeOptionsSchema.parse({
        ...opts,
        ...(typeof opts.whisperModel === "string"
          ? { model: opts.whisperModel }
          : {}),
      });
      const wavPath = path.join(tmpDir, `${stem}.wav`);

      input.onStep?.(0, 2, "ffmpeg.extract-audio");
      input.onLog?.(
        "info",
        `FFmpeg: extracting ${audioOpts.sampleRate} Hz mono WAV from ${path.basename(resolvedIn.relPath)}…`,
        0,
      );
      const s0 = Date.now();
      await extractAudioWithFfmpeg(
        engineConfig,
        {
          inputPath: resolvedIn.absPath,
          outputPath: wavPath,
          sampleRate: audioOpts.sampleRate,
          channels: audioOpts.channels,
          signal: input.signal,
          onProgress: (pct) => input.onStepProgress?.(0, pct),
        },
        deps.ffmpeg,
      );
      input.onStepProgress?.(0, 100);
      input.onLog?.(
        "info",
        `FFmpeg: audio extracted in ${((Date.now() - s0) / 1000).toFixed(1)}s`,
        0,
      );

      input.onStep?.(1, 2, "whisper.transcribe");
      input.onLog?.(
        "info",
        `whisper.cpp: transcribing with model ${whisperOpts.model} (language=${whisperOpts.language})…`,
        1,
      );
      const s1 = Date.now();
      const outPrefix = path.join(outDir.absPath, stem);
      const res = await transcribeWithWhisper(
        engineConfig,
        {
          audioPath: wavPath,
          outputPrefix: outPrefix,
          model: whisperOpts.model,
          language: whisperOpts.language,
          format: whisperOpts.format,
          signal: input.signal,
          onProgress: (pct) => input.onStepProgress?.(1, pct),
        },
        deps.whisper,
      );
      input.onStepProgress?.(1, 100);
      input.onLog?.(
        "info",
        `whisper.cpp: finished in ${((Date.now() - s1) / 1000).toFixed(1)}s → ${path.basename(res.outputPath)}`,
        1,
      );
      const outRef = await recordOutput(
        workspace,
        input.rootId,
        res.outputPath,
      );
      return {
        outputs: [outRef],
        summary: `Transcribed subtitles written to ${outRef.relPath}`,
      };
    }

    if (input.targetId === "video-subtitles-translate") {
      const audioOpts = extractAudioOptionsSchema.parse(opts);
      const whisperOpts = whisperTranscribeOptionsSchema.parse({
        ...opts,
        ...(typeof opts.whisperModel === "string"
          ? { model: opts.whisperModel }
          : {}),
      });
      const translateOpts = translateSubtitlesOptionsSchema.parse({
        ...opts,
        ...(typeof opts.llmModel === "string" ? { model: opts.llmModel } : {}),
      });
      const muxMode =
        opts.muxMode === "soft" || opts.muxMode === "burn"
          ? opts.muxMode
          : null;
      const stepCount = muxMode ? 4 : 3;
      const wavPath = path.join(tmpDir, `${stem}.wav`);

      input.onStep?.(0, stepCount, "ffmpeg.extract-audio");
      input.onLog?.(
        "info",
        `FFmpeg: extracting ${audioOpts.sampleRate} Hz mono WAV from ${path.basename(resolvedIn.relPath)}…`,
        0,
      );
      const s0 = Date.now();
      await extractAudioWithFfmpeg(
        engineConfig,
        {
          inputPath: resolvedIn.absPath,
          outputPath: wavPath,
          sampleRate: audioOpts.sampleRate,
          channels: audioOpts.channels,
          signal: input.signal,
          onProgress: (pct) => input.onStepProgress?.(0, pct),
        },
        deps.ffmpeg,
      );
      input.onStepProgress?.(0, 100);
      input.onLog?.(
        "info",
        `FFmpeg: audio extracted in ${((Date.now() - s0) / 1000).toFixed(1)}s`,
        0,
      );

      input.onStep?.(1, stepCount, "whisper.transcribe");
      input.onLog?.(
        "info",
        `whisper.cpp: transcribing with model ${whisperOpts.model} (language=${whisperOpts.language})…`,
        1,
      );
      const s1 = Date.now();
      const rawPrefix = path.join(outDir.absPath, `${stem}.orig`);
      const transcribed = await transcribeWithWhisper(
        engineConfig,
        {
          audioPath: wavPath,
          outputPrefix: rawPrefix,
          model: whisperOpts.model,
          language: whisperOpts.language,
          format: whisperOpts.format,
          signal: input.signal,
          onProgress: (pct) => input.onStepProgress?.(1, pct),
        },
        deps.whisper,
      );
      input.onStepProgress?.(1, 100);
      input.onLog?.(
        "info",
        `whisper.cpp: finished in ${((Date.now() - s1) / 1000).toFixed(1)}s → ${path.basename(transcribed.outputPath)}`,
        1,
      );
      const outputs: JobOutputRef[] = [
        await recordOutput(workspace, input.rootId, transcribed.outputPath),
      ];

      input.onStep?.(2, stepCount, "llm.translate-subtitles");
      const s2 = Date.now();
      const translated = await translateSubtitlesLocal(
        engineConfig,
        {
          subtitles: transcribed.content,
          format: whisperOpts.format,
          targetLanguage: translateOpts.targetLanguage,
          bilingual: translateOpts.bilingual,
          batchSize: translateOpts.batchSize,
          model: translateOpts.model,
          endpoint: translateOpts.endpoint,
          signal: input.signal,
          onProgress: (pct, detail) => input.onStepProgress?.(2, pct, detail),
          onLog: (msg, level) => input.onLog?.(level ?? "info", msg, 2),
        },
        deps.ollama,
      );
      const translatedPath = path.join(
        outDir.absPath,
        `${stem}.translated.${whisperOpts.format}`,
      );
      await writeFile(translatedPath, translated, "utf8");
      input.onStepProgress?.(2, 100);
      input.onLog?.(
        "info",
        `LLM: translation saved in ${((Date.now() - s2) / 1000).toFixed(1)}s → ${path.basename(translatedPath)}`,
        2,
      );
      outputs.push(await recordOutput(workspace, input.rootId, translatedPath));

      if (muxMode) {
        input.onStep?.(3, stepCount, "ffmpeg.mux-subtitles");
        input.onLog?.(
          "info",
          `FFmpeg: ${muxMode === "burn" ? "burning hardcoded subtitles" : "soft-muxing subtitle track"} into MP4…`,
          3,
        );
        const s3 = Date.now();
        const muxedPath = path.join(outDir.absPath, `${stem}.subtitled.mp4`);
        await muxSubtitlesWithFfmpeg(
          engineConfig,
          {
            videoPath: resolvedIn.absPath,
            subtitlesPath: translatedPath,
            outputPath: muxedPath,
            mode: muxMode,
            signal: input.signal,
            onProgress: (pct) => input.onStepProgress?.(3, pct),
          },
          deps.ffmpeg,
        );
        input.onStepProgress?.(3, 100);
        input.onLog?.(
          "info",
          `FFmpeg: mux completed in ${((Date.now() - s3) / 1000).toFixed(1)}s → ${path.basename(muxedPath)}`,
          3,
        );
        outputs.push(await recordOutput(workspace, input.rootId, muxedPath));
      }

      return {
        outputs,
        summary: `Generated ${outputs.length} subtitle/media output(s) in ${outDir.relPath}`,
      };
    }

    if (input.targetId === "audio-meeting-notes") {
      const audioOpts = extractAudioOptionsSchema.parse(opts);
      const whisperOpts = whisperTranscribeOptionsSchema.parse({
        ...opts,
        ...(typeof opts.whisperModel === "string"
          ? { model: opts.whisperModel }
          : {}),
      });
      const summaryOpts = summarizeTranscriptOptionsSchema.parse({
        ...opts,
        ...(typeof opts.llmModel === "string" ? { model: opts.llmModel } : {}),
      });
      const wavPath = path.join(tmpDir, `${stem}.wav`);

      input.onStep?.(0, 3, "ffmpeg.extract-audio");
      input.onLog?.(
        "info",
        `FFmpeg: extracting ${audioOpts.sampleRate} Hz mono WAV from ${path.basename(resolvedIn.relPath)}…`,
        0,
      );
      const s0 = Date.now();
      await extractAudioWithFfmpeg(
        engineConfig,
        {
          inputPath: resolvedIn.absPath,
          outputPath: wavPath,
          sampleRate: audioOpts.sampleRate,
          channels: audioOpts.channels,
          signal: input.signal,
          onProgress: (pct) => input.onStepProgress?.(0, pct),
        },
        deps.ffmpeg,
      );
      input.onStepProgress?.(0, 100);
      input.onLog?.(
        "info",
        `FFmpeg: audio extracted in ${((Date.now() - s0) / 1000).toFixed(1)}s`,
        0,
      );

      input.onStep?.(1, 3, "whisper.transcribe");
      input.onLog?.(
        "info",
        `whisper.cpp: transcribing with model ${whisperOpts.model}…`,
        1,
      );
      const s1 = Date.now();
      const rawPrefix = path.join(outDir.absPath, `${stem}.transcript`);
      const transcribed = await transcribeWithWhisper(
        engineConfig,
        {
          audioPath: wavPath,
          outputPrefix: rawPrefix,
          model: whisperOpts.model,
          language: whisperOpts.language,
          format: whisperOpts.format,
          signal: input.signal,
          onProgress: (pct) => input.onStepProgress?.(1, pct),
        },
        deps.whisper,
      );
      input.onStepProgress?.(1, 100);
      input.onLog?.(
        "info",
        `whisper.cpp: finished in ${((Date.now() - s1) / 1000).toFixed(1)}s`,
        1,
      );

      input.onStep?.(2, 3, "llm.summarize-transcript");
      const s2 = Date.now();
      const markdown = await summarizeTranscriptLocal(
        engineConfig,
        {
          subtitles: transcribed.content,
          language: summaryOpts.language,
          style: summaryOpts.style,
          model: summaryOpts.model,
          endpoint: summaryOpts.endpoint,
          signal: input.signal,
          onLog: (msg, level) => input.onLog?.(level ?? "info", msg, 2),
        },
        deps.ollama,
      );
      input.onStepProgress?.(2, 100);
      input.onLog?.(
        "info",
        `LLM: meeting notes generated in ${((Date.now() - s2) / 1000).toFixed(1)}s`,
        2,
      );
      const mdPath = path.join(outDir.absPath, `${stem}.notes.md`);
      await writeFile(mdPath, `${markdown}\n`, "utf8");
      const outputs = [
        await recordOutput(workspace, input.rootId, transcribed.outputPath),
        await recordOutput(workspace, input.rootId, mdPath, "text/markdown"),
      ];
      return {
        outputs,
        summary: `Meeting notes saved to ${outputs[1]!.relPath}`,
      };
    }

    throw failure("invalid_workflow");
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
