import { createReadStream } from "node:fs";
import {
  appendFile,
  mkdir,
  readdir,
  readFile,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import {
  NATIVE_CAPABILITY_DESCRIPTORS,
  adviseHardwareProfile,
  detectAllLocalEngines,
  detectLocalLlmProviders,
  detectOllamaCompat,
  isAllowlistedLlmEndpoint,
  listAvailableWhisperCatalog,
  type LocalEngineConfig,
} from "@repo/local-engines";
import {
  ALL_WORKFLOW_TEMPLATES,
  codeOf,
  normalizeWorkflowToRecipe,
  recipeV2Schema,
  videoSubtitlesTranslateBurnRecipe,
  type JobProgressEvent,
  type RecipeV2,
} from "@repo/workflow-core";
import {
  parseRecipeText,
  stringifyRecipeYaml,
} from "@repo/workflow-core/recipe-yaml";
import { AutomationEngine } from "../automation/engine";
import { automationRuleInputSchema } from "../automation/schema";
import { EngineDownloadManager } from "../engines/download-manager";
import {
  buildHarnessCatalog,
  invokeCapabilityDirect,
  validateRecipeWithHarness,
  type HarnessDeps,
} from "../harness/registry";
import { JobManager, type JobManagerDeps } from "../jobs/manager";
import { isPathAssociatedWithJob } from "../jobs/manifest";
import {
  FREE_SAVED_RECIPE_LIMIT,
  clearOfflineLicense,
  loadOfflineLicenseStatus,
  saveOfflineLicenseToken,
  type PublicJwk,
} from "../license/offline-verify";
import { McpRegistryBridge } from "../mcp/registry-bridge";
import { DabangMcpServer } from "../mcp/server";
import { RecipeStore } from "../recipes/store";
import {
  createAllowedHosts,
  createSecurityMiddleware,
  generateSessionToken,
} from "../security/auth";
import { TrustStore } from "../security/trust-store";
import { guessMime, type WorkspaceGuard } from "../security/workspace-guard";
import { defaultSkillSourceDir } from "../skill-installer";

export const RUNTIME_VERSION = "0.2.0";

const createJobBodySchema = z.object({
  targetType: z.enum(["template", "capability", "recipe"]).default("template"),
  targetId: z.string().min(1),
  rootId: z.string().default("default"),
  inputs: z
    .array(z.object({ relPath: z.string().min(1) }))
    .min(1)
    .max(500),
  outputSubdir: z.string().optional(),
  options: z.record(z.string(), z.unknown()).optional(),
  recipe: z.unknown().optional(),
  approveDestructive: z.boolean().optional(),
});

const validateRecipeBodySchema = z.object({
  recipe: z.union([z.string().min(1), z.record(z.string(), z.unknown())]),
  params: z.record(z.string(), z.unknown()).optional(),
  approveDestructive: z.boolean().optional(),
});

const updateArtifactBodySchema = z.object({
  relPath: z.string().min(1),
  content: z.string(),
});

const rerunItemBodySchema = z.object({
  overrideOptions: z.record(z.string(), z.unknown()).optional(),
  fromStepId: z.string().min(1).optional(),
});

const installEngineBodySchema = z.object({
  assetId: z.string().min(1),
});

const saveLicenseBodySchema = z.object({
  token: z.string().min(1),
});

const localFeedbackSchema = z.object({
  category: z.enum(["template_request", "bug", "idea"]),
  message: z.string().trim().min(5).max(500),
  page: z
    .string()
    .trim()
    .refine((value) => value.startsWith("/"), {
      message: "page must start with /",
    })
    .transform((value) => value.split(/[?#]/, 1)[0] ?? "/")
    .pipe(z.string().min(1).max(120)),
  locale: z.enum(["en", "zh"]).default("en"),
  contact: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
});

const MAX_LOCAL_FEEDBACK_BYTES = 4096;

const saveRecipeBodySchema = z.object({
  recipe: z.union([z.string().min(1), z.record(z.string(), z.unknown())]),
  tags: z.array(z.string().min(1).max(32)).max(16).optional(),
  sourceJobId: z.string().min(1).optional(),
});

const exportRecipesBodySchema = z.object({
  ids: z.array(z.string().min(1)).optional(),
});

const importRecipesBodySchema = z.object({
  pack: z.unknown(),
  strategy: z.enum(["skip", "overwrite"]).default("skip"),
});

const llmChatBodySchema = z.object({
  model: z.string().min(1),
  endpoint: z.string().url().optional(),
  temperature: z.number().min(0).max(2).default(0.7),
  maxTokens: z.number().int().min(1).max(32768).default(2048),
  messages: z
    .array(
      z.object({
        role: z.enum(["system", "user", "assistant"]),
        content: z.string(),
      }),
    )
    .min(1),
});

export type CreateLocalRuntimeAppOptions = {
  workspace: WorkspaceGuard;
  engineConfig: LocalEngineConfig;
  host: string;
  port: number;
  authToken?: string;
  allowAnyHost?: boolean;
  concurrency?: number;
  studioDistDir?: string;
  presets?: ReadonlyMap<string, Record<string, unknown>>;
  proPublicKeys?: readonly PublicJwk[];
  proExpectedMode?: "test" | "prod";
  deps?: JobManagerDeps & HarnessDeps;
  trustStore?: TrustStore;
  recipeStore?: RecipeStore;
};

export type LocalRuntimeAppBundle = {
  app: Hono;
  token: string;
  jobs: JobManager;
  downloads: EngineDownloadManager;
  mcpServer: DabangMcpServer;
  trustStore: TrustStore;
  recipeStore: RecipeStore;
  automations: AutomationEngine;
};

const STATIC_MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".manifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

const STATIC_ASSET_EXT_RE =
  /\.(?:js|mjs|css|wasm|svg|png|jpe?g|webp|ico|woff2?|ttf|pfb|bcmap|map|json|manifest)$/i;

function injectLocalRuntimeMeta(html: string): string {
  const tag = `<meta name="dabang-runtime" content="local">`;
  if (html.includes('name="dabang-runtime"')) return html;
  return html.replace("</head>", `  ${tag}\n</head>`);
}

export function downloadContentDisposition(filename: string): string {
  const fallback =
    Array.from(filename)
      .filter((char) => {
        const code = char.charCodeAt(0);
        return code >= 32 && code < 127 && char !== '"' && char !== "\\";
      })
      .join("") || "download";
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

// MIME types a browser would execute or render as an active document.
const ACTIVE_CONTENT_MIME_RE =
  /^(?:text\/html|application\/xhtml\+xml|image\/svg\+xml|text\/xml|application\/xml|application\/javascript|text\/javascript)/i;

/**
 * Streams a workspace file (no whole-file buffering) with HTTP Range support for
 * `<video>`/`<audio>` scrubbing. Untrusted active content (HTML/SVG/XML) is
 * served sandboxed so it can never run script in the runtime origin and read
 * the session token.
 */
export async function serveLocalFile(
  request: Request,
  absPath: string,
  options: { download: boolean },
): Promise<Response> {
  const info = await stat(absPath);
  if (!info.isFile()) throw new Error("not_a_file");
  const mime = guessMime(absPath);
  const headers = new Headers({
    "content-type": mime,
    "x-content-type-options": "nosniff",
    "accept-ranges": "bytes",
    "cache-control": "private, no-store",
    "cross-origin-resource-policy": "same-origin",
  });
  if (ACTIVE_CONTENT_MIME_RE.test(mime)) {
    headers.set("content-security-policy", "sandbox; default-src 'none'");
    headers.set(
      "content-disposition",
      downloadContentDisposition(path.basename(absPath)),
    );
  } else if (options.download) {
    headers.set(
      "content-disposition",
      downloadContentDisposition(path.basename(absPath)),
    );
  }

  const total = info.size;
  const rangeHeader = request.headers.get("range");
  const match = rangeHeader
    ? /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim())
    : null;
  if (match && total > 0 && (match[1] || match[2])) {
    let start: number;
    let end: number;
    if (!match[1]) {
      const suffix = Number(match[2]);
      start = Math.max(0, total - suffix);
      end = total - 1;
    } else {
      start = Number(match[1]);
      end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
    }
    if (!Number.isFinite(start) || start >= total || start > end) {
      headers.set("content-range", `bytes */${total}`);
      return new Response(null, { status: 416, headers });
    }
    headers.set("content-range", `bytes ${start}-${end}/${total}`);
    headers.set("content-length", String(end - start + 1));
    const body = Readable.toWeb(
      createReadStream(absPath, { start, end }),
    ) as unknown as ReadableStream<Uint8Array>;
    return new Response(body, { status: 206, headers });
  }

  headers.set("content-length", String(total));
  if (request.method === "HEAD" || total === 0) {
    return new Response(null, { status: 200, headers });
  }
  const body = Readable.toWeb(
    createReadStream(absPath),
  ) as unknown as ReadableStream<Uint8Array>;
  return new Response(body, { status: 200, headers });
}

export function createLocalRuntimeApp(
  options: CreateLocalRuntimeAppOptions,
): LocalRuntimeAppBundle {
  const app = new Hono();
  const token = options.authToken || generateSessionToken();
  const allowedHosts = createAllowedHosts(options.host, options.port);
  const trustStore =
    options.trustStore ?? new TrustStore(options.engineConfig.homeDir);
  const jobs = new JobManager(
    options.workspace,
    options.engineConfig,
    options.concurrency ?? 1,
    options.deps,
    trustStore,
  );
  const downloads = new EngineDownloadManager(options.engineConfig, {
    fetchImpl: options.deps?.whisper?.fetchImpl,
  });
  const displayHost = options.host === "0.0.0.0" ? "127.0.0.1" : options.host;
  const reviewBaseUrl = `http://${displayHost}:${options.port}`;
  const recipeStore =
    options.recipeStore ?? new RecipeStore(options.engineConfig.homeDir);
  const getLicense = () =>
    loadOfflineLicenseStatus(
      options.engineConfig.homeDir,
      options.proPublicKeys,
      options.proExpectedMode,
    );
  const automations = new AutomationEngine({
    homeDir: options.engineConfig.homeDir,
    workspace: options.workspace,
    engineConfig: options.engineConfig,
    trustStore,
    recipeStore,
    jobs,
    getLicense,
    getReviewBaseUrl: () => reviewBaseUrl,
    harnessDeps: options.deps,
  });
  const bridge = new McpRegistryBridge(
    options.workspace,
    options.engineConfig,
    options.presets,
    options.deps,
    jobs,
    trustStore,
    reviewBaseUrl,
    recipeStore,
    getLicense,
  );
  const mcpServer = new DabangMcpServer(bridge, {
    name: "dabang",
    version: RUNTIME_VERSION,
  });

  const apiAuth = createSecurityMiddleware(
    { token, allowedHosts },
    {
      allowAnyHost: options.allowAnyHost,
      allowQueryTokenForGetSse: true,
      // `<img src>`, `<a href>` and `EventSource` cannot send headers, so only
      // read-only file and SSE endpoints accept `?token=`; everything else
      // (all mutations) requires an `Authorization: Bearer` header.
      queryTokenPathPattern:
        /^\/api\/v1\/(?:jobs\/[^/]+\/(?:artifact|events)|workspace\/download|[a-z-]+(?:\/[a-z-]+)?\/events)$/,
    },
  );
  const mcpAuth = createSecurityMiddleware(
    { token, allowedHosts },
    { allowAnyHost: options.allowAnyHost, allowQueryTokenForGetSse: false },
  );

  app.use("/api/v1/*", apiAuth);
  app.use("/api/feedback", mcpAuth);
  app.use("/mcp", mcpAuth);

  // Local-first feedback capture: saves structured JSONL into ~/.dabang/feedback.jsonl
  // with zero outbound network requests (Trust Before Growth).
  app.post("/api/feedback", async (c) => {
    const raw = await c.req.text();
    if (
      !raw.trim() ||
      new TextEncoder().encode(raw).byteLength > MAX_LOCAL_FEEDBACK_BYTES
    ) {
      return c.json({ error: "invalid_request" }, 400);
    }
    let json: unknown;
    try {
      json = JSON.parse(raw) as unknown;
    } catch {
      return c.json({ error: "invalid_request" }, 400);
    }
    const parsed = localFeedbackSchema.safeParse(json);
    if (!parsed.success) {
      return c.json({ error: "invalid_request" }, 400);
    }
    const feedbackPath = path.join(
      options.engineConfig.homeDir,
      "feedback.jsonl",
    );
    await mkdir(options.engineConfig.homeDir, { recursive: true });
    const entry = {
      timestamp: new Date().toISOString(),
      version: RUNTIME_VERSION,
      ...parsed.data,
    };
    await appendFile(feedbackPath, `${JSON.stringify(entry)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
    return c.json({
      ok: true,
      mode: "local",
      savedPath: feedbackPath,
    });
  });

  // Zero-telemetry local no-op endpoints so Studio SPA telemetry / client error
  // reporters never emit 404 console noise when hosted by Local Runtime.
  app.post("/e", (c) => c.body(null, 204));
  app.post("/api/client-logs", (c) => c.body(null, 204));

  app.get("/api/v1/runtime/info", async (c) => {
    const license = await getLicense();
    return c.json({
      version: RUNTIME_VERSION,
      mode: "native-local",
      roots: options.workspace.listRoots(),
      license,
      freeSavedRecipeLimit: FREE_SAVED_RECIPE_LIMIT,
      capabilities: NATIVE_CAPABILITY_DESCRIPTORS.map((cap) => ({
        id: cap.id,
        title: cap.title,
        runtime: cap.runtime,
        requiredEngines: cap.requiredEngines,
      })),
      templates: ALL_WORKFLOW_TEMPLATES.map((t) => ({
        id: t.id,
        runtime: t.runtime ?? "any",
        requiredEngines: t.requiredEngines ?? [],
      })),
      whisperCatalog: listAvailableWhisperCatalog(),
    });
  });

  app.get("/api/v1/workspace/files", async (c) => {
    const rootId = c.req.query("root") || "default";
    const subdir = c.req.query("subdir") || "";
    try {
      const files = await options.workspace.listFiles(subdir, rootId);
      return c.json({
        rootId,
        subdir,
        roots: options.workspace.listRoots(),
        files,
      });
    } catch (error) {
      const code = codeOf(error);
      return c.json(
        { error: code },
        code === "path_outside_workspace" ? 403 : 400,
      );
    }
  });

  app.get("/api/v1/workspace/download", async (c) => {
    const rootId = c.req.query("root") || "default";
    const relPath = c.req.query("path") || "";
    try {
      const resolved = await options.workspace.resolveRead(relPath, rootId);
      return await serveLocalFile(c.req.raw, resolved.absPath, {
        download: true,
      });
    } catch (error) {
      const code = codeOf(error);
      return c.json(
        { error: code },
        code === "path_outside_workspace" ? 403 : 404,
      );
    }
  });

  app.get("/api/v1/engines", async (c) => {
    const [engines, llmProviders] = await Promise.all([
      detectAllLocalEngines(options.engineConfig, options.deps),
      detectLocalLlmProviders(options.engineConfig, options.deps?.ollama),
    ]);
    const hardware = adviseHardwareProfile({ engines });
    return c.json({
      engines,
      llmProviders,
      hardware,
      whisperCatalog: listAvailableWhisperCatalog(),
      activeDownloads: downloads.list(),
    });
  });

  app.get("/api/v1/adapters", async (c) => {
    const catalog = await buildHarnessCatalog(
      options.workspace,
      options.engineConfig,
      trustStore,
      options.deps,
    );
    return c.json({
      adapters: catalog.summaries,
      loadErrors: catalog.loadErrors,
    });
  });

  app.post("/api/v1/capabilities/:id/run", async (c) => {
    let capabilityId: string;
    try {
      capabilityId = decodeURIComponent(c.req.param("id"));
    } catch {
      return c.json({ ok: false, error: "invalid_request" }, 400);
    }
    const body = await c.req.json().catch(() => null);
    const parsed = z
      .object({
        rootId: z.string().default("default"),
        inputs: z.array(z.string().min(1)).min(1).max(500),
        outputSubdir: z.string().optional(),
        options: z.record(z.string(), z.unknown()).optional(),
      })
      .safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          ok: false,
          error: "invalid_options",
          details: parsed.error.issues.map((i) => i.message),
        },
        400,
      );
    }
    const matched = await options.workspace.expandGlobs(
      parsed.data.inputs,
      parsed.data.rootId,
    );
    const license = await getLicense();
    const envelope = await invokeCapabilityDirect({
      capabilityId,
      relPaths: matched,
      rootId: parsed.data.rootId,
      outputSubdir: parsed.data.outputSubdir,
      options: parsed.data.options,
      workspace: options.workspace,
      engineConfig: options.engineConfig,
      trustStore,
      license,
      reviewBaseUrl,
      deps: options.deps,
    });
    const statusCode = envelope.ok
      ? 200
      : envelope.error?.code === "license_required" ||
          envelope.error?.code === "pro_required"
        ? 402
        : envelope.error?.code === "adapter_untrusted" ||
            envelope.error?.code === "adapter_hash_mismatch" ||
            envelope.error?.code === "path_outside_workspace"
          ? 403
          : envelope.error?.code === "engine_missing"
            ? 503
            : envelope.exitCode === 2
              ? 400
              : 500;
    return c.json(envelope, statusCode);
  });

  app.post("/api/v1/adapters/:id/trust", async (c) => {
    let adapterId: string;
    try {
      adapterId = decodeURIComponent(c.req.param("id"));
    } catch {
      return c.json({ error: "invalid_request" }, 400);
    }
    const catalog = await buildHarnessCatalog(
      options.workspace,
      options.engineConfig,
      trustStore,
      options.deps,
    );
    const found = catalog.declarativeAdapters.get(adapterId);
    if (!found) {
      return c.json({ error: "not_found" }, 404);
    }
    const entry = await trustStore.trust(found);
    return c.json({ ok: true, trusted: entry });
  });

  app.post("/api/v1/recipes/validate", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = validateRecipeBodySchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ ok: false, error: "invalid_workflow" }, 400);
    }
    let data: unknown = parsed.data.recipe;
    if (typeof data === "string") {
      const p = parseRecipeText(data);
      if (!p.ok) {
        return c.json(
          {
            ok: false,
            diagnostics: [
              { severity: "error", code: "invalid_workflow", hint: p.message },
            ],
          },
          400,
        );
      }
      data = p.data;
    }
    const catalog = await buildHarnessCatalog(
      options.workspace,
      options.engineConfig,
      trustStore,
      options.deps,
    );
    const result = await validateRecipeWithHarness(data, catalog, {
      paramOverrides: parsed.data.params,
      approveDestructive: parsed.data.approveDestructive,
    });
    return c.json(result, result.ok ? 200 : 422);
  });

  // --- Spec 021: Offline ES256 Pro License Sync ---
  app.get("/api/v1/license", async (c) => {
    const license = await getLicense();
    return c.json({
      license,
      freeSavedRecipeLimit: FREE_SAVED_RECIPE_LIMIT,
    });
  });

  app.post("/api/v1/license", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = saveLicenseBodySchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ ok: false, error: "invalid_token" }, 400);
    }
    const saved = await saveOfflineLicenseToken(
      options.engineConfig.homeDir,
      parsed.data.token,
      options.proPublicKeys,
      options.proExpectedMode,
    );
    if (!saved.ok) {
      return c.json(
        { ok: false, error: saved.code },
        saved.code === "verifier_unconfigured" ? 503 : 400,
      );
    }
    await automations.reload();
    return c.json({ ok: true, license: saved.status });
  });

  app.delete("/api/v1/license", async (c) => {
    await clearOfflineLicense(options.engineConfig.homeDir);
    await automations.reload();
    return c.json({ ok: true, license: { tier: "free" as const } });
  });

  // --- Spec 021: Saved Recipe Library & Portable Pack v1 ---
  type BuiltinRecipeEntry = {
    id: string;
    name: string;
    description?: string;
    stepCount: number;
    recipe: RecipeV2;
  };
  let cachedBuiltinsPromise: Promise<BuiltinRecipeEntry[]> | null = null;
  const listBuiltinRecipes = (): Promise<BuiltinRecipeEntry[]> => {
    if (!cachedBuiltinsPromise) {
      cachedBuiltinsPromise = (async () => {
        const seen = new Set<string>();
        const out: BuiltinRecipeEntry[] = [];
        const pushUnique = (entry: BuiltinRecipeEntry) => {
          if (seen.has(entry.id)) return;
          seen.add(entry.id);
          out.push(entry);
        };

        pushUnique({
          id: videoSubtitlesTranslateBurnRecipe.id,
          name: videoSubtitlesTranslateBurnRecipe.name,
          description: videoSubtitlesTranslateBurnRecipe.description,
          stepCount: videoSubtitlesTranslateBurnRecipe.steps.length,
          recipe: videoSubtitlesTranslateBurnRecipe,
        });

        // Only expose native-local workflow templates in Local Runtime's Recipe
        // Library; browser-only templates (e.g. amazon-main) rely on Web Worker
        // capabilities (`image.decode`, `image.fit`, ...) that aren't registered
        // as native adapters.
        for (const tpl of ALL_WORKFLOW_TEMPLATES) {
          if (tpl.runtime !== "native-only") continue;
          const normalized = normalizeWorkflowToRecipe(tpl.workflow, {
            inputKind: "file-ref",
            accept: tpl.acceptedExtensions,
            description: tpl.description.en,
          });
          pushUnique({
            id: tpl.id,
            name: tpl.name.en,
            description: tpl.description.en,
            stepCount: normalized.steps.length,
            recipe: normalized,
          });
        }

        // Also surface bundled starter recipes from skills/dabang/examples/.
        const examplesDir = path.join(defaultSkillSourceDir(), "examples");
        try {
          const files = (await readdir(examplesDir))
            .filter((f) => /\.recipe\.ya?ml$/i.test(f))
            .sort();
          for (const file of files) {
            const raw = await readFile(path.join(examplesDir, file), "utf8");
            const parsedText = parseRecipeText(raw, "yaml");
            if (!parsedText.ok) continue;
            const parsedRecipe = recipeV2Schema.safeParse(parsedText.data);
            if (!parsedRecipe.success) continue;
            const r = parsedRecipe.data;
            pushUnique({
              id: r.id,
              name: r.name,
              description: r.description,
              stepCount: r.steps.length,
              recipe: r,
            });
          }
        } catch {
          // Optional bundled starter recipes directory may not exist in minimal test envs.
        }

        return out;
      })();
    }
    return cachedBuiltinsPromise;
  };

  app.get("/api/v1/recipes", async (c) => {
    const [saved, builtins, license] = await Promise.all([
      recipeStore.list(),
      listBuiltinRecipes(),
      getLicense(),
    ]);
    return c.json({
      saved,
      builtins: builtins.map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
        stepCount: item.stepCount,
      })),
      freeLimit: FREE_SAVED_RECIPE_LIMIT,
      license,
    });
  });

  app.post("/api/v1/recipes/export", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const parsed = exportRecipesBodySchema.safeParse(body);
    if (!parsed.success) return c.json({ error: "invalid_workflow" }, 400);
    try {
      const license = await getLicense();
      const pack = await recipeStore.exportPack({
        ids: parsed.data.ids,
        license,
      });
      return c.json({ ok: true, pack });
    } catch (error) {
      const code = codeOf(error);
      return c.json({ error: code }, code === "pro_required" ? 402 : 400);
    }
  });

  app.post("/api/v1/recipes/import", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = importRecipesBodySchema.safeParse(body);
    if (!parsed.success) return c.json({ error: "invalid_workflow" }, 400);
    try {
      const license = await getLicense();
      const catalog = await buildHarnessCatalog(
        options.workspace,
        options.engineConfig,
        trustStore,
        options.deps,
      );
      const result = await recipeStore.importPack({
        pack: parsed.data.pack,
        strategy: parsed.data.strategy,
        license,
        validate: (recipe) => validateRecipeWithHarness(recipe, catalog),
      });
      return c.json({ ok: true, ...result });
    } catch (error) {
      const code = codeOf(error);
      return c.json({ error: code }, code === "pro_required" ? 402 : 400);
    }
  });

  app.get("/api/v1/recipes/:id", async (c) => {
    const id = c.req.param("id");
    const saved = await recipeStore.get(id);
    if (saved) {
      return c.json({ source: "saved" as const, ...saved });
    }
    const builtin = (await listBuiltinRecipes()).find((b) => b.id === id);
    if (builtin) {
      return c.json({
        source: "builtin" as const,
        id: builtin.id,
        name: builtin.name,
        description: builtin.description,
        tags: ["builtin"],
        stepCount: builtin.stepCount,
        recipe: builtin.recipe,
        yaml: stringifyRecipeYaml(builtin.recipe),
      });
    }
    return c.json({ error: "not_found" }, 404);
  });

  app.post("/api/v1/recipes", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = saveRecipeBodySchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "invalid_workflow" }, 400);
    }
    let data: unknown = parsed.data.recipe;
    if (typeof data === "string") {
      const p = parseRecipeText(data);
      if (!p.ok) {
        return c.json(
          {
            error: "invalid_workflow",
            diagnostics: [
              { severity: "error", code: "invalid_workflow", hint: p.message },
            ],
          },
          400,
        );
      }
      data = p.data;
    }

    const catalog = await buildHarnessCatalog(
      options.workspace,
      options.engineConfig,
      trustStore,
      options.deps,
    );
    const validation = await validateRecipeWithHarness(data, catalog);
    if (!validation.ok) {
      return c.json(
        { error: "invalid_workflow", diagnostics: validation.diagnostics },
        422,
      );
    }

    try {
      const recipe = recipeV2Schema.parse(data);
      const license = await getLicense();
      const saved = await recipeStore.save({
        recipe,
        tags: parsed.data.tags,
        sourceJobId: parsed.data.sourceJobId,
        license,
      });
      return c.json({ ok: true, recipe: saved }, 201);
    } catch (error) {
      const code = codeOf(error);
      return c.json(
        { error: code },
        code === "recipe_limit_reached" || code === "pro_required" ? 402 : 400,
      );
    }
  });

  app.delete("/api/v1/recipes/:id", async (c) => {
    const removed = await recipeStore.delete(c.req.param("id"));
    return c.json({ ok: removed }, removed ? 200 : 404);
  });

  // --- Spec 021: Watch Folder & Cron Automations ---
  app.get("/api/v1/automations", async (c) => {
    const [rules, history, license] = await Promise.all([
      automations.store.list(),
      automations.ledger.getHistory(),
      getLicense(),
    ]);
    return c.json({ rules, history, license });
  });

  app.get("/api/v1/automations/events", (c) => {
    return streamSSE(c, async (stream) => {
      let writeChain = Promise.resolve();
      await new Promise<void>((resolve) => {
        const unsubscribe = automations.subscribe((event) => {
          writeChain = writeChain.then(() =>
            stream.writeSSE({
              event: event.type,
              data: JSON.stringify(event),
            }),
          );
        });
        stream.onAbort(() => {
          unsubscribe();
          void writeChain.finally(() => resolve());
        });
      });
    });
  });

  app.post("/api/v1/automations/dry-run", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = automationRuleInputSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: "invalid_workflow" }, 400);
    try {
      const preview = await automations.dryRun({
        id: parsed.data.id ?? "",
        recipeId: parsed.data.recipeId,
        params: parsed.data.params,
        trigger: parsed.data.trigger,
      });
      return c.json({ ok: true, preview });
    } catch (error) {
      const code = codeOf(error);
      return c.json(
        { error: code },
        code === "path_outside_workspace" ? 403 : 400,
      );
    }
  });

  app.post("/api/v1/automations", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = automationRuleInputSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: "invalid_workflow" }, 400);
    try {
      const rule = await automations.createOrUpdateRule(parsed.data);
      return c.json({ ok: true, rule }, 201);
    } catch (error) {
      const code = codeOf(error);
      const status =
        code === "pro_required"
          ? 402
          : code === "path_outside_workspace"
            ? 403
            : 400;
      return c.json({ error: code }, status);
    }
  });

  app.put("/api/v1/automations/:id", async (c) => {
    const id = c.req.param("id");
    const body = await c.req.json().catch(() => null);
    const parsed = automationRuleInputSchema.safeParse({
      ...(typeof body === "object" && body !== null ? body : {}),
      id,
    });
    if (!parsed.success) return c.json({ error: "invalid_workflow" }, 400);
    try {
      const rule = await automations.createOrUpdateRule(parsed.data);
      return c.json({ ok: true, rule });
    } catch (error) {
      const code = codeOf(error);
      const status =
        code === "pro_required"
          ? 402
          : code === "path_outside_workspace"
            ? 403
            : 400;
      return c.json({ error: code }, status);
    }
  });

  app.delete("/api/v1/automations/:id", async (c) => {
    const removed = await automations.deleteRule(c.req.param("id"));
    return c.json({ ok: removed }, removed ? 200 : 404);
  });

  app.post("/api/v1/automations/:id/dry-run", async (c) => {
    const rule = await automations.store.get(c.req.param("id"));
    if (!rule) return c.json({ error: "not_found" }, 404);
    try {
      const preview = await automations.dryRun(rule);
      return c.json({ ok: true, preview });
    } catch (error) {
      const code = codeOf(error);
      return c.json(
        { error: code },
        code === "path_outside_workspace" ? 403 : 400,
      );
    }
  });

  app.post("/api/v1/automations/:id/trigger", async (c) => {
    const rule = await automations.store.get(c.req.param("id"));
    if (!rule) return c.json({ error: "not_found" }, 404);
    try {
      const record = await automations.runRulePass(rule.id, "manual", {
        skipCooldown: true,
        skipSettle: true,
      });
      return c.json({ ok: true, record });
    } catch (error) {
      const code = codeOf(error);
      return c.json({ error: code }, code === "pro_required" ? 402 : 400);
    }
  });

  app.get("/api/v1/engines/downloads/events", (c) => {
    return streamSSE(c, async (stream) => {
      let writeChain = Promise.resolve();
      await new Promise<void>((resolve) => {
        const unsubscribe = downloads.subscribe((snapshot) => {
          writeChain = writeChain.then(() =>
            stream.writeSSE({
              event: "download",
              data: JSON.stringify(snapshot),
            }),
          );
        });
        stream.onAbort(() => {
          unsubscribe();
          void writeChain.finally(() => resolve());
        });
      });
    });
  });

  app.post("/api/v1/engines/downloads/:assetId/cancel", (c) => {
    const cancelled = downloads.cancel(c.req.param("assetId"));
    return c.json({ ok: cancelled }, cancelled ? 200 : 404);
  });

  app.post("/api/v1/engines/:id/install", async (c) => {
    const engineId = c.req.param("id");
    if (engineId !== "whisper-cpp") {
      return c.json({ error: "unsupported_runtime" }, 400);
    }
    const body = await c.req.json().catch(() => null);
    const parsed = installEngineBodySchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "invalid_workflow" }, 400);
    }

    const download = downloads.start("whisper-cpp", parsed.data.assetId);
    return c.json({ ok: true, download }, 202);
  });

  app.post("/api/v1/llm/chat", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = llmChatBodySchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "invalid_workflow" }, 400);
    }

    const fetchFn = options.deps?.ollama?.fetchImpl ?? fetch;
    let endpoint = parsed.data.endpoint?.replace(/\/+$/, "");
    if (!endpoint) {
      const detected = await detectOllamaCompat(
        options.engineConfig,
        options.deps?.ollama,
      );
      if (!detected.available || !detected.endpoint) {
        return c.json({ error: "ollama_unreachable" }, 503);
      }
      endpoint = detected.endpoint;
    }

    if (!isAllowlistedLlmEndpoint(endpoint, options.engineConfig)) {
      return c.json({ error: "host_not_allowed" }, 403);
    }

    const upstreamController = new AbortController();
    const upstream = await fetchFn(`${endpoint}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      redirect: "error",
      signal: upstreamController.signal,
      body: JSON.stringify({
        model: parsed.data.model,
        messages: parsed.data.messages,
        temperature: parsed.data.temperature,
        max_tokens: parsed.data.maxTokens,
        stream: true,
      }),
    }).catch(() => null);

    if (!upstream || !upstream.ok || !upstream.body) {
      return c.json({ error: "ollama_unreachable" }, 502);
    }

    return streamSSE(c, async (stream) => {
      stream.onAbort(() => upstreamController.abort());
      const reader = upstream.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (payload === "[DONE]") {
              await stream.writeSSE({
                event: "done",
                data: JSON.stringify({ done: true }),
              });
              return;
            }
            try {
              const chunk = JSON.parse(payload) as {
                choices?: {
                  delta?: { content?: string; reasoning_content?: string };
                }[];
              };
              const delta = chunk.choices?.[0]?.delta?.content ?? "";
              const reasoning =
                chunk.choices?.[0]?.delta?.reasoning_content ?? "";
              if (delta || reasoning) {
                await stream.writeSSE({
                  event: "delta",
                  data: JSON.stringify({ delta, reasoning }),
                });
              }
            } catch {
              // Ignore non-JSON keepalive fragments.
            }
          }
        }
        await stream.writeSSE({
          event: "done",
          data: JSON.stringify({ done: true }),
        });
      } catch {
        // Stream closed by client.
      }
    });
  });

  app.post("/api/v1/jobs", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = createJobBodySchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "invalid_workflow" }, 400);
    }

    // Fail fast on out-of-workspace inputs before enqueueing.
    try {
      for (const item of parsed.data.inputs) {
        await options.workspace.resolveRead(item.relPath, parsed.data.rootId);
      }
      if (parsed.data.outputSubdir !== undefined) {
        const trimmed = parsed.data.outputSubdir
          .replaceAll("\\", "/")
          .replace(/^\.\/+/, "")
          .replace(/\/+$/, "");
        // Writing straight into the workspace root would let review edits
        // overwrite arbitrary user files.
        if (!trimmed || trimmed === ".") {
          return c.json({ error: "path_outside_workspace" }, 403);
        }
        await options.workspace.resolveWrite(
          parsed.data.outputSubdir,
          parsed.data.rootId,
        );
      }
    } catch (error) {
      const code = codeOf(error);
      return c.json(
        { error: code },
        code === "path_outside_workspace" ? 403 : 400,
      );
    }

    let resolvedRecipe = parsed.data.recipe as RecipeV2 | undefined;
    if (parsed.data.targetType === "recipe" && !resolvedRecipe) {
      const found = await automations.resolveRecipeById(parsed.data.targetId);
      if (!found) {
        return c.json({ error: "invalid_workflow" }, 404);
      }
      resolvedRecipe = found;
    }

    const { jobId, outputDirRel } = jobs.submit({
      targetType: parsed.data.targetType,
      targetId: parsed.data.targetId,
      rootId: parsed.data.rootId,
      inputs: parsed.data.inputs,
      outputSubdir: parsed.data.outputSubdir,
      options: parsed.data.options,
      recipe: resolvedRecipe,
      approveDestructive: parsed.data.approveDestructive,
    });
    return c.json(
      {
        jobId,
        outputDir: outputDirRel,
        reviewUrl: `${reviewBaseUrl}/review/${jobId}`,
      },
      202,
    );
  });

  app.get("/api/v1/jobs/:id/review", async (c) => {
    const jobId = c.req.param("id");
    const rootId = c.req.query("root") || "default";
    const manifest = await jobs.getReviewManifest(jobId, rootId);
    if (!manifest) return c.json({ error: "not_found" }, 404);
    return c.json({ manifest });
  });

  app.get("/api/v1/jobs/:id/artifact", async (c) => {
    const jobId = c.req.param("id");
    const rootId = c.req.query("root") || "default";
    const relPath = c.req.query("path") || "";
    const manifest = await jobs.getReviewManifest(jobId, rootId);
    if (!manifest) return c.json({ error: "not_found" }, 404);
    const assoc = isPathAssociatedWithJob(manifest, relPath);
    if (!assoc.allowed) {
      return c.json({ error: "path_outside_workspace" }, 403);
    }
    try {
      const resolved = await options.workspace.resolveRead(
        relPath,
        manifest.rootId,
      );
      return await serveLocalFile(c.req.raw, resolved.absPath, {
        download: false,
      });
    } catch (error) {
      const code = codeOf(error);
      return c.json(
        { error: code },
        code === "path_outside_workspace" ? 403 : 404,
      );
    }
  });

  app.put("/api/v1/jobs/:id/items/:itemId/artifact", async (c) => {
    const jobId = c.req.param("id");
    const itemId = c.req.param("itemId");
    const body = await c.req.json().catch(() => null);
    const parsed = updateArtifactBodySchema.safeParse(body);
    if (!parsed.success) return c.json({ error: "invalid_workflow" }, 400);

    const manifest = await jobs.getReviewManifest(jobId);
    if (!manifest) return c.json({ error: "not_found" }, 404);
    if (!manifest.items.some((i) => i.itemId === itemId)) {
      return c.json({ error: "not_found" }, 404);
    }
    const assoc = isPathAssociatedWithJob(manifest, parsed.data.relPath);
    if (!assoc.allowed || !assoc.writable) {
      // Strictly forbid writing back to original source inputs!
      return c.json({ error: "approval_required" }, 403);
    }
    try {
      const resolved = await options.workspace.resolveWrite(
        parsed.data.relPath,
        manifest.rootId,
      );
      await writeFile(resolved.absPath, parsed.data.content, "utf8");
      const info = await stat(resolved.absPath);
      return c.json({ ok: true, relPath: resolved.relPath, size: info.size });
    } catch (error) {
      const code = codeOf(error);
      return c.json(
        { error: code },
        code === "path_outside_workspace" ? 403 : 400,
      );
    }
  });

  app.post("/api/v1/jobs/:id/items/:itemId/rerun", async (c) => {
    const jobId = c.req.param("id");
    const itemId = c.req.param("itemId");
    const body = await c.req.json().catch(() => ({}));
    const parsed = rerunItemBodySchema.safeParse(body);
    if (!parsed.success) return c.json({ error: "invalid_workflow" }, 400);
    try {
      const item = await jobs.rerunItem({
        jobId,
        itemId,
        overrideOptions: parsed.data.overrideOptions,
        fromStepId: parsed.data.fromStepId,
      });
      return c.json({ ok: true, item });
    } catch (error) {
      const code = codeOf(error);
      return c.json({ error: code }, code === "invalid_workflow" ? 404 : 400);
    }
  });

  app.get("/api/v1/jobs/:id/events", (c) => {
    const jobId = c.req.param("id");
    const job = jobs.get(jobId);
    if (!job) return c.json({ error: "not_found" }, 404);

    return streamSSE(c, async (stream) => {
      let writeChain = Promise.resolve();
      await new Promise<void>((resolve) => {
        let finished = false;
        // Declared before subscribe(): finished jobs replay `job-done`
        // synchronously inside subscribe(), before it returns.
        let unsubscribe: (() => void) | null = null;
        let pendingUnsubscribe = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          resolve();
        };
        const enqueue = (event: JobProgressEvent) => {
          writeChain = writeChain
            .then(() =>
              stream.writeSSE({
                event: event.type,
                data: JSON.stringify(event),
              }),
            )
            .catch(() => {
              // Client disconnected; stop streaming.
              finish();
            });
        };
        unsubscribe = jobs.subscribe(jobId, (event) => {
          enqueue(event);
          if (event.type === "job-done") {
            if (unsubscribe) unsubscribe();
            else pendingUnsubscribe = true;
            void writeChain.finally(finish);
          }
        });
        if (pendingUnsubscribe) unsubscribe?.();
        stream.onAbort(() => {
          unsubscribe?.();
          finish();
        });
      });
    });
  });

  app.post("/api/v1/jobs/:id/cancel", (c) => {
    const ok = jobs.cancel(c.req.param("id"));
    return ok ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404);
  });

  // Streamable HTTP MCP endpoint
  app.post("/mcp", async (c) => {
    const body = await c.req.json().catch(() => null);
    const response = await mcpServer.handleMessage(body);
    if (!response) return c.body(null, 202);
    return c.json(response);
  });

  // Static Studio SPA host (when studioDistDir is provided)
  if (options.studioDistDir) {
    const distRoot = path.resolve(options.studioDistDir);
    app.get("*", async (c) => {
      const reqPath = c.req.path === "/" ? "/index.html" : c.req.path;
      const safeRel = reqPath.replace(/^\/+/, "");
      const candidate = path.resolve(distRoot, safeRel);
      const isInside =
        candidate === distRoot ||
        candidate.startsWith(`${distRoot}${path.sep}`);

      if (isInside) {
        try {
          const info = await stat(candidate);
          if (info.isFile()) {
            const ext = path.extname(candidate).toLowerCase();
            if (ext === ".html") {
              const html = injectLocalRuntimeMeta(
                await readFile(candidate, "utf8"),
              );
              return c.html(html);
            }
            const bytes = await readFile(candidate);
            return new Response(bytes, {
              status: 200,
              headers: {
                "content-type": STATIC_MIME[ext] ?? "application/octet-stream",
              },
            });
          }
        } catch {
          // Fall through to SPA index.html.
        }
      }

      if (
        reqPath.startsWith("/_studio/") ||
        reqPath.startsWith("/assets/") ||
        STATIC_ASSET_EXT_RE.test(reqPath)
      ) {
        return c.text("Not found", 404);
      }

      try {
        const indexHtml = injectLocalRuntimeMeta(
          await readFile(path.join(distRoot, "index.html"), "utf8"),
        );
        return c.html(indexHtml);
      } catch {
        return c.text(
          "Dabang Local Runtime is running (API: /api/v1/runtime/info, MCP: POST /mcp). Pass --studio-dist <dir> or build apps/studio (`bun studio:build`) to host Studio UI.",
          200,
        );
      }
    });
  }

  return {
    app,
    token,
    jobs,
    downloads,
    mcpServer,
    trustStore,
    recipeStore,
    automations,
  };
}
