import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import {
  NATIVE_CAPABILITY_DESCRIPTORS,
  detectAllLocalEngines,
  installWhisperModel,
  listAvailableWhisperCatalog,
  type LocalEngineConfig,
} from "@repo/local-engines";
import { ALL_WORKFLOW_TEMPLATES, codeOf } from "@repo/workflow-core";
import { JobManager } from "../jobs/manager";
import type { NativeRunnerDeps } from "../jobs/runner";
import {
  loadOfflineLicenseStatus,
  type PublicJwk,
} from "../license/offline-verify";
import { McpRegistryBridge } from "../mcp/registry-bridge";
import { DabangMcpServer } from "../mcp/server";
import {
  createAllowedHosts,
  createSecurityMiddleware,
  generateSessionToken,
} from "../security/auth";
import { guessMime, type WorkspaceGuard } from "../security/workspace-guard";

export const RUNTIME_VERSION = "0.1.0";

const createJobBodySchema = z.object({
  targetType: z.enum(["template", "capability"]).default("template"),
  targetId: z.string().min(1),
  rootId: z.string().default("default"),
  inputs: z
    .array(z.object({ relPath: z.string().min(1) }))
    .min(1)
    .max(500),
  outputSubdir: z.string().optional(),
  options: z.record(z.string(), z.unknown()).optional(),
});

const installEngineBodySchema = z.object({
  assetId: z.string().min(1),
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
  deps?: NativeRunnerDeps;
};

export type LocalRuntimeAppBundle = {
  app: Hono;
  token: string;
  jobs: JobManager;
  mcpServer: DabangMcpServer;
};

const STATIC_MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
};

function injectLocalRuntimeMeta(html: string): string {
  const tag = `<meta name="dabang-runtime" content="local">`;
  if (html.includes('name="dabang-runtime"')) return html;
  return html.replace("</head>", `  ${tag}\n</head>`);
}

export function createLocalRuntimeApp(
  options: CreateLocalRuntimeAppOptions,
): LocalRuntimeAppBundle {
  const app = new Hono();
  const token = options.authToken || generateSessionToken();
  const allowedHosts = createAllowedHosts(options.host, options.port);
  const jobs = new JobManager(
    options.workspace,
    options.engineConfig,
    options.concurrency ?? 1,
    options.deps,
  );
  const bridge = new McpRegistryBridge(
    options.workspace,
    options.engineConfig,
    options.presets,
    options.deps,
  );
  const mcpServer = new DabangMcpServer(bridge, {
    name: "dabang-local",
    version: RUNTIME_VERSION,
  });

  const apiAuth = createSecurityMiddleware(
    { token, allowedHosts },
    { allowAnyHost: options.allowAnyHost, allowQueryTokenForGetSse: true },
  );
  const mcpAuth = createSecurityMiddleware(
    { token, allowedHosts },
    { allowAnyHost: options.allowAnyHost, allowQueryTokenForGetSse: false },
  );

  app.use("/api/v1/*", apiAuth);
  app.use("/mcp", mcpAuth);

  app.get("/api/v1/runtime/info", async (c) => {
    const license = await loadOfflineLicenseStatus(
      options.engineConfig.homeDir,
      options.proPublicKeys,
    );
    return c.json({
      version: RUNTIME_VERSION,
      mode: "native-local",
      roots: options.workspace.listRoots(),
      license,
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
      const data = await readFile(resolved.absPath);
      return new Response(data, {
        status: 200,
        headers: {
          "content-type": guessMime(resolved.absPath),
          "content-disposition": `attachment; filename="${path.basename(resolved.absPath)}"`,
        },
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
    const engines = await detectAllLocalEngines(
      options.engineConfig,
      options.deps,
    );
    return c.json({
      engines,
      whisperCatalog: listAvailableWhisperCatalog(),
    });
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

    return streamSSE(c, async (stream) => {
      const controller = new AbortController();
      stream.onAbort(() => controller.abort());
      try {
        const installedPath = await installWhisperModel(
          options.engineConfig,
          parsed.data.assetId,
          {
            signal: controller.signal,
            fetchImpl: options.deps?.whisper?.fetchImpl,
            onProgress: (progress) => {
              void stream.writeSSE({
                event: "progress",
                data: JSON.stringify(progress),
              });
            },
          },
        );
        await stream.writeSSE({
          event: "done",
          data: JSON.stringify({
            ok: true,
            assetId: parsed.data.assetId,
            filename: path.basename(installedPath),
          }),
        });
      } catch (error) {
        await stream.writeSSE({
          event: "error",
          data: JSON.stringify({ error: codeOf(error) }),
        });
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
      if (parsed.data.outputSubdir) {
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

    const { jobId } = jobs.submit(parsed.data);
    return c.json({ jobId }, 202);
  });

  app.get("/api/v1/jobs/:id/events", (c) => {
    const jobId = c.req.param("id");
    const job = jobs.get(jobId);
    if (!job) return c.json({ error: "not_found" }, 404);

    return streamSSE(c, async (stream) => {
      let writeChain = Promise.resolve();
      await new Promise<void>((resolve) => {
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          resolve();
        };
        const unsubscribe = jobs.subscribe(jobId, (event) => {
          writeChain = writeChain.then(() =>
            stream.writeSSE({
              event: event.type,
              data: JSON.stringify(event),
            }),
          );
          if (event.type === "job-done") {
            unsubscribe?.();
            void writeChain.finally(finish);
          }
        });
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

      try {
        const indexHtml = injectLocalRuntimeMeta(
          await readFile(path.join(distRoot, "index.html"), "utf8"),
        );
        return c.html(indexHtml);
      } catch {
        return c.text(
          "Dabang Local Runtime is running. Build apps/studio (`bun studio:build`) to serve Studio UI.",
          200,
        );
      }
    });
  }

  return { app, token, jobs, mcpServer };
}
