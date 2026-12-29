import { readFile } from "node:fs/promises";
import { z } from "zod";
import { imageKitManifest } from "@repo/kit-image";
import { pdfKitManifest } from "@repo/kit-pdf";
import {
  NATIVE_CAPABILITY_DESCRIPTORS,
  detectAllLocalEngines,
  extractAudioOptionsSchema,
  summarizeTranscriptOptionsSchema,
  translateSubtitlesOptionsSchema,
  whisperTranscribeOptionsSchema,
  type LocalEngineConfig,
} from "@repo/local-engines";
import {
  NATIVE_MEDIA_TEMPLATES,
  codeOf,
  recipeV2Schema,
  videoSubtitlesTranslateBurnRecipe,
} from "@repo/workflow-core";
import { parseRecipeText } from "@repo/workflow-core/recipe-yaml";
import {
  buildHarnessCatalog,
  invokeCapabilityDirect,
  validateRecipeWithHarness,
  type HarnessDeps,
} from "../harness/registry";
import { JobManager, type JobManagerDeps } from "../jobs/manager";
import { runNativeItem } from "../jobs/runner";
import {
  FREE_SAVED_RECIPE_LIMIT,
  loadOfflineLicenseStatus,
  type ProLicenseStatus,
} from "../license/offline-verify";
import { RecipeStore } from "../recipes/store";
import { TrustStore } from "../security/trust-store";
import type { WorkspaceGuard } from "../security/workspace-guard";

export type McpToolDefinition = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

export type McpToolCallResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

type PresetFile = {
  presets?: { name: string; tool?: string; options: Record<string, unknown> }[];
};

const listFilesInputSchema = z.object({
  rootId: z
    .string()
    .default("default")
    .describe("Authorized workspace root ID (defaults to 'default')."),
  subdir: z
    .string()
    .default("")
    .describe("Relative subdirectory path inside the authorized workspace."),
});

const listEnginesInputSchema = z.object({});

const listAdaptersInputSchema = z.object({});

const listCapabilitiesInputSchema = z.object({
  kit: z
    .string()
    .optional()
    .describe("Optional kit filter (e.g. 'pdf', 'image')."),
});

const validateRecipeInputSchema = z.object({
  recipe: z
    .union([z.string().min(1), z.record(z.string(), z.unknown())])
    .describe(
      "Recipe v2 YAML/JSON text, JSON object, or relative path inside the workspace.",
    ),
  rootId: z.string().default("default"),
  params: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
    .optional()
    .describe("Optional parameter overrides for recipe.params."),
  approveDestructive: z
    .boolean()
    .default(false)
    .describe(
      "Set true only after explicit human approval when recipe uses in-place mode.",
    ),
});

const runRecipeInputSchema = z.object({
  recipe: z
    .union([z.string().min(1), z.record(z.string(), z.unknown())])
    .describe(
      "Recipe v2 YAML/JSON text, JSON object, built-in recipe ID (e.g. 'video-subtitles-translate-burn'), or workspace-relative file path.",
    ),
  inputs: z
    .array(z.string().min(1))
    .min(1)
    .max(500)
    .describe(
      "One or more relative file paths or POSIX globs inside the authorized workspace (e.g. ['*.mp4']).",
    ),
  rootId: z.string().default("default"),
  outputDir: z
    .string()
    .optional()
    .describe("Optional isolated output subdirectory inside workspace."),
  params: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
    .optional()
    .describe("Optional parameter overrides for recipe.params."),
  approveDestructive: z.boolean().default(false),
});

const jobIdInputSchema = z.object({
  jobId: z.string().min(1).describe("Job ID returned by dabang_run_recipe."),
  rootId: z.string().default("default"),
});

const listRecipesInputSchema = z.object({});

const saveRecipeInputSchema = z.object({
  recipe: z
    .union([z.string().min(1), z.record(z.string(), z.unknown())])
    .describe(
      "Validated Recipe v2 YAML/JSON text or object to save into the user's local library.",
    ),
  tags: z.array(z.string().min(1).max(32)).max(16).optional(),
  sourceJobId: z.string().min(1).optional(),
});

function toSafeToolName(prefix: string, id: string): string {
  return `${prefix}_${id.replace(/[^a-zA-Z0-9]+/g, "_")}`;
}

function buildInputSchema(
  optionsSchema: z.ZodType,
  extra: Record<string, z.ZodType> = {},
): Record<string, unknown> {
  const baseObj =
    optionsSchema instanceof z.ZodObject ? optionsSchema.shape : {};
  const merged = z.object({
    inputPath: z
      .string()
      .min(1)
      .optional()
      .describe(
        "Relative path to a single input file inside the authorized workspace.",
      ),
    inputs: z
      .array(z.string().min(1))
      .optional()
      .describe(
        "Optional list of workspace-relative file paths or globs for batch execution.",
      ),
    async: z
      .boolean()
      .optional()
      .describe(
        "When true (or when multiple inputs are provided), enqueue asynchronously and return jobId + reviewUrl immediately.",
      ),
    rootId: z
      .string()
      .default("default")
      .describe("Authorized workspace root ID (defaults to 'default')."),
    outputDir: z
      .string()
      .optional()
      .describe(
        "Optional relative output directory inside the authorized workspace.",
      ),
    preset: z
      .string()
      .optional()
      .describe("Optional preset name loaded via --presets."),
    ...baseObj,
    ...extra,
  });
  return z.toJSONSchema(merged) as Record<string, unknown>;
}

const TEMPLATE_OPTION_SCHEMAS: Record<string, z.ZodObject<z.ZodRawShape>> = {
  "video-subtitles-local": z.object({
    ...extractAudioOptionsSchema.shape,
    ...whisperTranscribeOptionsSchema.shape,
  }),
  "video-subtitles-translate": z.object({
    ...extractAudioOptionsSchema.shape,
    ...whisperTranscribeOptionsSchema.shape,
    ...translateSubtitlesOptionsSchema.shape,
    muxMode: z
      .enum(["soft", "burn"])
      .optional()
      .describe("Optional subtitle muxing mode ('soft' or 'burn')."),
  }),
  "audio-meeting-notes": z.object({
    ...extractAudioOptionsSchema.shape,
    ...whisperTranscribeOptionsSchema.shape,
    ...summarizeTranscriptOptionsSchema.shape,
  }),
};

export async function loadPresetsMap(
  presetsPath?: string,
): Promise<Map<string, Record<string, unknown>>> {
  const map = new Map<string, Record<string, unknown>>();
  if (!presetsPath) return map;
  try {
    const raw = await readFile(presetsPath, "utf8");
    const parsed = JSON.parse(raw) as PresetFile;
    if (Array.isArray(parsed.presets)) {
      for (const item of parsed.presets) {
        if (item?.name && item.options && typeof item.options === "object") {
          map.set(item.name, item.options);
        }
      }
    }
  } catch {
    // Ignore missing or unreadable presets file.
  }
  return map;
}

export class McpRegistryBridge {
  private readonly toolMap = new Map<
    string,
    {
      def: McpToolDefinition;
      targetType: "builtin" | "capability" | "template";
      targetId: string;
    }
  >();
  private readonly jobs: JobManager;
  private readonly trustStore: TrustStore;
  private readonly recipeStore: RecipeStore;
  private readonly getLicense: () => Promise<ProLicenseStatus>;

  constructor(
    private readonly workspace: WorkspaceGuard,
    private readonly engineConfig: LocalEngineConfig,
    private readonly presets: ReadonlyMap<
      string,
      Record<string, unknown>
    > = new Map(),
    private readonly deps: JobManagerDeps & HarnessDeps = {},
    jobs?: JobManager,
    trustStore?: TrustStore,
    private readonly reviewBaseUrl = "http://127.0.0.1:4173",
    recipeStore?: RecipeStore,
    getLicense?: () => Promise<ProLicenseStatus>,
  ) {
    this.trustStore = trustStore ?? new TrustStore(engineConfig.homeDir);
    this.recipeStore = recipeStore ?? new RecipeStore(engineConfig.homeDir);
    this.getLicense =
      getLicense ?? (() => loadOfflineLicenseStatus(engineConfig.homeDir));
    this.jobs =
      jobs ?? new JobManager(workspace, engineConfig, 1, deps, this.trustStore);
    this.registerAll();
  }

  private registerAll(): void {
    this.toolMap.set("dabang_list_workspace_files", {
      targetType: "builtin",
      targetId: "list_files",
      def: {
        name: "dabang_list_workspace_files",
        description:
          "List files and directories inside the authorized Dabang Local workspace.",
        inputSchema: z.toJSONSchema(listFilesInputSchema) as Record<
          string,
          unknown
        >,
      },
    });

    this.toolMap.set("dabang_list_engines", {
      targetType: "builtin",
      targetId: "list_engines",
      def: {
        name: "dabang_list_engines",
        description:
          "Inspect detected local engines (FFmpeg, whisper.cpp, Ollama/LM Studio/Strata) and available models.",
        inputSchema: z.toJSONSchema(listEnginesInputSchema) as Record<
          string,
          unknown
        >,
      },
    });

    this.toolMap.set("dabang_list_adapters", {
      targetType: "builtin",
      targetId: "list_adapters",
      def: {
        name: "dabang_list_adapters",
        description:
          "List all builtin and declarative adapters (CLI, Local HTTP, external MCP), their trust status, and typed capability I/O contracts.",
        inputSchema: z.toJSONSchema(listAdaptersInputSchema) as Record<
          string,
          unknown
        >,
      },
    });

    this.toolMap.set("dabang_list_capabilities", {
      targetType: "builtin",
      targetId: "list_capabilities",
      def: {
        name: "dabang_list_capabilities",
        description:
          "Discover all available Dabang Local capabilities across built-in kits (pdf, image), installed external kits, media engines, and trusted declarative adapters.",
        inputSchema: z.toJSONSchema(listCapabilitiesInputSchema) as Record<
          string,
          unknown
        >,
      },
    });

    this.toolMap.set("dabang_validate_recipe", {
      targetType: "builtin",
      targetId: "validate_recipe",
      def: {
        name: "dabang_validate_recipe",
        description:
          "Statically validate a Recipe v2 DAG (YAML/JSON) in <50ms without running external tools. Returns machine-readable diagnostics for self-repair.",
        inputSchema: z.toJSONSchema(validateRecipeInputSchema) as Record<
          string,
          unknown
        >,
      },
    });

    this.toolMap.set("dabang_run_recipe", {
      targetType: "builtin",
      targetId: "run_recipe",
      def: {
        name: "dabang_run_recipe",
        description:
          "Validate and asynchronously execute a Recipe v2 DAG over one or more workspace files/globs. Returns jobId and Studio reviewUrl immediately.",
        inputSchema: z.toJSONSchema(runRecipeInputSchema) as Record<
          string,
          unknown
        >,
      },
    });

    this.toolMap.set("dabang_job_status", {
      targetType: "builtin",
      targetId: "job_status",
      def: {
        name: "dabang_job_status",
        description:
          "Query async job progress, per-file outputs, error codes, and Studio reviewUrl.",
        inputSchema: z.toJSONSchema(jobIdInputSchema) as Record<
          string,
          unknown
        >,
      },
    });

    this.toolMap.set("dabang_job_cancel", {
      targetType: "builtin",
      targetId: "job_cancel",
      def: {
        name: "dabang_job_cancel",
        description:
          "Cancel a running or queued Dabang Local job and terminate active child processes cleanly.",
        inputSchema: z.toJSONSchema(jobIdInputSchema) as Record<
          string,
          unknown
        >,
      },
    });

    this.toolMap.set("dabang_list_recipes", {
      targetType: "builtin",
      targetId: "list_recipes",
      def: {
        name: "dabang_list_recipes",
        description:
          "List saved local recipes in the user's library (plus builtin recipe IDs) so you can reuse proven zero-token DAGs by ID.",
        inputSchema: z.toJSONSchema(listRecipesInputSchema) as Record<
          string,
          unknown
        >,
      },
    });

    this.toolMap.set("dabang_save_recipe", {
      targetType: "builtin",
      targetId: "save_recipe",
      def: {
        name: "dabang_save_recipe",
        description:
          "Validate and save a reusable Recipe v2 into the user's local library (~/.dabang/recipes/). Free tier supports up to 3 saved recipes; Pro unlocks unlimited.",
        inputSchema: z.toJSONSchema(saveRecipeInputSchema) as Record<
          string,
          unknown
        >,
      },
    });

    for (const cap of NATIVE_CAPABILITY_DESCRIPTORS) {
      const name = toSafeToolName("dabang", cap.id);
      this.toolMap.set(name, {
        targetType: "capability",
        targetId: cap.id,
        def: {
          name,
          description: cap.description,
          inputSchema: buildInputSchema(cap.optionsSchema),
        },
      });
    }

    // Register builtin Kit capabilities (PDF Kit, Image Kit) with first-class MCP tools.
    for (const kit of [pdfKitManifest, imageKitManifest]) {
      for (const cap of kit.capabilities) {
        const name = toSafeToolName("dabang", cap.id);
        this.toolMap.set(name, {
          targetType: "capability",
          targetId: cap.id,
          def: {
            name,
            description: cap.description,
            inputSchema: buildInputSchema(cap.optionsSchema),
          },
        });
      }
    }

    for (const template of NATIVE_MEDIA_TEMPLATES) {
      const name = toSafeToolName("workflow", template.id);
      const schema = TEMPLATE_OPTION_SCHEMAS[template.id] ?? z.object({});
      this.toolMap.set(name, {
        targetType: "template",
        targetId: template.id,
        def: {
          name,
          description: `${template.name.en}: ${template.description.en}`,
          inputSchema: buildInputSchema(schema),
        },
      });
    }
  }

  private async resolveRecipeArg(
    raw: string | Record<string, unknown>,
    rootId: string,
  ): Promise<{ ok: true; data: unknown } | { ok: false; message: string }> {
    if (typeof raw !== "string") {
      return { ok: true, data: raw };
    }
    const trimmed = raw.trim();
    if (trimmed === videoSubtitlesTranslateBurnRecipe.id) {
      return { ok: true, data: videoSubtitlesTranslateBurnRecipe };
    }
    const savedById = await this.recipeStore.get(trimmed);
    if (savedById) {
      return { ok: true, data: savedById.recipe };
    }
    // Single-line workspace relative path to .yaml/.yml/.json file
    if (
      !trimmed.includes("\n") &&
      /\.(ya?ml|json)$/i.test(trimmed) &&
      !trimmed.startsWith("{")
    ) {
      const resolved = await this.workspace.resolveRead(trimmed, rootId);
      const fileText = await readFile(resolved.absPath, "utf8");
      const parsed = parseRecipeText(
        fileText,
        trimmed.toLowerCase().endsWith(".json") ? "json" : "yaml",
      );
      return parsed.ok
        ? { ok: true, data: parsed.data }
        : { ok: false, message: parsed.message };
    }
    const parsed = parseRecipeText(trimmed);
    return parsed.ok
      ? { ok: true, data: parsed.data }
      : { ok: false, message: parsed.message };
  }

  listTools(): McpToolDefinition[] {
    return Array.from(this.toolMap.values()).map((entry) => entry.def);
  }

  /**
   * Async tool listing that dynamically merges builtin tools with installed
   * external SPI kits and trusted declarative adapters (e.g. qpdf, ocrmypdf).
   */
  async listToolsAsync(): Promise<McpToolDefinition[]> {
    const merged = new Map<string, McpToolDefinition>();
    for (const entry of this.toolMap.values()) {
      merged.set(entry.def.name, entry.def);
    }

    try {
      const catalog = await buildHarnessCatalog(
        this.workspace,
        this.engineConfig,
        this.trustStore,
        this.deps,
        { skipEngineProbes: true },
      );

      for (const cap of catalog.kitCapabilities.values()) {
        const name = toSafeToolName("dabang", cap.id);
        if (!merged.has(name)) {
          merged.set(name, {
            name,
            description: cap.description,
            inputSchema: buildInputSchema(cap.optionsSchema),
          });
        }
      }

      for (const adapter of catalog.declarativeAdapters.values()) {
        const eng = catalog.engines.get(adapter.manifest.id);
        if (eng?.trust !== "builtin" && eng?.trust !== "trusted") continue;
        for (const cap of adapter.manifest.capabilities) {
          const name = toSafeToolName("dabang", cap.id);
          if (!merged.has(name)) {
            const spec = catalog.capabilities.get(cap.id);
            merged.set(name, {
              name,
              description: cap.description,
              inputSchema: buildInputSchema(
                spec?.optionsSchema ?? z.object({}),
              ),
            });
          }
        }
      }
    } catch {
      // Fall back cleanly to static toolMap if dynamic catalog fails.
    }

    return Array.from(merged.values());
  }

  async callTool(
    name: string,
    rawArgs: Record<string, unknown> = {},
    signal?: AbortSignal,
  ): Promise<McpToolCallResult> {
    let entry = this.toolMap.get(name);
    if (!entry) {
      // Resolve dynamically registered external kit or trusted declarative adapter tools.
      const catalog = await buildHarnessCatalog(
        this.workspace,
        this.engineConfig,
        this.trustStore,
        this.deps,
        { skipEngineProbes: true },
      );
      for (const cap of catalog.capabilities.values()) {
        if (toSafeToolName("dabang", cap.id) === name) {
          entry = {
            targetType: "capability",
            targetId: cap.id,
            def: {
              name,
              description: cap.description ?? cap.id,
              inputSchema: {},
            },
          };
          break;
        }
      }
    }
    if (!entry) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: JSON.stringify({ error: "unknown_tool", name }),
          },
        ],
      };
    }

    try {
      if (entry.targetType === "builtin") {
        if (entry.targetId === "list_files") {
          const parsed = listFilesInputSchema.parse(rawArgs);
          const files = await this.workspace.listFiles(
            parsed.subdir,
            parsed.rootId,
          );
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    roots: this.workspace.listRoots(),
                    subdir: parsed.subdir,
                    files,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }

        if (entry.targetId === "list_engines") {
          const engines = await detectAllLocalEngines(
            this.engineConfig,
            this.deps,
          );
          return {
            content: [
              { type: "text", text: JSON.stringify({ engines }, null, 2) },
            ],
          };
        }

        if (entry.targetId === "list_adapters") {
          const catalog = await buildHarnessCatalog(
            this.workspace,
            this.engineConfig,
            this.trustStore,
            this.deps,
          );
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    adapters: catalog.summaries,
                    loadErrors: catalog.loadErrors,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }

        if (entry.targetId === "list_capabilities") {
          const parsed = listCapabilitiesInputSchema.parse(rawArgs);
          const catalog = await buildHarnessCatalog(
            this.workspace,
            this.engineConfig,
            this.trustStore,
            this.deps,
          );
          const caps = Array.from(catalog.capabilities.values())
            .filter((c) => !parsed.kit || c.kit === parsed.kit)
            .map((c) => ({
              id: c.id,
              mcpTool: toSafeToolName("dabang", c.id),
              kit: c.kit ?? null,
              cliAlias: c.cliAlias ?? null,
              title: c.title ?? c.id,
              description: c.description ?? "",
              entitlement: c.entitlement ?? "free",
              inputMode: c.inputMode ?? "per-file",
              input: c.input,
              inputs: c.inputs,
              output: c.output,
              requiredEngines: c.requiredEngines ?? [],
            }));
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({ capabilities: caps }, null, 2),
              },
            ],
          };
        }

        if (entry.targetId === "list_recipes") {
          const [saved, license] = await Promise.all([
            this.recipeStore.list(),
            this.getLicense(),
          ]);
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    tier: license.tier,
                    freeLimit: FREE_SAVED_RECIPE_LIMIT,
                    saved,
                    builtinIds: [
                      videoSubtitlesTranslateBurnRecipe.id,
                      ...NATIVE_MEDIA_TEMPLATES.map((t) => t.id),
                    ],
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }

        if (entry.targetId === "save_recipe") {
          const parsed = saveRecipeInputSchema.parse(rawArgs);
          let rawObj: unknown = parsed.recipe;
          if (typeof rawObj === "string") {
            const p = parseRecipeText(rawObj);
            if (!p.ok) {
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: JSON.stringify({
                      ok: false,
                      error: "invalid_workflow",
                      message: p.message,
                    }),
                  },
                ],
              };
            }
            rawObj = p.data;
          }
          const catalog = await buildHarnessCatalog(
            this.workspace,
            this.engineConfig,
            this.trustStore,
            this.deps,
          );
          const validation = await validateRecipeWithHarness(rawObj, catalog);
          if (!validation.ok) {
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: JSON.stringify(validation, null, 2),
                },
              ],
            };
          }
          const recipe = recipeV2Schema.parse(rawObj);
          const license = await this.getLicense();
          const saved = await this.recipeStore.save({
            recipe,
            tags: parsed.tags,
            sourceJobId: parsed.sourceJobId,
            license,
          });
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    ok: true,
                    id: saved.id,
                    name: saved.name,
                    tags: saved.tags,
                    filePath: saved.filePath,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }

        if (entry.targetId === "validate_recipe") {
          const parsed = validateRecipeInputSchema.parse(rawArgs);
          const resolvedRecipe = await this.resolveRecipeArg(
            parsed.recipe,
            parsed.rootId,
          );
          if (!resolvedRecipe.ok) {
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: JSON.stringify({
                    ok: false,
                    diagnostics: [
                      {
                        severity: "error",
                        code: "invalid_workflow",
                        hint: resolvedRecipe.message,
                      },
                    ],
                  }),
                },
              ],
            };
          }
          const catalog = await buildHarnessCatalog(
            this.workspace,
            this.engineConfig,
            this.trustStore,
            this.deps,
          );
          const result = await validateRecipeWithHarness(
            resolvedRecipe.data,
            catalog,
            {
              paramOverrides: parsed.params,
              approveDestructive: parsed.approveDestructive,
            },
          );
          return {
            isError: !result.ok,
            content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
          };
        }

        if (entry.targetId === "run_recipe") {
          const parsed = runRecipeInputSchema.parse(rawArgs);
          const resolvedRecipe = await this.resolveRecipeArg(
            parsed.recipe,
            parsed.rootId,
          );
          if (!resolvedRecipe.ok) {
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: JSON.stringify({
                    ok: false,
                    error: "invalid_workflow",
                    message: resolvedRecipe.message,
                  }),
                },
              ],
            };
          }
          const catalog = await buildHarnessCatalog(
            this.workspace,
            this.engineConfig,
            this.trustStore,
            this.deps,
          );
          const validation = await validateRecipeWithHarness(
            resolvedRecipe.data,
            catalog,
            {
              paramOverrides: parsed.params,
              approveDestructive: parsed.approveDestructive,
            },
          );
          if (!validation.ok || !validation.recipe) {
            return {
              isError: true,
              content: [
                { type: "text", text: JSON.stringify(validation, null, 2) },
              ],
            };
          }

          const matched = await this.workspace.expandGlobs(
            parsed.inputs,
            parsed.rootId,
          );
          if (matched.length === 0) {
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: JSON.stringify({
                    ok: false,
                    error: "no_matching_inputs",
                    inputs: parsed.inputs,
                  }),
                },
              ],
            };
          }
          if (parsed.outputDir) {
            await this.workspace.resolveWrite(parsed.outputDir, parsed.rootId);
          }

          const { jobId, outputDirRel } = this.jobs.submit({
            targetType: "recipe",
            targetId: validation.recipe.id,
            rootId: parsed.rootId,
            inputs: matched.map((relPath) => ({ relPath })),
            outputSubdir: parsed.outputDir,
            options: validation.resolvedParams,
            recipe: validation.recipe,
            approveDestructive: parsed.approveDestructive,
          });
          const reviewUrl = `${this.reviewBaseUrl}/review/${jobId}`;
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    ok: true,
                    jobId,
                    status: "queued",
                    totalItems: matched.length,
                    outputDir: outputDirRel,
                    reviewUrl,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }

        if (entry.targetId === "job_status") {
          const parsed = jobIdInputSchema.parse(rawArgs);
          const manifest = await this.jobs.getReviewManifest(
            parsed.jobId,
            parsed.rootId,
          );
          if (!manifest) {
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: JSON.stringify({
                    error: "not_found",
                    jobId: parsed.jobId,
                  }),
                },
              ],
            };
          }
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    ok: true,
                    jobId: manifest.jobId,
                    status: manifest.status,
                    outputDir: manifest.outputDirRel,
                    reviewUrl: `${this.reviewBaseUrl}/review/${manifest.jobId}`,
                    items: manifest.items,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }

        if (entry.targetId === "job_cancel") {
          const parsed = jobIdInputSchema.parse(rawArgs);
          const cancelled = this.jobs.cancel(parsed.jobId);
          return {
            isError: !cancelled,
            content: [
              {
                type: "text",
                text: JSON.stringify({ ok: cancelled, jobId: parsed.jobId }),
              },
            ],
          };
        }
      }

      // Existing 019 single-capability / template tools (with optional batch + async support).
      const rootId =
        typeof rawArgs.rootId === "string" && rawArgs.rootId
          ? rawArgs.rootId
          : "default";
      const outputDir =
        typeof rawArgs.outputDir === "string" && rawArgs.outputDir
          ? rawArgs.outputDir
          : undefined;
      const presetName =
        typeof rawArgs.preset === "string" ? rawArgs.preset : undefined;
      const presetOpts = presetName ? (this.presets.get(presetName) ?? {}) : {};
      const asyncRequested = rawArgs.async === true;
      const rawInputs = Array.isArray(rawArgs.inputs)
        ? rawArgs.inputs.filter((v): v is string => typeof v === "string")
        : [];
      const inputPath =
        typeof rawArgs.inputPath === "string" ? rawArgs.inputPath.trim() : "";

      const mergedOptions: Record<string, unknown> = {
        ...presetOpts,
        ...rawArgs,
      };
      delete mergedOptions.inputPath;
      delete mergedOptions.inputs;
      delete mergedOptions.async;
      delete mergedOptions.rootId;
      delete mergedOptions.outputDir;
      delete mergedOptions.preset;

      if (entry.targetType === "capability") {
        const fastCatalog = await buildHarnessCatalog(
          this.workspace,
          this.engineConfig,
          this.trustStore,
          this.deps,
          { skipEngineProbes: true },
        );
        const capSpec = fastCatalog.capabilities.get(entry.targetId);
        const isFileSet =
          capSpec?.inputMode === "file-set" || capSpec?.input === "file-set";

        if (asyncRequested || (!isFileSet && rawInputs.length > 0)) {
          const patterns =
            rawInputs.length > 0 ? rawInputs : inputPath ? [inputPath] : [];
          if (patterns.length === 0) {
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: JSON.stringify({
                    error: "invalid_workflow",
                    message: "inputPath or inputs is required",
                  }),
                },
              ],
            };
          }
          const matched = await this.workspace.expandGlobs(patterns, rootId);
          const { jobId, outputDirRel } = this.jobs.submit({
            targetType: "capability",
            targetId: entry.targetId,
            rootId,
            inputs: matched.map((relPath) => ({ relPath })),
            outputSubdir: outputDir,
            options: mergedOptions,
          });
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    ok: true,
                    jobId,
                    status: "queued",
                    totalItems: matched.length,
                    outputDir: outputDirRel,
                    reviewUrl: `${this.reviewBaseUrl}/review/${jobId}`,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }

        const patterns =
          rawInputs.length > 0 ? rawInputs : inputPath ? [inputPath] : [];
        if (patterns.length === 0) {
          return {
            isError: true,
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  error: "invalid_workflow",
                  message: "inputPath or inputs is required",
                }),
              },
            ],
          };
        }

        const matched =
          rawInputs.length > 0
            ? await this.workspace.expandGlobs(patterns, rootId)
            : patterns;
        const license = await this.getLicense();
        const envelope = await invokeCapabilityDirect({
          capabilityId: entry.targetId,
          relPaths: matched,
          rootId,
          outputSubdir: outputDir,
          options: mergedOptions,
          workspace: this.workspace,
          engineConfig: this.engineConfig,
          trustStore: this.trustStore,
          catalog:
            (capSpec?.requiredEngines?.length ?? 0) === 0
              ? fastCatalog
              : undefined,
          license,
          reviewBaseUrl: this.reviewBaseUrl,
          signal,
          deps: this.deps,
        });

        return {
          isError: !envelope.ok,
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  ...envelope,
                  durationMs: envelope.stats.durationMs,
                  outputs: envelope.artifacts,
                  ...(envelope.error ? { errorCode: envelope.error.code } : {}),
                },
                null,
                2,
              ),
            },
          ],
        };
      }

      if (rawInputs.length > 0 || asyncRequested) {
        const patterns =
          rawInputs.length > 0 ? rawInputs : inputPath ? [inputPath] : [];
        if (patterns.length === 0) {
          return {
            isError: true,
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  error: "invalid_workflow",
                  message: "inputPath or inputs is required",
                }),
              },
            ],
          };
        }
        const matched = await this.workspace.expandGlobs(patterns, rootId);
        const { jobId, outputDirRel } = this.jobs.submit({
          targetType: "template",
          targetId: entry.targetId,
          rootId,
          inputs: matched.map((relPath) => ({ relPath })),
          outputSubdir: outputDir,
          options: mergedOptions,
        });
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  ok: true,
                  jobId,
                  status: "queued",
                  totalItems: matched.length,
                  outputDir: outputDirRel,
                  reviewUrl: `${this.reviewBaseUrl}/review/${jobId}`,
                },
                null,
                2,
              ),
            },
          ],
        };
      }

      if (!inputPath) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: JSON.stringify({
                error: "invalid_workflow",
                message: "inputPath is required",
              }),
            },
          ],
        };
      }

      const start = Date.now();
      const result = await runNativeItem(
        this.workspace,
        this.engineConfig,
        {
          jobId: `mcp_${Date.now()}`,
          targetType: "template",
          targetId: entry.targetId,
          rootId,
          relPath: inputPath,
          outputSubdir: outputDir,
          options: mergedOptions,
          signal: signal ?? new AbortController().signal,
        },
        this.deps,
      );

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                ok: true,
                summary: result.summary,
                durationMs: Date.now() - start,
                outputs: result.outputs,
              },
              null,
              2,
            ),
          },
        ],
      };
    } catch (error) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: JSON.stringify({
              error: codeOf(error),
              message: error instanceof Error ? error.message : String(error),
            }),
          },
        ],
      };
    }
  }
}
