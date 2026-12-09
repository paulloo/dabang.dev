import { readFile } from "node:fs/promises";
import { z } from "zod";
import {
  NATIVE_CAPABILITY_DESCRIPTORS,
  detectAllLocalEngines,
  extractAudioOptionsSchema,
  summarizeTranscriptOptionsSchema,
  translateSubtitlesOptionsSchema,
  whisperTranscribeOptionsSchema,
  type LocalEngineConfig,
} from "@repo/local-engines";
import { NATIVE_MEDIA_TEMPLATES, codeOf } from "@repo/workflow-core";
import { runNativeItem, type NativeRunnerDeps } from "../jobs/runner";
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
      .describe(
        "Relative path to the input file inside the authorized workspace.",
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

  constructor(
    private readonly workspace: WorkspaceGuard,
    private readonly engineConfig: LocalEngineConfig,
    private readonly presets: ReadonlyMap<
      string,
      Record<string, unknown>
    > = new Map(),
    private readonly deps: NativeRunnerDeps = {},
  ) {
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
          "Inspect detected local engines (FFmpeg, whisper.cpp, Ollama/LM Studio) and available models.",
        inputSchema: z.toJSONSchema(listEnginesInputSchema) as Record<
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

  listTools(): McpToolDefinition[] {
    return Array.from(this.toolMap.values()).map((entry) => entry.def);
  }

  async callTool(
    name: string,
    rawArgs: Record<string, unknown> = {},
    signal?: AbortSignal,
  ): Promise<McpToolCallResult> {
    const entry = this.toolMap.get(name);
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

      const inputPath = rawArgs.inputPath;
      if (typeof inputPath !== "string" || inputPath.trim().length === 0) {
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

      const mergedOptions: Record<string, unknown> = {
        ...presetOpts,
        ...rawArgs,
      };
      delete mergedOptions.inputPath;
      delete mergedOptions.rootId;
      delete mergedOptions.outputDir;
      delete mergedOptions.preset;

      const start = Date.now();
      const result = await runNativeItem(
        this.workspace,
        this.engineConfig,
        {
          jobId: `mcp_${Date.now()}`,
          targetType: entry.targetType,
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
