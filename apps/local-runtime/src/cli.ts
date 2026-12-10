#!/usr/bin/env bun
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  detectAllLocalEngines,
  loadLocalEngineConfig,
  terminateActiveChildren,
} from "@repo/local-engines";
import { isLoopbackHost, parseCliArgs } from "./config";
import { loadPresetsMap, McpRegistryBridge } from "./mcp/registry-bridge";
import { DabangMcpServer } from "./mcp/server";
import { runMcpStdio } from "./mcp/stdio";
import { createLocalRuntimeApp, RUNTIME_VERSION } from "./server/app";
import { WorkspaceGuard } from "./security/workspace-guard";

const HELP_TEXT = `
Dabang Local Runtime v${RUNTIME_VERSION}

Usage:
  dabang-local serve [--dir <path>] [--host 127.0.0.1] [--port 4173] [--auth-token <token>] [--presets <file>]
  dabang-local mcp   [--dir <path>] [--presets <file>]
  dabang-local doctor [--json]

Security:
  - Default bind is 127.0.0.1 with an ephemeral per-session token.
  - Non-loopback hosts (e.g. --host 0.0.0.0) require --auth-token or DABANG_AUTH_TOKEN.
  - Only files inside explicit --dir roots are accessible.
`.trim();

function defaultStudioDistDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, "../../studio/dist");
}

async function main(): Promise<void> {
  const cfg = parseCliArgs(process.argv.slice(2));
  if (cfg.command === "help") {
    console.log(HELP_TEXT);
    return;
  }

  const engineConfig = await loadLocalEngineConfig();

  if (cfg.command === "doctor") {
    const engines = await detectAllLocalEngines(engineConfig);
    if (cfg.json) {
      console.log(
        JSON.stringify(
          {
            version: RUNTIME_VERSION,
            homeDir: engineConfig.homeDir,
            engines,
          },
          null,
          2,
        ),
      );
      return;
    }
    console.log(`Dabang Local Runtime v${RUNTIME_VERSION}`);
    console.log(`Home: ${engineConfig.homeDir}`);
    for (const eng of engines) {
      const icon = eng.available ? "OK" : "MISSING";
      const detail = eng.available
        ? `${eng.source}${eng.version ? ` (${eng.version})` : ""}${eng.endpoint ? ` @ ${eng.endpoint}` : ""}${eng.models?.length ? ` · ${eng.models.length} model(s)` : ""}`
        : (eng.installHint ?? eng.errorCode ?? "unavailable");
      console.log(`  [${icon}] ${eng.id}: ${detail}`);
    }
    return;
  }

  const workspace = await WorkspaceGuard.create(cfg.dirs);
  const presets = await loadPresetsMap(cfg.presetsPath);

  if (cfg.command === "mcp") {
    const bridge = new McpRegistryBridge(workspace, engineConfig, presets);
    const server = new DabangMcpServer(bridge, {
      name: "dabang-local",
      version: RUNTIME_VERSION,
    });
    process.stderr.write(
      `[dabang-local] MCP stdio server ready (${workspace.listRoots().length} workspace root(s))\n`,
    );
    await runMcpStdio(server);
    return;
  }

  // serve mode
  const bundle = createLocalRuntimeApp({
    workspace,
    engineConfig,
    host: cfg.host,
    port: cfg.port,
    authToken: cfg.authToken,
    allowAnyHost: !isLoopbackHost(cfg.host),
    concurrency: cfg.concurrency,
    studioDistDir: cfg.studioDistDir ?? defaultStudioDistDir(),
    presets,
  });

  const engines = await detectAllLocalEngines(engineConfig);
  const server = Bun.serve({
    hostname: cfg.host,
    port: cfg.port,
    fetch: bundle.app.fetch,
  });

  const shutdown = () => {
    bundle.downloads.cancelAll();
    terminateActiveChildren();
    void server.stop(true);
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  const displayHost = cfg.host === "0.0.0.0" ? "127.0.0.1" : cfg.host;
  const url = `http://${displayHost}:${server.port}/?token=${bundle.token}`;

  console.log(
    `\nDabang Local Runtime v${RUNTIME_VERSION} listening on ${cfg.host}:${server.port}`,
  );
  console.log(`Open Studio: ${url}`);
  console.log(`Session Token: ${bundle.token}`);
  console.log(`MCP HTTP endpoint: http://${displayHost}:${server.port}/mcp`);
  console.log(
    `Authorized workspace roots: ${workspace
      .listRoots()
      .map((r) => `${r.id}=${r.label}`)
      .join(", ")}`,
  );
  for (const eng of engines) {
    console.log(
      `  engine ${eng.id}: ${eng.available ? "ready" : "missing"}${eng.models?.length ? ` (${eng.models.length} models)` : ""}`,
    );
  }
}

if (import.meta.main) {
  main().catch((err) => {
    process.stderr.write(
      `[dabang-local] ${err instanceof Error ? err.message : String(err)}\n`,
    );
    process.exit(2);
  });
}
