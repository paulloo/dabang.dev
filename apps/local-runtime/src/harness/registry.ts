import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import {
  NATIVE_CAPABILITY_DESCRIPTORS,
  compileDeclarativeOptionsSchema,
  detectAllLocalEngines,
  detectCliAdapter,
  detectExternalMcpAdapter,
  extractAudioOptionsSchema,
  extractAudioWithFfmpeg,
  loadDeclarativeAdapters,
  muxSubtitlesOptionsSchema,
  muxSubtitlesWithFfmpeg,
  optimizeImageToWebpNative,
  optimizeImageWasmOptionsSchema,
  runCliAdapterCapability,
  runExternalMcpCapability,
  stripExifOptionsSchema,
  stripImageMetadataNative,
  summarizeTranscriptLocal,
  summarizeTranscriptOptionsSchema,
  transcodeVideoOptionsSchema,
  transcodeWithFfmpeg,
  transcribeWithWhisper,
  translateSubtitlesLocal,
  translateSubtitlesOptionsSchema,
  whisperTranscribeOptionsSchema,
  type CliRuntimeDeps,
  type EngineStatus,
  type ExternalMcpDeps,
  type FfmpegDeps,
  type LoadedAdapter,
  type LocalEngineConfig,
  type OllamaCompatDeps,
  type WhisperDeps,
} from "@repo/local-engines";
import {
  failure,
  runRecipeDag,
  validateRecipe,
  type AnyValue,
  type CapabilitySpec,
  type EngineAvailability,
  type NamedInputMap,
  type RecipeV2,
  type RecipeValidationResult,
} from "@repo/workflow-core";
import { TrustStore, type AdapterTrustDecision } from "../security/trust-store";
import { guessMime, type WorkspaceGuard } from "../security/workspace-guard";

export type HarnessDeps = {
  ffmpeg?: FfmpegDeps;
  whisper?: WhisperDeps;
  ollama?: OllamaCompatDeps;
  cli?: CliRuntimeDeps;
  externalMcp?: ExternalMcpDeps;
  builtinAdaptersDir?: string;
};

export type AdapterSummary = {
  id: string;
  name: string;
  transport: "builtin-ts" | "cli" | "local-http" | "external-mcp";
  source: "builtin" | "workspace" | "user";
  trust: AdapterTrustDecision;
  sha256?: string;
  filePath?: string;
  available: boolean;
  version?: string;
  installHint?: string;
  permissions: { filesystem: string; network: string };
  capabilities: {
    id: string;
    description: string;
    input?: string;
    inputs?: Record<string, string>;
    output: string;
    optionsSchema?: Record<string, unknown>;
  }[];
};

export type HarnessCatalog = {
  capabilities: Map<string, CapabilitySpec>;
  engines: Map<string, EngineAvailability>;
  engineStatuses: EngineStatus[];
  declarativeAdapters: Map<string, LoadedAdapter>;
  capabilityToAdapter: Map<string, LoadedAdapter>;
  summaries: AdapterSummary[];
  loadErrors: { filePath: string; message: string }[];
};

function stemOf(filename: string): string {
  const base = path.basename(filename);
  const ext = path.extname(base);
  return ext ? base.slice(0, -ext.length) : base;
}

export async function buildHarnessCatalog(
  workspace: WorkspaceGuard,
  engineConfig: LocalEngineConfig,
  trustStore: TrustStore,
  deps: HarnessDeps = {},
): Promise<HarnessCatalog> {
  await trustStore.load();
  const capabilities = new Map<string, CapabilitySpec>();
  const engines = new Map<string, EngineAvailability>();
  const declarativeAdapters = new Map<string, LoadedAdapter>();
  const capabilityToAdapter = new Map<string, LoadedAdapter>();
  const summaries: AdapterSummary[] = [];

  // 1) Builtin TypeScript capabilities & core engines.
  const coreStatuses = await detectAllLocalEngines(engineConfig, deps);
  for (const status of coreStatuses) {
    engines.set(status.id, {
      available: status.available,
      trust: "builtin",
      installHint: status.installHint,
    });
  }

  for (const desc of NATIVE_CAPABILITY_DESCRIPTORS) {
    capabilities.set(desc.id, {
      id: desc.id,
      description: desc.description,
      runtime: desc.runtime,
      requiredEngines: desc.requiredEngines,
      input: desc.input,
      inputs: desc.inputs,
      output: desc.output,
      optionsSchema: desc.optionsSchema,
    });
  }

  for (const status of coreStatuses) {
    const caps = NATIVE_CAPABILITY_DESCRIPTORS.filter((d) =>
      d.requiredEngines.includes(status.id),
    );
    summaries.push({
      id: status.id,
      name: status.id,
      transport: "builtin-ts",
      source: "builtin",
      trust: "builtin",
      available: status.available,
      version: status.version,
      installHint: status.installHint,
      permissions: {
        filesystem: status.kind === "service" ? "none" : "workspace-only",
        network: status.kind === "service" ? "localhost-only" : "none",
      },
      capabilities: caps.map((c) => ({
        id: c.id,
        description: c.description,
        input: c.input,
        inputs: c.inputs ? { ...c.inputs } : undefined,
        output: c.output,
        optionsSchema: z.toJSONSchema(c.optionsSchema) as Record<
          string,
          unknown
        >,
      })),
    });
  }

  // Portable in-process Wasm image capabilities (no external engine).
  const portableCaps = NATIVE_CAPABILITY_DESCRIPTORS.filter(
    (d) => d.requiredEngines.length === 0,
  );
  summaries.push({
    id: "builtin:portable-image",
    name: "Portable Image Wasm",
    transport: "builtin-ts",
    source: "builtin",
    trust: "builtin",
    available: true,
    permissions: { filesystem: "workspace-only", network: "none" },
    capabilities: portableCaps.map((c) => ({
      id: c.id,
      description: c.description,
      input: c.input,
      output: c.output,
      optionsSchema: z.toJSONSchema(c.optionsSchema) as Record<string, unknown>,
    })),
  });

  // 2) Declarative adapters (*.adapter.yaml / .json).
  const wsDirs = workspace
    .listRoots()
    .map((r) => workspace.getRoot(r.id).realPath);
  const loaded = await loadDeclarativeAdapters({
    builtinDir: deps.builtinAdaptersDir,
    workspaceDirs: wsDirs,
    userHomeDir: engineConfig.homeDir,
  });

  const engineStatuses: EngineStatus[] = [...coreStatuses];

  for (const adapter of loaded.adapters) {
    declarativeAdapters.set(adapter.manifest.id, adapter);
    const trust = trustStore.check(adapter);

    let status: EngineStatus;
    if (adapter.manifest.transport === "cli") {
      status = await detectCliAdapter(adapter.manifest, deps.cli);
    } else if (adapter.manifest.transport === "external-mcp") {
      status = detectExternalMcpAdapter(adapter.manifest);
    } else {
      status = {
        id: adapter.manifest.id,
        kind: "service",
        available: true,
        source: "local-service",
        installable: false,
        license: adapter.manifest.license,
      };
    }

    engineStatuses.push(status);
    engines.set(adapter.manifest.id, {
      available: status.available,
      trust,
      installHint: status.installHint,
    });

    const summaryCaps: AdapterSummary["capabilities"] = [];
    for (const cap of adapter.manifest.capabilities) {
      const compiledSchema = compileDeclarativeOptionsSchema(cap.optionsSchema);
      capabilities.set(cap.id, {
        id: cap.id,
        description: cap.description,
        runtime: "native-only",
        requiredEngines: [adapter.manifest.id],
        input: cap.input,
        inputs: cap.inputs,
        output: cap.output,
        optionsSchema: compiledSchema,
      });
      capabilityToAdapter.set(cap.id, adapter);
      summaryCaps.push({
        id: cap.id,
        description: cap.description,
        input: cap.input,
        inputs: cap.inputs ? { ...cap.inputs } : undefined,
        output: cap.output,
        optionsSchema: cap.optionsSchema as Record<string, unknown> | undefined,
      });
    }

    summaries.push({
      id: adapter.manifest.id,
      name: adapter.manifest.name,
      transport: adapter.manifest.transport,
      source: adapter.source,
      trust,
      sha256: adapter.sha256,
      filePath: adapter.filePath,
      available: status.available,
      version: status.version,
      installHint: status.installHint,
      permissions: { ...adapter.manifest.permissions },
      capabilities: summaryCaps,
    });
  }

  return {
    capabilities,
    engines,
    engineStatuses,
    declarativeAdapters,
    capabilityToAdapter,
    summaries,
    loadErrors: loaded.errors.map(({ filePath, message }) => ({
      filePath,
      message,
    })),
  };
}

export async function validateRecipeWithHarness(
  input: unknown,
  catalog: HarnessCatalog,
  options?: {
    paramOverrides?: Record<string, unknown>;
    approveDestructive?: boolean;
  },
): Promise<RecipeValidationResult> {
  return validateRecipe(input, {
    capabilities: catalog.capabilities,
    engines: catalog.engines,
    paramOverrides: options?.paramOverrides,
    approveDestructive: options?.approveDestructive,
    v1InputKind: "file-ref",
  });
}

export type RunRecipeForItemArgs = {
  jobId: string;
  rootId: string;
  relPath: string;
  outputSubdir?: string;
  recipe: RecipeV2;
  validation: RecipeValidationResult;
  catalog: HarnessCatalog;
  workspace: WorkspaceGuard;
  engineConfig: LocalEngineConfig;
  signal: AbortSignal;
  seedStepOutputs?: Record<string, AnyValue>;
  fromStepId?: string;
  onStep?: (stepIndex: number, stepCount: number, capabilityId: string) => void;
  onStepProgress?: (stepIndex: number, pct: number, detail?: string) => void;
  onLog?: (
    level: "info" | "warn" | "error",
    message: string,
    stepIndex?: number,
  ) => void;
};

export type PersistedDagArtifact = {
  name: string;
  relPath: string;
  mime: string;
  kind: AnyValue["kind"];
  size: number;
  role: "review-primary" | "artifact";
  fromStepId?: string;
};

export async function runRecipeDagForItem(
  args: RunRecipeForItemArgs,
  deps: HarnessDeps = {},
): Promise<{
  outputs: PersistedDagArtifact[];
  steps: {
    stepId: string;
    capabilityId: string;
    status: "done" | "skipped" | "reused";
    durationMs: number;
  }[];
  summary: string;
}> {
  if (!args.validation.ok || !args.validation.recipe) {
    throw failure("invalid_workflow");
  }

  const resolvedIn = await args.workspace.resolveRead(
    args.relPath,
    args.rootId,
  );
  const inStat = await stat(resolvedIn.absPath);
  const outDir = await args.workspace.ensureOutputDir(
    args.jobId,
    args.rootId,
    args.outputSubdir,
  );
  const rootAbs = args.workspace.getRoot(args.rootId).realPath;
  const stem = stemOf(resolvedIn.relPath);
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "dabang-dag-"));

  const inputSlot = Object.keys(args.recipe.inputs)[0]!;
  const initialFileRef: AnyValue = {
    kind: "file-ref",
    rootId: args.rootId,
    relPath: resolvedIn.relPath,
    name: path.basename(resolvedIn.relPath),
    mime: guessMime(resolvedIn.relPath),
    size: inStat.size,
  };

  const toAbs = async (val: AnyValue): Promise<string> => {
    if (val.kind !== "file-ref") throw failure("kind_mismatch");
    const r = await args.workspace.resolveRead(val.relPath, val.rootId);
    return r.absPath;
  };

  try {
    const dagResult = await runRecipeDag({
      recipe: args.validation.recipe,
      executionOrder: args.validation.executionOrder,
      resolvedParams: args.validation.resolvedParams,
      resolvedStepOptions: args.validation.resolvedStepOptions,
      inputs: { [inputSlot]: initialFileRef },
      seedStepOutputs: args.seedStepOutputs,
      fromStepId: args.fromStepId,
      signal: args.signal,
      onStepStart: (idx, total, step) => {
        args.onStep?.(idx, total, step.uses);
        args.onLog?.(
          "info",
          `Running step ${idx + 1}/${total}: ${step.uses}`,
          idx,
        );
      },
      onStepProgress: (idx, pct) => args.onStepProgress?.(idx, pct),
      executeStep: async ({ step, input, options, signal, onProgress }) => {
        // 1) Declarative adapter capability?
        const adapter = args.catalog.capabilityToAdapter.get(step.uses);
        if (adapter) {
          const engAvail = args.catalog.engines.get(adapter.manifest.id);
          if (engAvail?.trust === "untrusted")
            throw failure("adapter_untrusted");
          if (engAvail?.trust === "hash-mismatch") {
            throw failure("adapter_hash_mismatch");
          }

          if (adapter.manifest.transport === "cli") {
            const capDef = adapter.manifest.capabilities.find(
              (c) => c.id === step.uses,
            )!;
            const outExt = capDef.exec.outputExt ?? ".out";
            const outName = `${stem}.${step.id}${outExt}`;
            const outRel = path.posix.join(outDir.relPath, outName);
            const outAbs = (
              await args.workspace.resolveWrite(outRel, args.rootId)
            ).absPath;

            let inputAbsPath: string | undefined;
            let inputName: string | undefined;
            let namedInputAbsPaths:
              | Record<string, { path: string; name: string }>
              | undefined;

            if ("kind" in input) {
              if (input.kind === "file-ref") {
                inputAbsPath = await toAbs(input);
                inputName = input.name;
              }
            } else {
              namedInputAbsPaths = {};
              for (const [k, v] of Object.entries(input as NamedInputMap)) {
                if (v.kind === "file-ref") {
                  namedInputAbsPaths[k] = {
                    path: await toAbs(v),
                    name: v.name,
                  };
                }
              }
            }

            return runCliAdapterCapability(
              {
                manifest: adapter.manifest,
                capabilityId: step.uses,
                inputAbsPath,
                inputName,
                namedInputAbsPaths,
                outputAbsPath: outAbs,
                outputRelPath: outRel,
                rootId: args.rootId,
                workspaceRootAbs: rootAbs,
                rawOptions: options,
                signal,
              },
              deps.cli,
            );
          }

          if (adapter.manifest.transport === "external-mcp") {
            if (!("kind" in input) || typeof input.kind !== "string") {
              throw failure("kind_mismatch");
            }
            return runExternalMcpCapability(
              {
                manifest: adapter.manifest,
                capabilityId: step.uses,
                input: input as AnyValue,
                workspaceRootAbs: rootAbs,
                rawOptions: options,
                signal,
              },
              deps.externalMcp,
            );
          }
        }

        // 2) Builtin TypeScript capabilities.
        switch (step.uses) {
          case "ffmpeg.extract-audio": {
            if (!("kind" in input) || input.kind !== "file-ref") {
              throw failure("kind_mismatch");
            }
            const parsed = extractAudioOptionsSchema.parse(options);
            const wavPath = path.join(tmpDir, `${stem}.${step.id}.wav`);
            await extractAudioWithFfmpeg(
              args.engineConfig,
              {
                inputPath: await toAbs(input),
                outputPath: wavPath,
                sampleRate: parsed.sampleRate,
                channels: parsed.channels,
                signal,
                onProgress,
              },
              deps.ffmpeg,
            );
            // Store temp WAV under workspace output temp path or carry directly?
            // Keep inside isolated output subdir tmp for WorkspaceGuard compatibility.
            const outRel = path.posix.join(
              outDir.relPath,
              `${stem}.${step.id}.wav`,
            );
            const outAbs = (
              await args.workspace.resolveWrite(outRel, args.rootId)
            ).absPath;
            const buf = await readFile(wavPath);
            await writeFile(outAbs, buf);
            return {
              kind: "file-ref",
              rootId: args.rootId,
              relPath: outRel,
              name: path.basename(outRel),
              mime: "audio/wav",
              size: buf.byteLength,
            };
          }

          case "whisper.transcribe": {
            if (!("kind" in input) || input.kind !== "file-ref") {
              throw failure("kind_mismatch");
            }
            const parsed = whisperTranscribeOptionsSchema.parse(options);
            const prefix = path.join(outDir.absPath, `${stem}.${step.id}`);
            const res = await transcribeWithWhisper(
              args.engineConfig,
              {
                audioPath: await toAbs(input),
                outputPrefix: prefix,
                model: parsed.model,
                language: parsed.language,
                format: parsed.format,
                signal,
                onProgress,
              },
              deps.whisper,
            );
            return {
              kind: "subtitles",
              name: path.basename(res.outputPath),
              format: parsed.format,
              content: res.content,
            };
          }

          case "llm.translate-subtitles": {
            if (!("kind" in input) || input.kind !== "subtitles") {
              throw failure("kind_mismatch");
            }
            const parsed = translateSubtitlesOptionsSchema.parse(options);
            const translated = await translateSubtitlesLocal(
              args.engineConfig,
              {
                subtitles: input.content,
                format: input.format,
                targetLanguage: parsed.targetLanguage,
                bilingual: parsed.bilingual,
                batchSize: parsed.batchSize,
                model: parsed.model,
                endpoint: parsed.endpoint,
                signal,
                onProgress: (pct, detail) =>
                  args.onStepProgress?.(
                    args.validation.executionOrder.indexOf(step.id),
                    pct,
                    detail,
                  ),
                onLog: (msg, level) =>
                  args.onLog?.(
                    level ?? "info",
                    msg,
                    args.validation.executionOrder.indexOf(step.id),
                  ),
              },
              deps.ollama,
            );
            return {
              kind: "subtitles",
              name: `${stem}.translated.${input.format}`,
              format: input.format,
              content: translated,
              language: parsed.targetLanguage,
            };
          }

          case "llm.summarize-transcript": {
            if (
              !("kind" in input) ||
              (input.kind !== "text" && input.kind !== "subtitles")
            ) {
              throw failure("kind_mismatch");
            }
            const parsed = summarizeTranscriptOptionsSchema.parse(options);
            const md = await summarizeTranscriptLocal(
              args.engineConfig,
              {
                subtitles: input.content,
                language: parsed.language,
                style: parsed.style,
                model: parsed.model,
                endpoint: parsed.endpoint,
                signal,
              },
              deps.ollama,
            );
            return {
              kind: "text",
              name: `${stem}.summary.md`,
              mime: "text/markdown",
              content: md,
            };
          }

          case "ffmpeg.mux-subtitles": {
            if ("kind" in input) throw failure("kind_mismatch");
            const named = input as NamedInputMap;
            const videoVal = named.video;
            const subVal = named.subtitles;
            if (
              !videoVal ||
              videoVal.kind !== "file-ref" ||
              !subVal ||
              subVal.kind !== "subtitles"
            ) {
              throw failure("kind_mismatch");
            }
            const parsed = muxSubtitlesOptionsSchema.parse(options);
            const subTmp = path.join(tmpDir, `${stem}.${subVal.format}`);
            await writeFile(subTmp, subVal.content, "utf8");
            const outRel = path.posix.join(
              outDir.relPath,
              `${stem}.subtitled.mp4`,
            );
            const outAbs = (
              await args.workspace.resolveWrite(outRel, args.rootId)
            ).absPath;
            await muxSubtitlesWithFfmpeg(
              args.engineConfig,
              {
                videoPath: await toAbs(videoVal),
                subtitlesPath: subTmp,
                outputPath: outAbs,
                mode: parsed.mode,
                signal,
              },
              deps.ffmpeg,
            );
            const outStat = await stat(outAbs);
            return {
              kind: "file-ref",
              rootId: args.rootId,
              relPath: outRel,
              name: path.basename(outRel),
              mime: "video/mp4",
              size: outStat.size,
            };
          }

          case "ffmpeg.transcode": {
            if (!("kind" in input) || input.kind !== "file-ref") {
              throw failure("kind_mismatch");
            }
            const parsed = transcodeVideoOptionsSchema.parse(options);
            const outRel = path.posix.join(
              outDir.relPath,
              `${stem}.optimized.mp4`,
            );
            const outAbs = (
              await args.workspace.resolveWrite(outRel, args.rootId)
            ).absPath;
            await transcodeWithFfmpeg(
              args.engineConfig,
              {
                inputPath: await toAbs(input),
                outputPath: outAbs,
                maxWidth: parsed.maxWidth,
                crf: parsed.crf,
                signal,
              },
              deps.ffmpeg,
            );
            const outStat = await stat(outAbs);
            return {
              kind: "file-ref",
              rootId: args.rootId,
              relPath: outRel,
              name: path.basename(outRel),
              mime: "video/mp4",
              size: outStat.size,
            };
          }

          case "image.strip-exif": {
            if (!("kind" in input) || input.kind !== "file-ref") {
              throw failure("kind_mismatch");
            }
            stripExifOptionsSchema.parse(options);
            const raw = await readFile(await toAbs(input));
            const mime = guessMime(input.name);
            const clean = stripImageMetadataNative(new Uint8Array(raw), mime);
            const ext = path.extname(input.name) || ".jpg";
            const outRel = path.posix.join(
              outDir.relPath,
              `${stem}.clean${ext}`,
            );
            const outAbs = (
              await args.workspace.resolveWrite(outRel, args.rootId)
            ).absPath;
            await writeFile(outAbs, clean);
            return {
              kind: "file-ref",
              rootId: args.rootId,
              relPath: outRel,
              name: path.basename(outRel),
              mime,
              size: clean.byteLength,
            };
          }

          case "image.optimize-wasm": {
            if (!("kind" in input) || input.kind !== "file-ref") {
              throw failure("kind_mismatch");
            }
            const parsed = optimizeImageWasmOptionsSchema.parse(options);
            const raw = await readFile(await toAbs(input));
            const opt = await optimizeImageToWebpNative(new Uint8Array(raw), {
              targetWidth: parsed.targetWidth,
              quality: parsed.quality,
            });
            const outRel = path.posix.join(outDir.relPath, `${stem}.webp`);
            const outAbs = (
              await args.workspace.resolveWrite(outRel, args.rootId)
            ).absPath;
            await writeFile(outAbs, opt.bytes);
            return {
              kind: "file-ref",
              rootId: args.rootId,
              relPath: outRel,
              name: path.basename(outRel),
              mime: "image/webp",
              size: opt.bytes.byteLength,
            };
          }

          default:
            throw failure("unknown_capability");
        }
      },
    });

    // Persist declared outputs into isolated output directory and collect manifest artifacts.
    const outputs: PersistedDagArtifact[] = [];
    for (const out of dagResult.outputs) {
      const stepMatch = /^\$steps\.([^.]+)\.output$/.exec(out.from);
      const fromStepId = stepMatch?.[1];
      const val = out.value;

      if (val.kind === "file-ref") {
        outputs.push({
          name: val.name,
          relPath: val.relPath,
          mime: val.mime,
          kind: "file-ref",
          size: val.size,
          role: out.role,
          fromStepId,
        });
      } else if (val.kind === "subtitles") {
        const outRel = path.posix.join(outDir.relPath, val.name);
        const outAbs = (await args.workspace.resolveWrite(outRel, args.rootId))
          .absPath;
        await writeFile(outAbs, val.content, "utf8");
        const s = await stat(outAbs);
        outputs.push({
          name: val.name,
          relPath: outRel,
          mime: val.format === "vtt" ? "text/vtt" : "application/x-subrip",
          kind: "subtitles",
          size: s.size,
          role: out.role,
          fromStepId,
        });
      } else if (val.kind === "text") {
        const outRel = path.posix.join(outDir.relPath, val.name);
        const outAbs = (await args.workspace.resolveWrite(outRel, args.rootId))
          .absPath;
        await writeFile(outAbs, val.content, "utf8");
        const s = await stat(outAbs);
        outputs.push({
          name: val.name,
          relPath: outRel,
          mime: val.mime,
          kind: "text",
          size: s.size,
          role: out.role,
          fromStepId,
        });
      } else if (val.kind === "json") {
        const outRel = path.posix.join(outDir.relPath, val.name);
        const outAbs = (await args.workspace.resolveWrite(outRel, args.rootId))
          .absPath;
        const body = `${JSON.stringify(val.data, null, 2)}\n`;
        await writeFile(outAbs, body, "utf8");
        const s = await stat(outAbs);
        outputs.push({
          name: val.name,
          relPath: outRel,
          mime: "application/json",
          kind: "json",
          size: s.size,
          role: out.role,
          fromStepId,
        });
      }
    }

    return {
      outputs,
      steps: dagResult.steps,
      summary: `Completed ${args.recipe.id} (${outputs.length} output artifact(s) in ${outDir.relPath})`,
    };
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
