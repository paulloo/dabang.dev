import { createHash, randomUUID } from "node:crypto";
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
  CLI_EXIT_CODES,
  codeOf,
  createErrorEnvelope,
  createSuccessEnvelope,
  failure,
  runRecipeDag,
  validateRecipe,
  type AnyValue,
  type CapabilitySpec,
  type EngineAvailability,
  type ExecutionArtifact,
  type ExecutionResultEnvelope,
  type FileRefValue,
  type KitCapabilityDefinition,
  type KitExecutionContext,
  type KitManifest,
  type NamedInputMap,
  type RecipeV2,
  type RecipeValidationResult,
} from "@repo/workflow-core";
import {
  assertEntitlement,
  hasEntitlement,
  loadOfflineLicenseStatus,
  type ProLicenseStatus,
} from "../license/offline-verify";
import { TrustStore, type AdapterTrustDecision } from "../security/trust-store";
import { guessMime, type WorkspaceGuard } from "../security/workspace-guard";
import {
  writeJobManifestAtomic,
  type JobReviewManifest,
} from "../jobs/manifest";
import { loadInstalledKits, type LoadedKit } from "./kit-loader";

export type HarnessDeps = {
  ffmpeg?: FfmpegDeps;
  whisper?: WhisperDeps;
  ollama?: OllamaCompatDeps;
  cli?: CliRuntimeDeps;
  externalMcp?: ExternalMcpDeps;
  builtinAdaptersDir?: string;
  extraKits?: readonly KitManifest[];
  skipUserKitsDir?: boolean;
};

export type AdapterCapabilitySummary = {
  id: string;
  kit?: string;
  cliAlias?: string;
  title?: string;
  description: string;
  entitlement?: string;
  inputMode?: string;
  input?: string;
  inputs?: Record<string, string>;
  output: string;
  optionsSchema?: Record<string, unknown>;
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
  capabilities: AdapterCapabilitySummary[];
};

export type HarnessCatalog = {
  capabilities: Map<string, CapabilitySpec>;
  kitCapabilities: Map<string, KitCapabilityDefinition>;
  kits: LoadedKit[];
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

async function computeFileSha256(absPath: string): Promise<string> {
  const buf = await readFile(absPath);
  return createHash("sha256").update(buf).digest("hex");
}

function safeToJsonSchema(
  schema: z.ZodType<unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!schema) return undefined;
  try {
    return z.toJSONSchema(schema) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

export function findCapabilityByCliAlias(
  catalog: HarnessCatalog,
  kitId: string,
  alias: string,
): CapabilitySpec | null {
  const direct = catalog.capabilities.get(`${kitId}.${alias}`);
  if (direct) return direct;
  for (const cap of catalog.capabilities.values()) {
    if (cap.kit === kitId && cap.cliAlias === alias) {
      return cap;
    }
  }
  return null;
}

export async function buildHarnessCatalog(
  workspace: WorkspaceGuard,
  engineConfig: LocalEngineConfig,
  trustStore: TrustStore,
  deps: HarnessDeps = {},
  options: { skipEngineProbes?: boolean } = {},
): Promise<HarnessCatalog> {
  await trustStore.load();
  const capabilities = new Map<string, CapabilitySpec>();
  const kitCapabilities = new Map<string, KitCapabilityDefinition>();
  const engines = new Map<string, EngineAvailability>();
  const declarativeAdapters = new Map<string, LoadedAdapter>();
  const capabilityToAdapter = new Map<string, LoadedAdapter>();
  const summaries: AdapterSummary[] = [];
  const loadErrors: { filePath: string; message: string }[] = [];

  // 1) Core local media engines & builtin TypeScript capabilities.
  const coreStatuses: EngineStatus[] = options.skipEngineProbes
    ? [
        {
          id: "ffmpeg",
          kind: "binary",
          available: false,
          source: "missing",
          installable: false,
          license: "LGPL/GPL",
        },
        {
          id: "whisper-cpp",
          kind: "binary",
          available: false,
          source: "missing",
          installable: true,
          license: "MIT",
        },
        {
          id: "ollama-compat",
          kind: "service",
          available: false,
          source: "missing",
          installable: false,
          license: "MIT",
        },
      ]
    : await detectAllLocalEngines(engineConfig, deps);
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
      title: desc.title,
      description: desc.description,
      runtime: desc.runtime,
      entitlement: "free",
      inputMode: desc.inputs ? "named-map" : "per-file",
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
        title: c.title,
        description: c.description,
        entitlement: "free",
        inputMode: c.inputs ? "named-map" : "per-file",
        input: c.input,
        inputs: c.inputs ? { ...c.inputs } : undefined,
        output: c.output,
        optionsSchema: safeToJsonSchema(c.optionsSchema),
      })),
    });
  }

  // 2) Modular Capability Kits (builtin MIT kits + external Open-Core SPI kits).
  const loadedKits = await loadInstalledKits({
    homeDir: engineConfig.homeDir,
    extraKits: deps.extraKits,
    skipUserKitsDir: deps.skipUserKitsDir,
  });
  for (const err of loadedKits.errors) {
    loadErrors.push({ filePath: err.source, message: err.message });
  }

  for (const loadedKit of loadedKits.kits) {
    const { manifest } = loadedKit;
    const summaryCaps: AdapterCapabilitySummary[] = [];

    for (const cap of manifest.capabilities) {
      kitCapabilities.set(cap.id, cap);
      capabilities.set(cap.id, {
        id: cap.id,
        kit: cap.kit,
        cliAlias: cap.cliAlias,
        title: cap.title,
        description: cap.description,
        runtime: cap.runtime ?? "any",
        entitlement: cap.entitlement,
        inputMode: cap.inputMode,
        requiredEngines: cap.requiredEngines,
        permissions: cap.permissions,
        input: cap.input,
        inputs: cap.inputs,
        output: cap.output,
        optionsSchema: cap.optionsSchema,
      });
      summaryCaps.push({
        id: cap.id,
        kit: cap.kit,
        cliAlias: cap.cliAlias,
        title: cap.title,
        description: cap.description,
        entitlement: cap.entitlement,
        inputMode: cap.inputMode,
        input: cap.input,
        inputs: cap.inputs ? { ...cap.inputs } : undefined,
        output: cap.output,
        optionsSchema: safeToJsonSchema(cap.optionsSchema),
      });
    }

    const firstPerm = manifest.capabilities[0]?.permissions ?? {
      filesystem: "workspace-write",
      network: "none",
    };

    summaries.push({
      id: `kit:${manifest.id}`,
      name: manifest.name,
      transport: "builtin-ts",
      source: loadedKit.source === "builtin" ? "builtin" : "user",
      trust: "builtin",
      filePath: loadedKit.location,
      available: true,
      version: manifest.version,
      permissions: {
        filesystem:
          firstPerm.filesystem === "workspace-write"
            ? "workspace-only"
            : firstPerm.filesystem,
        network: firstPerm.network,
      },
      capabilities: summaryCaps,
    });
  }

  // 3) Declarative adapters (*.adapter.yaml / .json).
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
    const isTrusted = trust === "builtin" || trust === "trusted";
    if (!isTrusted) {
      // Never spawn binaries, compile regexes, or contact servers declared by
      // an adapter the user has not approved (or whose file changed since).
      status = {
        id: adapter.manifest.id,
        kind: adapter.manifest.transport === "cli" ? "binary" : "service",
        available: false,
        source: "missing",
        installable: false,
        license: adapter.manifest.license,
        installHint: `Review this adapter and run 'dabang trust ${adapter.manifest.id}' to enable it.`,
        errorCode:
          trust === "hash-mismatch"
            ? "adapter_hash_mismatch"
            : "adapter_untrusted",
      };
    } else if (options.skipEngineProbes) {
      status = {
        id: adapter.manifest.id,
        kind: adapter.manifest.transport === "cli" ? "binary" : "service",
        available: true,
        source: "system-path",
        installable: false,
        license: adapter.manifest.license,
      };
    } else if (adapter.manifest.transport === "cli") {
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

    const summaryCaps: AdapterCapabilitySummary[] = [];
    for (const cap of adapter.manifest.capabilities) {
      const compiledSchema = compileDeclarativeOptionsSchema(cap.optionsSchema);
      capabilities.set(cap.id, {
        id: cap.id,
        description: cap.description,
        runtime: "native-only",
        entitlement: "free",
        inputMode: cap.inputs
          ? "named-map"
          : cap.input === "file-set"
            ? "file-set"
            : "per-file",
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
        entitlement: "free",
        inputMode: cap.inputs
          ? "named-map"
          : cap.input === "file-set"
            ? "file-set"
            : "per-file",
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

  for (const err of loaded.errors) {
    loadErrors.push({ filePath: err.filePath, message: err.message });
  }

  return {
    capabilities,
    kitCapabilities,
    kits: loadedKits.kits,
    engines,
    engineStatuses,
    declarativeAdapters,
    capabilityToAdapter,
    summaries,
    loadErrors,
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
  /** Single workspace-relative input path (for per-file execution). */
  relPath: string;
  /** Multiple workspace-relative input paths (for batch: "all" / file-set execution). */
  relPaths?: readonly string[];
  outputSubdir?: string;
  recipe: RecipeV2;
  validation: RecipeValidationResult;
  catalog: HarnessCatalog;
  workspace: WorkspaceGuard;
  engineConfig: LocalEngineConfig;
  license?: ProLicenseStatus;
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
  sha256?: string;
  role: "review-primary" | "artifact";
  fromStepId?: string;
  metadata?: Record<string, unknown>;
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
  warnings: string[];
  data?: unknown;
}> {
  if (!args.validation.ok || !args.validation.recipe) {
    throw failure("invalid_workflow");
  }

  const inputSlot = Object.keys(args.recipe.inputs)[0]!;
  const inputDef = args.recipe.inputs[inputSlot]!;
  const isFileSet = inputDef.kind === "file-set" || inputDef.batch === "all";

  const outDir = await args.workspace.ensureOutputDir(
    args.jobId,
    args.rootId,
    args.outputSubdir,
  );
  const rootAbs = args.workspace.getRoot(args.rootId).realPath;
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "dabang-dag-"));

  let initialInput: AnyValue;
  let stem: string;

  if (isFileSet) {
    const paths =
      args.relPaths && args.relPaths.length > 0
        ? args.relPaths
        : [args.relPath];
    const fileRefs: FileRefValue[] = [];
    for (const rel of paths) {
      const resolved = await args.workspace.resolveRead(rel, args.rootId);
      const info = await stat(resolved.absPath);
      fileRefs.push({
        kind: "file-ref",
        rootId: args.rootId,
        relPath: resolved.relPath,
        name: path.basename(resolved.relPath),
        mime: guessMime(resolved.relPath),
        size: info.size,
      });
    }
    stem = stemOf(fileRefs[0]?.relPath ?? "batch");
    initialInput = {
      kind: "file-set",
      name: `${stem}-set`,
      items: fileRefs,
    };
  } else {
    const resolvedIn = await args.workspace.resolveRead(
      args.relPath,
      args.rootId,
    );
    const inStat = await stat(resolvedIn.absPath);
    stem = stemOf(resolvedIn.relPath);
    initialInput = {
      kind: "file-ref",
      rootId: args.rootId,
      relPath: resolvedIn.relPath,
      name: path.basename(resolvedIn.relPath),
      mime: guessMime(resolvedIn.relPath),
      size: inStat.size,
    };
  }

  const toAbs = async (val: AnyValue): Promise<string> => {
    if (val.kind !== "file-ref") throw failure("kind_mismatch");
    const r = await args.workspace.resolveRead(val.relPath, val.rootId);
    return r.absPath;
  };

  const stepSummaries: string[] = [];
  const warnings: string[] = [];
  const stepMetadata = new Map<string, Record<string, unknown>>();
  let licenseCache: ProLicenseStatus | null = args.license ?? null;
  const resolveLicense = async (): Promise<ProLicenseStatus> => {
    if (!licenseCache) {
      licenseCache = await loadOfflineLicenseStatus(args.engineConfig.homeDir);
    }
    return licenseCache;
  };

  try {
    const dagResult = await runRecipeDag({
      recipe: args.validation.recipe,
      executionOrder: args.validation.executionOrder,
      resolvedParams: args.validation.resolvedParams,
      resolvedStepOptions: args.validation.resolvedStepOptions,
      inputs: { [inputSlot]: initialInput },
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
        // 1) Modular Capability Kit (builtin MIT kits + installed SPI commercial kits)
        const kitCap = args.catalog.kitCapabilities.get(step.uses);
        if (kitCap) {
          if (kitCap.entitlement !== "free") {
            const lic = await resolveLicense();
            assertEntitlement(lic, kitCap.entitlement);
          }

          const stepIdx = args.validation.executionOrder.indexOf(step.id);
          const ctx: KitExecutionContext = {
            jobId: args.jobId,
            stepId: step.id,
            rootId: args.rootId,
            outputDirRel: outDir.relPath,
            outputDirAbs: outDir.absPath,
            signal,
            resolveRead: async (relPath, rId) => {
              const resolved = await args.workspace.resolveRead(
                relPath,
                rId ?? args.rootId,
              );
              return resolved.absPath;
            },
            resolveWrite: async (relPath, rId) => {
              const resolved = await args.workspace.resolveWrite(
                relPath,
                rId ?? args.rootId,
              );
              return { absPath: resolved.absPath, relPath: resolved.relPath };
            },
            outputPath: async (fileName) => {
              const safeName = path.basename(fileName);
              const outRel = path.posix.join(outDir.relPath, safeName);
              const resolved = await args.workspace.resolveWrite(
                outRel,
                args.rootId,
              );
              return { absPath: resolved.absPath, relPath: resolved.relPath };
            },
            onProgress: (pct, detail) =>
              args.onStepProgress?.(stepIdx, pct, detail),
            onLog: (level, msg) => args.onLog?.(level, msg, stepIdx),
          };

          const result = await kitCap.execute({ input, options, ctx });
          if (result.summary) stepSummaries.push(result.summary);
          if (result.warnings?.length) warnings.push(...result.warnings);
          if (result.metadata) stepMetadata.set(step.id, result.metadata);
          return result.value;
        }

        // 2) Declarative adapter capability
        const adapter = args.catalog.capabilityToAdapter.get(step.uses);
        if (adapter) {
          const engAvail = args.catalog.engines.get(adapter.manifest.id);
          if (engAvail?.trust === "untrusted") {
            throw failure("adapter_untrusted");
          }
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

        // 3) Builtin core media capabilities (FFmpeg / whisper.cpp / Ollama)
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
            let subContent: string;
            let subFormat: "srt" | "vtt";
            if ("kind" in input && input.kind === "subtitles") {
              subContent = input.content;
              subFormat = input.format;
            } else if ("kind" in input && input.kind === "file-ref") {
              subContent = await readFile(await toAbs(input), "utf8");
              subFormat = input.relPath.toLowerCase().endsWith(".vtt")
                ? "vtt"
                : "srt";
            } else {
              throw failure("kind_mismatch");
            }
            const parsed = translateSubtitlesOptionsSchema.parse(options);
            const translated = await translateSubtitlesLocal(
              args.engineConfig,
              {
                subtitles: subContent,
                format: subFormat,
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
              name: `${stem}.translated.${subFormat}`,
              format: subFormat,
              content: translated,
              language: parsed.targetLanguage,
            };
          }

          case "llm.summarize-transcript": {
            let transcript: string;
            if (
              "kind" in input &&
              (input.kind === "text" || input.kind === "subtitles")
            ) {
              transcript = input.content;
            } else if ("kind" in input && input.kind === "file-ref") {
              transcript = await readFile(await toAbs(input), "utf8");
            } else {
              throw failure("kind_mismatch");
            }
            const parsed = summarizeTranscriptOptionsSchema.parse(options);
            const md = await summarizeTranscriptLocal(
              args.engineConfig,
              {
                subtitles: transcript,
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

    // Persist declared outputs into isolated output directory and collect manifest artifacts with sha256.
    const outputs: PersistedDagArtifact[] = [];
    let primaryData: unknown;

    for (const out of dagResult.outputs) {
      const stepMatch = /^\$steps\.([^.]+)\.output$/.exec(out.from);
      const fromStepId = stepMatch?.[1];
      const meta = fromStepId ? stepMetadata.get(fromStepId) : undefined;
      const val = out.value;

      if (val.kind === "file-ref") {
        const resolved = await args.workspace.resolveRead(
          val.relPath,
          val.rootId,
        );
        const sha256 = await computeFileSha256(resolved.absPath);
        outputs.push({
          name: val.name,
          relPath: val.relPath,
          mime: val.mime,
          kind: "file-ref",
          size: val.size,
          sha256,
          role: out.role,
          fromStepId,
          ...(meta ? { metadata: meta } : {}),
        });
      } else if (val.kind === "file-set") {
        for (const [idx, fileRef] of val.items.entries()) {
          const resolved = await args.workspace.resolveRead(
            fileRef.relPath,
            fileRef.rootId,
          );
          const sha256 = await computeFileSha256(resolved.absPath);
          outputs.push({
            name: fileRef.name,
            relPath: fileRef.relPath,
            mime: fileRef.mime,
            kind: "file-ref",
            size: fileRef.size,
            sha256,
            role: idx === 0 ? out.role : "artifact",
            fromStepId,
            ...(idx === 0 && meta ? { metadata: meta } : {}),
          });
        }
      } else if (val.kind === "subtitles") {
        const outRel = path.posix.join(outDir.relPath, val.name);
        const outAbs = (await args.workspace.resolveWrite(outRel, args.rootId))
          .absPath;
        await writeFile(outAbs, val.content, "utf8");
        const s = await stat(outAbs);
        const sha256 = await computeFileSha256(outAbs);
        outputs.push({
          name: val.name,
          relPath: outRel,
          mime: val.format === "vtt" ? "text/vtt" : "application/x-subrip",
          kind: "subtitles",
          size: s.size,
          sha256,
          role: out.role,
          fromStepId,
          ...(meta ? { metadata: meta } : {}),
        });
      } else if (val.kind === "text") {
        const outRel = path.posix.join(outDir.relPath, val.name);
        const outAbs = (await args.workspace.resolveWrite(outRel, args.rootId))
          .absPath;
        await writeFile(outAbs, val.content, "utf8");
        const s = await stat(outAbs);
        const sha256 = await computeFileSha256(outAbs);
        if (primaryData === undefined) primaryData = val.content;
        outputs.push({
          name: val.name,
          relPath: outRel,
          mime: val.mime,
          kind: "text",
          size: s.size,
          sha256,
          role: out.role,
          fromStepId,
          ...(meta ? { metadata: meta } : {}),
        });
      } else if (val.kind === "json") {
        const outRel = path.posix.join(outDir.relPath, val.name);
        const outAbs = (await args.workspace.resolveWrite(outRel, args.rootId))
          .absPath;
        const body = `${JSON.stringify(val.data, null, 2)}\n`;
        await writeFile(outAbs, body, "utf8");
        const s = await stat(outAbs);
        const sha256 = await computeFileSha256(outAbs);
        if (primaryData === undefined) primaryData = val.data;
        outputs.push({
          name: val.name,
          relPath: outRel,
          mime: "application/json",
          kind: "json",
          size: s.size,
          sha256,
          role: out.role,
          fromStepId,
          ...(meta ? { metadata: meta } : {}),
        });
      }
    }

    const summary =
      stepSummaries.length > 0
        ? stepSummaries.join("; ")
        : `Completed ${args.recipe.id} (${outputs.length} output artifact(s) in ${outDir.relPath})`;

    return {
      outputs,
      steps: dagResult.steps,
      summary,
      warnings,
      ...(primaryData !== undefined ? { data: primaryData } : {}),
    };
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export function buildSingleCapabilityRecipe(
  cap: CapabilitySpec,
  options: Record<string, unknown>,
): RecipeV2 {
  const isFileSet = cap.inputMode === "file-set" || cap.input === "file-set";
  // Capabilities that accept `text` or `subtitles` in a DAG can still receive
  // a workspace `file-ref` when invoked directly (the executor reads the file).
  const inputKind = isFileSet ? "file-set" : "file-ref";
  return {
    version: 2,
    id: `direct-${cap.id.replace(/[^a-zA-Z0-9_-]+/g, "-")}`,
    name: cap.title ?? cap.id,
    inputs: {
      source: {
        kind: inputKind,
        batch: isFileSet ? "all" : "per-file",
      },
    },
    steps: [
      {
        id: "run",
        uses: cap.id,
        in: "$input.source",
        with: options,
      },
    ],
    outputs: [
      {
        from: "$steps.run.output",
        role: "review-primary",
        mode: "isolated-dir",
      },
    ],
  };
}

export type InvokeCapabilityDirectArgs = {
  capabilityId: string;
  relPaths: readonly string[];
  rootId?: string;
  outputSubdir?: string;
  options?: Record<string, unknown>;
  workspace: WorkspaceGuard;
  engineConfig: LocalEngineConfig;
  trustStore: TrustStore;
  catalog?: HarnessCatalog;
  license?: ProLicenseStatus;
  reviewBaseUrl?: string;
  signal?: AbortSignal;
  deps?: HarnessDeps;
};

/**
 * Unified ExecutionService entry point shared by CLI (`dabang exec`, `dabang pdf <action>`),
 * MCP single-capability tools, and Local HTTP API. Always returns `ExecutionResultEnvelope v1`.
 */
export async function invokeCapabilityDirect(
  args: InvokeCapabilityDirectArgs,
): Promise<ExecutionResultEnvelope> {
  const startedAt = Date.now();
  const rootId = args.rootId ?? "default";
  // Fast-path: discover kits & capability specs without probing external binaries/HTTP first.
  let catalog =
    args.catalog ??
    (await buildHarnessCatalog(
      args.workspace,
      args.engineConfig,
      args.trustStore,
      args.deps,
      { skipEngineProbes: true },
    ));

  let cap = catalog.capabilities.get(args.capabilityId);
  if (!cap) {
    return createErrorEnvelope({
      capability: args.capabilityId,
      code: "unknown_capability",
      message: `Capability '${args.capabilityId}' is not registered.`,
      hint: "Run 'dabang adapters list' to inspect available capabilities.",
    });
  }

  // Only probe external engines if the target capability actually depends on them.
  if (!args.catalog && (cap.requiredEngines?.length ?? 0) > 0) {
    catalog = await buildHarnessCatalog(
      args.workspace,
      args.engineConfig,
      args.trustStore,
      args.deps,
      { skipEngineProbes: false },
    );
    cap = catalog.capabilities.get(args.capabilityId) ?? cap;
  }

  // 1) Entitlement gate
  const requiredEntitlement = cap.entitlement ?? "free";
  if (requiredEntitlement !== "free") {
    const license =
      args.license ??
      (await loadOfflineLicenseStatus(args.engineConfig.homeDir));
    if (!hasEntitlement(license, requiredEntitlement)) {
      return createErrorEnvelope({
        capability: cap.id,
        code: "license_required",
        requiredEntitlement,
        message: `Capability '${cap.id}' requires a Dabang ${requiredEntitlement} license.`,
        hint: `Purchase at https://app.dabang.dev/pro?kit=${encodeURIComponent(requiredEntitlement)} and run \`dabang license import --token <es256-jws>\` (works 100% offline).`,
        upgradeUrl: `https://app.dabang.dev/pro?kit=${encodeURIComponent(requiredEntitlement)}`,
        exitCode: CLI_EXIT_CODES.AUTH_OR_LICENSE_REQUIRED,
      });
    }
  }

  // 2) Engine trust & availability gate
  for (const engId of cap.requiredEngines ?? []) {
    const eng = catalog.engines.get(engId);
    if (!eng) {
      return createErrorEnvelope({
        capability: cap.id,
        code: "engine_missing",
        message: `Required engine '${engId}' is not installed or registered.`,
        installHint: `Run 'dabang doctor' to inspect engine installation instructions.`,
      });
    }
    if (eng.trust === "untrusted" || eng.trust === "hash-mismatch") {
      return createErrorEnvelope({
        capability: cap.id,
        code:
          eng.trust === "hash-mismatch"
            ? "adapter_hash_mismatch"
            : "adapter_untrusted",
        message: `Adapter '${engId}' requires trust approval before execution.`,
        hint: `Review the adapter and run 'dabang trust ${engId}'.`,
      });
    }
    if (!eng.available) {
      return createErrorEnvelope({
        capability: cap.id,
        code: "engine_missing",
        message: `Required engine '${engId}' is unavailable.`,
        installHint: eng.installHint,
        hint: eng.installHint ?? `Run 'dabang doctor' to check '${engId}'.`,
      });
    }
  }

  // 3) Options schema validation
  const rawOptions = args.options ?? {};
  let parsedOptions = rawOptions;
  if (cap.optionsSchema) {
    const parsed = cap.optionsSchema.safeParse(rawOptions);
    if (!parsed.success) {
      const detail = parsed.error.issues
        .map((i) => `${i.path.join(".") || "options"}: ${i.message}`)
        .join("; ");
      return createErrorEnvelope({
        capability: cap.id,
        code: "invalid_options",
        message: `Invalid options for '${cap.id}': ${detail}`,
        hint: "Check parameter types and allowed values.",
      });
    }
    if (parsed.data && typeof parsed.data === "object") {
      parsedOptions = parsed.data as Record<string, unknown>;
    }
  }

  if (args.relPaths.length === 0) {
    return createErrorEnvelope({
      capability: cap.id,
      code: "invalid_options",
      message: "At least one input file is required.",
      hint: "Provide --input <file-or-glob> inside the authorized workspace.",
    });
  }

  // 4) Compute input byte stats & execute through unified DAG runner
  const jobId = `job_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const outputDirRel =
    args.outputSubdir ?? path.posix.join("dabang-output", jobId);
  const reviewUrl = args.reviewBaseUrl
    ? `${args.reviewBaseUrl}/review/${jobId}`
    : undefined;

  let inputBytes = 0;
  const normalizedPaths: string[] = [];
  try {
    for (const p of args.relPaths) {
      const resolved = await args.workspace.resolveRead(p, rootId);
      const info = await stat(resolved.absPath);
      inputBytes += info.size;
      normalizedPaths.push(resolved.relPath);
    }
  } catch (error) {
    const code = codeOf(error);
    return createErrorEnvelope({
      capability: cap.id,
      jobId,
      code,
      message: error instanceof Error ? error.message : String(error),
      stats: { durationMs: Date.now() - startedAt },
    });
  }

  const recipe = buildSingleCapabilityRecipe(cap, parsedOptions);
  const isFileSet = cap.inputMode === "file-set" || cap.input === "file-set";

  // Build synthetic validation result directly (we already validated options & engines,
  // and direct invocation allows file-ref -> text/subtitles adaptation).
  const validation: RecipeValidationResult = {
    ok: true,
    recipe,
    resolvedParams: {},
    resolvedStepOptions: { run: parsedOptions },
    executionOrder: ["run"],
    requiredEngines: [...(cap.requiredEngines ?? [])],
    sensitiveActions: [],
    diagnostics: [],
  };

  const artifacts: ExecutionArtifact[] = [];
  const warnings: string[] = [];
  const summaries: string[] = [];
  const dataItems: unknown[] = [];
  const manifestItems: JobReviewManifest["items"] = [];
  const computeStart = Date.now();
  const signal = args.signal ?? new AbortController().signal;

  try {
    if (isFileSet) {
      const itemStart = Date.now();
      const res = await runRecipeDagForItem(
        {
          jobId,
          rootId,
          relPath: normalizedPaths[0]!,
          relPaths: normalizedPaths,
          outputSubdir: outputDirRel,
          recipe,
          validation,
          catalog,
          workspace: args.workspace,
          engineConfig: args.engineConfig,
          license: args.license,
          signal,
        },
        args.deps,
      );
      summaries.push(res.summary);
      warnings.push(...res.warnings);
      if (res.data !== undefined) dataItems.push(res.data);
      for (const out of res.outputs) {
        artifacts.push({
          name: out.name,
          relPath: out.relPath,
          kind: out.kind,
          mime: out.mime,
          size: out.size,
          sha256: out.sha256,
          role: out.role,
          metadata: out.metadata,
        });
      }
      manifestItems.push({
        itemId: "item_1",
        inputRelPath: normalizedPaths[0]!,
        inputName: `${normalizedPaths.length} files`,
        inputMime: guessMime(normalizedPaths[0]!),
        inputSize: inputBytes,
        status: "done",
        durationMs: Date.now() - itemStart,
        steps: res.steps,
        outputs: res.outputs,
      });
    } else {
      for (const [idx, relPath] of normalizedPaths.entries()) {
        const itemStart = Date.now();
        const res = await runRecipeDagForItem(
          {
            jobId,
            rootId,
            relPath,
            outputSubdir: outputDirRel,
            recipe,
            validation,
            catalog,
            workspace: args.workspace,
            engineConfig: args.engineConfig,
            license: args.license,
            signal,
          },
          args.deps,
        );
        summaries.push(res.summary);
        warnings.push(...res.warnings);
        if (res.data !== undefined) dataItems.push(res.data);
        for (const out of res.outputs) {
          artifacts.push({
            name: out.name,
            relPath: out.relPath,
            kind: out.kind,
            mime: out.mime,
            size: out.size,
            sha256: out.sha256,
            role: out.role,
            metadata: out.metadata,
          });
        }
        const resolved = await args.workspace.resolveRead(relPath, rootId);
        const info = await stat(resolved.absPath);
        manifestItems.push({
          itemId: `item_${idx + 1}`,
          inputRelPath: relPath,
          inputName: path.basename(relPath),
          inputMime: guessMime(relPath),
          inputSize: info.size,
          status: "done",
          durationMs: Date.now() - itemStart,
          steps: res.steps,
          outputs: res.outputs,
        });
      }
    }
  } catch (error) {
    const code = codeOf(error);
    return createErrorEnvelope({
      capability: cap.id,
      jobId,
      code,
      message: error instanceof Error ? error.message : String(error),
      stats: {
        durationMs: Date.now() - startedAt,
        localComputeMs: Date.now() - computeStart,
        inputCount: normalizedPaths.length,
        inputBytes,
        outputCount: artifacts.length,
        outputBytes: artifacts.reduce((sum, a) => sum + a.size, 0),
      },
      artifacts,
      warnings,
      reviewUrl,
    });
  }

  const nowIso = new Date().toISOString();
  const manifest: JobReviewManifest = {
    version: 1,
    jobId,
    createdAt: nowIso,
    updatedAt: nowIso,
    status: "done",
    rootId,
    outputDirRel,
    targetType: "capability",
    targetId: cap.id,
    recipeSnapshot: recipe,
    params: parsedOptions,
    items: manifestItems,
  };
  try {
    await writeJobManifestAtomic(args.workspace, manifest);
  } catch {
    // Best-effort manifest persistence.
  }

  const outputBytes = artifacts.reduce((sum, a) => sum + a.size, 0);
  return createSuccessEnvelope({
    capability: cap.id,
    jobId,
    status: "done",
    summary: summaries.join(" | "),
    stats: {
      durationMs: Date.now() - startedAt,
      localComputeMs: Date.now() - computeStart,
      inputCount: normalizedPaths.length,
      inputBytes,
      outputCount: artifacts.length,
      outputBytes,
    },
    artifacts,
    ...(dataItems.length === 1
      ? { data: dataItems[0] }
      : dataItems.length > 1
        ? { data: dataItems }
        : {}),
    warnings,
    reviewUrl,
  });
}
