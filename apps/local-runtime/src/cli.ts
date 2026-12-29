#!/usr/bin/env bun
import { existsSync, realpathSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serve as serveNode } from "@hono/node-server";
import {
  adviseHardwareProfile,
  detectAllLocalEngines,
  detectLocalLlmProviders,
  loadLocalEngineConfig,
  terminateActiveChildren,
} from "@repo/local-engines";
import {
  ALL_WORKFLOW_TEMPLATES,
  codeOf,
  createErrorEnvelope,
  normalizeWorkflowToRecipe,
  recipeV2Schema,
  videoSubtitlesTranslateBurnRecipe,
  type RecipeV2,
} from "@repo/workflow-core";
import { parseRecipeText } from "@repo/workflow-core/recipe-yaml";
import { AutomationEngine } from "./automation/engine";
import { isLoopbackHost, parseCliArgs } from "./config";
import {
  installKitFromSource,
  listInstalledKitSummaries,
  removeInstalledKit,
} from "./harness/kit-manager";
import {
  buildHarnessCatalog,
  findCapabilityByCliAlias,
  invokeCapabilityDirect,
  validateRecipeWithHarness,
} from "./harness/registry";
import { JobManager } from "./jobs/manager";
import {
  FREE_SAVED_RECIPE_LIMIT,
  clearOfflineLicense,
  licenseFilePath,
  loadOfflineLicenseStatus,
  saveOfflineLicenseToken,
} from "./license/offline-verify";
import { loadPresetsMap, McpRegistryBridge } from "./mcp/registry-bridge";
import { DabangMcpServer } from "./mcp/server";
import { runMcpStdio } from "./mcp/stdio";
import { RecipeStore } from "./recipes/store";
import { TrustStore } from "./security/trust-store";
import { WorkspaceGuard } from "./security/workspace-guard";
import { createLocalRuntimeApp, RUNTIME_VERSION } from "./server/app";
import {
  getDabangSkillStatus,
  installDabangSkill,
  uninstallDabangSkill,
  type SkillAgentId,
} from "./skill-installer";

const HELP_TEXT = `
Dabang Local Runtime v${RUNTIME_VERSION} — The Local Execution Engine for AI Agents

Usage:
  dabang exec        <capability-id> --dir <path> --input <glob> [--opt k=v] [--out <relDir>] [--json]
  dabang pdf         <info|merge|split|extract-text|strip-metadata> --dir <path> --input <glob> [--<opt> <val>] [--json]
  dabang image       <strip-exif|optimize> --dir <path> --input <glob> [--<opt> <val>] [--json]
  dabang kit         [list|install|remove] [<path-or-url|kit-id>] [--sha256 <hex>] [--json]
  dabang serve       [--dir <path>] [--host 127.0.0.1] [--port 4173] [--auth-token <token>] [--presets <file>]
  dabang mcp         [--dir <path>] [--presets <file>]
  dabang doctor      [--json]
  dabang adapters    [list] [--dir <path>] [--json]
  dabang trust       <adapter-id-or-path> [--dir <path>] [--revoke] [--list] [--json]
  dabang skill       [status|install|uninstall] [--agent detected|all|agents|claude|codex|cursor] [--target <dir>] [--json]
  dabang license     [status|import|clear] [--token <es256-jws>] [--json]
  dabang recipes     [list|show|save|delete|export|import] [id|file] [--tag <t>] [--file <pack.json>] [--json]
  dabang watch       <recipe> --dir <path> [--subdir <rel>] [--input <glob>] [--dry-run] [--json]
  dabang automations [list|dry-run|enable|disable|delete] [id] [--dir <path>] [--json]
  dabang validate    <recipe.yaml|template-id|saved-id> [--dir <path>] [--param k=v] [--approve-destructive] [--json]
  dabang plan        <recipe.yaml|template-id> --dir <path> [--input <glob>] [--param k=v] [--json]
  dabang run         <recipe.yaml|template-id> --dir <path> [--input <glob>] [--out <relDir>] [--param k=v] [--approve-destructive] [--json]

Exit Codes:
  0 = success | 1 = execution failed | 2 = invalid args/recipe | 3 = missing engine | 4 = trust/approval/license required

Security:
  - Default bind is 127.0.0.1 with an ephemeral per-session token.
  - Non-loopback hosts (e.g. --host 0.0.0.0) require --auth-token or DABANG_AUTH_TOKEN.
  - Only files inside explicit --dir roots are accessible.
  - Non-builtin declarative adapters require explicit SHA-256 pinned approval via \`dabang trust\`.
`.trim();

function defaultStudioDistDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const packaged = path.resolve(here, "../assets/studio");
  if (existsSync(path.join(packaged, "index.html"))) {
    return packaged;
  }
  return path.resolve(here, "../../studio/dist");
}

async function startHttpServer(options: {
  hostname: string;
  port: number;
  fetch: (req: Request) => Response | Promise<Response>;
}): Promise<{ port: number; stop: () => void }> {
  if (typeof Bun !== "undefined" && typeof Bun.serve === "function") {
    const server = Bun.serve({
      hostname: options.hostname,
      port: options.port,
      fetch: options.fetch,
    });
    return {
      port: server.port ?? options.port,
      stop: () => {
        void server.stop(true);
      },
    };
  }
  return await new Promise<{ port: number; stop: () => void }>(
    (resolve, reject) => {
      const server = serveNode(
        {
          fetch: options.fetch,
          hostname: options.hostname,
          port: options.port,
        },
        (info) => {
          resolve({
            port: info.port,
            stop: () => {
              server.close();
            },
          });
        },
      );
      server.once("error", reject);
    },
  );
}

function isMainModule(): boolean {
  if ((import.meta as { main?: boolean }).main === true) return true;
  const argv1 = process.argv[1];
  if (!argv1) return false;
  try {
    return realpathSync(argv1) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(argv1) === path.resolve(fileURLToPath(import.meta.url));
  }
}

async function resolveRecipeInput(
  target: string,
  recipeStore?: RecipeStore,
): Promise<
  { ok: true; data: unknown; label: string } | { ok: false; message: string }
> {
  if (target === videoSubtitlesTranslateBurnRecipe.id) {
    return {
      ok: true,
      data: videoSubtitlesTranslateBurnRecipe,
      label: target,
    };
  }
  if (recipeStore) {
    const saved = await recipeStore.get(target);
    if (saved) {
      return { ok: true, data: saved.recipe, label: saved.id };
    }
  }
  const tpl = ALL_WORKFLOW_TEMPLATES.find((t) => t.id === target);
  if (tpl) {
    const normalized: RecipeV2 = normalizeWorkflowToRecipe(tpl.workflow, {
      inputKind: tpl.runtime === "native-only" ? "file-ref" : "bytes",
      accept: tpl.acceptedExtensions,
      description: tpl.description.en,
    });
    return { ok: true, data: normalized, label: tpl.id };
  }

  try {
    const raw = await readFile(path.resolve(target), "utf8");
    const ext = path.extname(target).toLowerCase();
    const parsed = parseRecipeText(raw, ext === ".json" ? "json" : "yaml");
    if (!parsed.ok) {
      return { ok: false, message: parsed.message };
    }
    return { ok: true, data: parsed.data, label: target };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

async function main(): Promise<void> {
  const cfg = parseCliArgs(process.argv.slice(2));
  if (cfg.command === "help") {
    console.log(HELP_TEXT);
    return;
  }

  const engineConfig = await loadLocalEngineConfig();
  const trustStore = new TrustStore(engineConfig.homeDir);
  const recipeStore = new RecipeStore(engineConfig.homeDir);

  if (cfg.command === "kit") {
    const action = cfg.positional[0] ?? "list";
    if (action === "list") {
      const res = await listInstalledKitSummaries(engineConfig.homeDir);
      if (cfg.json) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        for (const k of res.kits) {
          console.log(
            `  [${k.source.toUpperCase()}] ${k.id} v${k.version} (${k.license}) — ${k.capabilities.length} capability(ies)`,
          );
          for (const cap of k.capabilities) {
            console.log(`      - ${cap.id} [${cap.entitlement}]`);
          }
        }
        for (const err of res.errors) {
          console.error(`  [ERROR] ${err.source}: ${err.message}`);
        }
      }
      return;
    }
    if (action === "install") {
      const source = cfg.positional[1];
      if (!source) {
        throw new Error(
          "Usage: dabang kit install <local-dir|bundle.mjs|https-url> [--sha256 <hex>] [--json]",
        );
      }
      let authToken: string | undefined;
      try {
        const rawLic = JSON.parse(
          await readFile(licenseFilePath(engineConfig.homeDir), "utf8"),
        ) as { token?: string };
        if (typeof rawLic.token === "string") authToken = rawLic.token;
      } catch {
        // Optional license token for authenticated remote kit downloads.
      }
      const meta = await installKitFromSource({
        homeDir: engineConfig.homeDir,
        source,
        expectedSha256: cfg.sha256,
        authToken,
      });
      if (cfg.json) {
        console.log(JSON.stringify({ ok: true, kit: meta }, null, 2));
      } else {
        console.log(
          `Installed kit '${meta.id}' v${meta.version} (${meta.capabilities.length} capabilities, sha256=${meta.sha256.slice(0, 12)}...).`,
        );
      }
      return;
    }
    if (action === "remove" || action === "uninstall") {
      const kitId = cfg.positional[1];
      if (!kitId) {
        throw new Error("Usage: dabang kit remove <kit-id>");
      }
      const removed = await removeInstalledKit(engineConfig.homeDir, kitId);
      if (cfg.json) {
        console.log(JSON.stringify({ ok: removed, id: kitId }, null, 2));
      } else {
        console.log(
          removed
            ? `Removed kit '${kitId}'.`
            : `User kit '${kitId}' was not installed.`,
        );
      }
      return;
    }
    throw new Error(
      `Unknown kit action "${action}". Expected one of: list, install, remove.`,
    );
  }

  if (cfg.command === "license") {
    const action = cfg.positional[0] ?? "status";
    if (action === "status") {
      const license = await loadOfflineLicenseStatus(engineConfig.homeDir);
      if (cfg.json) {
        console.log(
          JSON.stringify(
            { license, freeSavedRecipeLimit: FREE_SAVED_RECIPE_LIMIT },
            null,
            2,
          ),
        );
      } else {
        console.log(
          license.tier === "pro"
            ? `License: PRO (${license.mode ?? "prod"}, edition=${license.edition ?? "bundle"}, entitlements=[${(license.entitlements ?? []).join(", ")}], instance=${license.instanceId ?? "-"}, key=${license.maskedKey ?? "-"})`
            : `License: FREE (up to ${FREE_SAVED_RECIPE_LIMIT} saved recipes; unlimited external recipes)`,
        );
      }
      return;
    }
    if (action === "import") {
      const rawToken = cfg.token ?? cfg.positional[1];
      if (!rawToken) throw new Error("Missing --token <es256-jws>.");
      const res = await saveOfflineLicenseToken(engineConfig.homeDir, rawToken);
      if (!res.ok) {
        throw new Error(`License import failed: ${res.code}`);
      }
      if (cfg.json) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        console.log(
          `Pro license verified offline and saved (${res.status.maskedKey}).`,
        );
      }
      return;
    }
    if (action === "clear") {
      await clearOfflineLicense(engineConfig.homeDir);
      if (cfg.json) {
        console.log(JSON.stringify({ ok: true, tier: "free" }, null, 2));
      } else {
        console.log("Cleared local Pro license.");
      }
      return;
    }
    throw new Error(
      `Unknown license action "${action}". Expected status, import, or clear.`,
    );
  }

  if (cfg.command === "recipes") {
    const action = cfg.positional[0] ?? "list";
    const license = await loadOfflineLicenseStatus(engineConfig.homeDir);
    if (action === "list") {
      const saved = await recipeStore.list();
      if (cfg.json) {
        console.log(
          JSON.stringify(
            {
              dir: recipeStore.dir,
              tier: license.tier,
              freeLimit: FREE_SAVED_RECIPE_LIMIT,
              saved,
            },
            null,
            2,
          ),
        );
      } else if (saved.length === 0) {
        console.log(`No saved recipes yet in ${recipeStore.dir}.`);
      } else {
        for (const r of saved) {
          const tags = r.tags.length > 0 ? ` [${r.tags.join(", ")}]` : "";
          console.log(`  ${r.id} — ${r.name} (${r.stepCount} steps)${tags}`);
        }
      }
      return;
    }
    if (action === "show") {
      const id = cfg.positional[1];
      if (!id) throw new Error("Usage: dabang recipes show <id>");
      const detail = await recipeStore.get(id);
      if (!detail) throw new Error(`Saved recipe '${id}' not found.`);
      console.log(cfg.json ? JSON.stringify(detail, null, 2) : detail.yaml);
      return;
    }
    if (action === "save") {
      const target = cfg.positional[1];
      if (!target) {
        throw new Error("Usage: dabang recipes save <recipe.yaml>");
      }
      const loaded = await resolveRecipeInput(target, recipeStore);
      if (!loaded.ok) throw new Error(loaded.message);
      const recipe = recipeV2Schema.parse(loaded.data);
      const saved = await recipeStore.save({
        recipe,
        tags: cfg.tags,
        license,
      });
      console.log(
        cfg.json
          ? JSON.stringify({ ok: true, recipe: saved }, null, 2)
          : `Saved recipe '${saved.id}' -> ${saved.filePath}`,
      );
      return;
    }
    if (action === "delete") {
      const id = cfg.positional[1];
      if (!id) throw new Error("Usage: dabang recipes delete <id>");
      const ok = await recipeStore.delete(id);
      console.log(
        cfg.json
          ? JSON.stringify({ ok, id }, null, 2)
          : ok
            ? `Deleted saved recipe '${id}'.`
            : `Saved recipe '${id}' not found.`,
      );
      return;
    }
    if (action === "export") {
      const pack = await recipeStore.exportPack({ license });
      const outFile = cfg.file ?? cfg.positional[1];
      if (outFile) {
        await writeFile(outFile, JSON.stringify(pack, null, 2) + "\n", "utf8");
        console.log(
          cfg.json
            ? JSON.stringify(
                { ok: true, file: outFile, count: pack.recipes.length },
                null,
                2,
              )
            : `Exported ${pack.recipes.length} recipe(s) to ${outFile}`,
        );
      } else {
        console.log(JSON.stringify(pack, null, 2));
      }
      return;
    }
    if (action === "import") {
      const inFile = cfg.file ?? cfg.positional[1];
      if (!inFile) {
        throw new Error("Usage: dabang recipes import <pack.json>");
      }
      const raw = JSON.parse(await readFile(inFile, "utf8")) as unknown;
      const res = await recipeStore.importPack({
        pack: raw,
        strategy: cfg.strategy ?? "skip",
        license,
      });
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    throw new Error(`Unknown recipes action "${action}".`);
  }

  if (cfg.command === "skill") {
    const action = cfg.positional[0] ?? "status";
    if (action === "status") {
      const status = await getDabangSkillStatus({ targetDir: cfg.targetDir });
      if (cfg.json) {
        console.log(JSON.stringify(status, null, 2));
        return;
      }
      console.log(`Dabang Local Skill source: ${status.sourceDir}`);
      for (const t of status.targets) {
        const badge = t.installed
          ? t.upToDate
            ? "INSTALLED (up-to-date)"
            : "INSTALLED (outdated)"
          : t.agentHomeExists
            ? "NOT INSTALLED"
            : "ABSENT";
        console.log(`  [${badge}] ${t.label} -> ${t.skillDir}`);
      }
      return;
    }

    if (action === "install") {
      const res = await installDabangSkill({
        agent: cfg.agent as SkillAgentId | "all" | "detected" | undefined,
        targetDir: cfg.targetDir,
        version: RUNTIME_VERSION,
      });
      if (cfg.json) {
        console.log(JSON.stringify(res, null, 2));
        return;
      }
      for (const spec of res.installed) {
        console.log(`  [INSTALLED] ${spec.label} -> ${spec.skillDir}`);
      }
      for (const skip of res.skipped) {
        console.log(`  [SKIPPED]   ${skip.agent}: ${skip.reason}`);
      }
      return;
    }

    if (action === "uninstall") {
      const res = await uninstallDabangSkill({
        agent: cfg.agent as SkillAgentId | "all" | undefined,
        targetDir: cfg.targetDir,
      });
      if (cfg.json) {
        console.log(JSON.stringify(res, null, 2));
        return;
      }
      for (const spec of res.removed) {
        console.log(`  [REMOVED]   ${spec.label} -> ${spec.skillDir}`);
      }
      if (res.removed.length === 0) {
        console.log("No installed dabang skill found in target paths.");
      }
      return;
    }

    throw new Error(
      `Unknown skill action "${action}". Expected one of: status, install, uninstall.`,
    );
  }

  if (cfg.command === "doctor") {
    const [engines, llmProviders] = await Promise.all([
      detectAllLocalEngines(engineConfig),
      detectLocalLlmProviders(engineConfig),
    ]);
    const hardware = adviseHardwareProfile({ engines });
    if (cfg.json) {
      console.log(
        JSON.stringify(
          {
            version: RUNTIME_VERSION,
            homeDir: engineConfig.homeDir,
            hardware,
            llmProviders,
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
    console.log(
      `Hardware: ${hardware.platform}/${hardware.arch} · ${hardware.totalMemoryGb} GB RAM · ${hardware.accelerator.toUpperCase()}`,
    );
    console.log(
      `Recommended: Whisper=${hardware.recommendedWhisperModel} · LLM=${hardware.recommendedLlmTier}`,
    );
    for (const eng of engines) {
      const icon = eng.available ? "OK" : "MISSING";
      const detail = eng.available
        ? `${eng.source}${eng.version ? ` (${eng.version})` : ""}${eng.endpoint ? ` @ ${eng.endpoint}` : ""}${eng.models?.length ? ` · ${eng.models.length} model(s)` : ""}`
        : (eng.installHint ?? eng.errorCode ?? "unavailable");
      console.log(`  [${icon}] ${eng.id}: ${detail}`);
    }
    return;
  }

  if (cfg.command === "trust") {
    await trustStore.load();
    if (cfg.list || cfg.positional.length === 0) {
      const list = trustStore.list();
      if (cfg.json) {
        console.log(JSON.stringify({ trusted: list }, null, 2));
      } else if (list.length === 0) {
        console.log("No non-builtin adapters trusted yet.");
      } else {
        for (const item of list) {
          console.log(
            `  [TRUSTED] ${item.id} (${item.transport}) sha256=${item.sha256.slice(0, 12)}...`,
          );
        }
      }
      return;
    }

    const target = cfg.positional[0]!;
    if (cfg.revoke) {
      const removed = await trustStore.revoke(target);
      if (cfg.json) {
        console.log(JSON.stringify({ revoked: removed, id: target }, null, 2));
      } else {
        console.log(
          removed
            ? `Revoked trust for adapter '${target}'.`
            : `Adapter '${target}' was not in the trust store.`,
        );
      }
      return;
    }

    const wsDirs = cfg.dirs.length > 0 ? cfg.dirs : [process.cwd()];
    const ws = await WorkspaceGuard.create(wsDirs);
    const catalog = await buildHarnessCatalog(ws, engineConfig, trustStore);
    const resolvedTargetPath = path.resolve(target);
    const found =
      catalog.declarativeAdapters.get(target) ??
      Array.from(catalog.declarativeAdapters.values()).find(
        (a) => path.resolve(a.filePath) === resolvedTargetPath,
      );
    if (!found) {
      throw new Error(
        `Adapter '${target}' not found in builtin, workspace (.dabang/adapters), or ~/.dabang/adapters.`,
      );
    }
    const entry = await trustStore.trust(found);
    if (cfg.json) {
      console.log(JSON.stringify({ trusted: entry }, null, 2));
    } else {
      console.log(`Trusted adapter '${entry.id}' (${entry.transport})`);
      console.log(`  File:        ${entry.sourcePath}`);
      console.log(`  SHA-256:     ${entry.sha256}`);
      console.log(
        `  Permissions: filesystem=${entry.permissions.filesystem}, network=${entry.permissions.network}`,
      );
    }
    return;
  }

  const workspace = await WorkspaceGuard.create(cfg.dirs);
  const presets = await loadPresetsMap(cfg.presetsPath);

  if (
    cfg.command === "exec" ||
    cfg.command === "pdf" ||
    cfg.command === "image"
  ) {
    const catalog = await buildHarnessCatalog(
      workspace,
      engineConfig,
      trustStore,
      {},
      { skipEngineProbes: true },
    );
    const subTarget = cfg.positional[0];
    if (!subTarget) {
      const hint =
        cfg.command === "exec"
          ? "Usage: dabang exec <capability-id> --dir <path> --input <file-or-glob> [--opt k=v] [--json]"
          : `Usage: dabang ${cfg.command} <action> --dir <path> --input <file-or-glob> [--json]`;
      throw new Error(hint);
    }

    const capSpec =
      cfg.command === "exec"
        ? (catalog.capabilities.get(subTarget) ?? null)
        : findCapabilityByCliAlias(catalog, cfg.command, subTarget);
    const capabilityId =
      capSpec?.id ??
      (cfg.command === "exec" ? subTarget : `${cfg.command}.${subTarget}`);

    // Support both `--input <glob>` and extra positional file paths after the command verb.
    const inputPatterns = [...cfg.inputs, ...cfg.positional.slice(1)];
    let matchedFiles: string[] = [];
    if (inputPatterns.length > 0) {
      try {
        matchedFiles = await workspace.expandGlobs(inputPatterns);
      } catch (err) {
        const errEnv = createErrorEnvelope({
          capability: capabilityId,
          code: codeOf(err),
          message: err instanceof Error ? err.message : String(err),
          hint: "Ensure all input paths exist inside the authorized --dir workspace.",
        });
        if (cfg.json) {
          console.log(JSON.stringify(errEnv, null, 2));
        } else {
          console.error(`[${errEnv.error?.code}] ${errEnv.error?.message}`);
        }
        process.exit(errEnv.exitCode);
      }
    }

    const license = await loadOfflineLicenseStatus(engineConfig.homeDir);
    const envelope = await invokeCapabilityDirect({
      capabilityId,
      relPaths: matchedFiles,
      outputSubdir: cfg.outputSubdir,
      options: cfg.params,
      workspace,
      engineConfig,
      trustStore,
      catalog:
        (capSpec?.requiredEngines?.length ?? 0) === 0 ? catalog : undefined,
      license,
      reviewBaseUrl: `http://127.0.0.1:${cfg.port}`,
    });

    if (cfg.json) {
      console.log(JSON.stringify(envelope, null, 2));
    } else if (envelope.ok) {
      console.log(envelope.summary);
      for (const art of envelope.artifacts) {
        const hash = art.sha256 ? ` sha256=${art.sha256.slice(0, 12)}` : "";
        console.log(`  [ARTIFACT] ${art.relPath} (${art.size} bytes${hash})`);
      }
      for (const warn of envelope.warnings) {
        console.log(`  [WARN] ${warn}`);
      }
    } else {
      console.error(
        `[${envelope.error?.code ?? "error"}] ${envelope.error?.message ?? envelope.summary}`,
      );
      if (envelope.error?.hint) {
        console.error(`  Hint: ${envelope.error.hint}`);
      }
      if (envelope.error?.installHint) {
        console.error(`  Install: ${envelope.error.installHint}`);
      }
    }

    if (envelope.exitCode !== 0) {
      process.exit(envelope.exitCode);
    }
    return;
  }

  if (cfg.command === "adapters") {
    const catalog = await buildHarnessCatalog(
      workspace,
      engineConfig,
      trustStore,
    );
    if (cfg.json) {
      console.log(
        JSON.stringify(
          {
            adapters: catalog.summaries,
            loadErrors: catalog.loadErrors,
          },
          null,
          2,
        ),
      );
      return;
    }
    for (const adapter of catalog.summaries) {
      const avail = adapter.available ? "READY" : "MISSING";
      console.log(
        `[${avail}] ${adapter.id} (${adapter.transport} · trust=${adapter.trust})`,
      );
      for (const cap of adapter.capabilities) {
        const inDesc = cap.inputs
          ? `{${Object.entries(cap.inputs)
              .map(([k, v]) => `${k}:${v}`)
              .join(", ")}}`
          : (cap.input ?? "any");
        console.log(`    - ${cap.id}: ${inDesc} -> ${cap.output}`);
      }
    }
    return;
  }

  if (cfg.command === "watch") {
    const recipeTarget = cfg.positional[0];
    if (!recipeTarget) {
      throw new Error(
        "Usage: dabang watch <recipe-id|file> --dir <path> [--subdir <rel>] [--input <glob>] [--dry-run]",
      );
    }
    const jobs = new JobManager(
      workspace,
      engineConfig,
      cfg.concurrency,
      {},
      trustStore,
    );
    const engine = new AutomationEngine({
      homeDir: engineConfig.homeDir,
      workspace,
      engineConfig,
      trustStore,
      recipeStore,
      jobs,
      getLicense: () => loadOfflineLicenseStatus(engineConfig.homeDir),
      getReviewBaseUrl: () => `http://127.0.0.1:${cfg.port}`,
    });
    const glob = cfg.inputs[0] ?? "*";
    const draftTrigger = {
      type: "watch" as const,
      rootId: "default",
      relDir: cfg.subdir ?? "",
      glob,
      recursive: cfg.recursive,
      debounceMs: 500,
      settleMs: 1500,
    };

    if (cfg.dryRun) {
      const preview = await engine.dryRun({
        id: "",
        recipeId: recipeTarget,
        params: cfg.params,
        trigger: draftTrigger,
      });
      console.log(JSON.stringify(preview, null, 2));
      return;
    }

    const rule = await engine.createOrUpdateRule({
      name: `CLI Watch (${recipeTarget})`,
      enabled: true,
      recipeId: recipeTarget,
      params: cfg.params,
      outputSubdir: cfg.outputSubdir,
      trigger: draftTrigger,
    });
    engine.subscribe((ev) => {
      console.log(
        cfg.json
          ? JSON.stringify(ev)
          : `[watch:${ev.ruleId}] ${ev.type}${ev.type === "rule-triggered" ? ` job=${ev.jobId} review=${ev.reviewUrl}` : ""}`,
      );
    });
    await engine.start();
    await engine.runRulePass(rule.id, "watch");
    console.log(
      `Watching '${cfg.subdir || "."}' (${glob}) for recipe '${recipeTarget}'. Press Ctrl+C to stop.`,
    );
    await new Promise<void>((resolve) => {
      const stop = () => {
        void engine.shutdown().finally(() => resolve());
      };
      process.once("SIGINT", stop);
      process.once("SIGTERM", stop);
    });
    return;
  }

  if (cfg.command === "automations") {
    const action = cfg.positional[0] ?? "list";
    const jobs = new JobManager(
      workspace,
      engineConfig,
      cfg.concurrency,
      {},
      trustStore,
    );
    const engine = new AutomationEngine({
      homeDir: engineConfig.homeDir,
      workspace,
      engineConfig,
      trustStore,
      recipeStore,
      jobs,
      getLicense: () => loadOfflineLicenseStatus(engineConfig.homeDir),
      getReviewBaseUrl: () => `http://127.0.0.1:${cfg.port}`,
    });
    if (action === "list") {
      const [rules, history] = await Promise.all([
        engine.store.list(),
        engine.ledger.getHistory(),
      ]);
      if (cfg.json) {
        console.log(JSON.stringify({ rules, history }, null, 2));
      } else if (rules.length === 0) {
        console.log("No automation rules configured.");
      } else {
        for (const r of rules) {
          console.log(
            `  [${r.enabled ? "ON" : "OFF"}] ${r.id} (${r.trigger.type}) recipe=${r.recipeId} dir=${r.trigger.relDir || "."}/${r.trigger.glob}`,
          );
        }
      }
      return;
    }
    const id = cfg.positional[1];
    if (!id) {
      throw new Error(`Usage: dabang automations ${action} <rule-id>`);
    }
    if (action === "dry-run") {
      const rule = await engine.store.get(id);
      if (!rule) throw new Error(`Automation rule '${id}' not found.`);
      const preview = await engine.dryRun(rule);
      console.log(JSON.stringify(preview, null, 2));
      return;
    }
    if (action === "enable" || action === "disable") {
      const rule = await engine.store.get(id);
      if (!rule) throw new Error(`Automation rule '${id}' not found.`);
      const updated = await engine.createOrUpdateRule({
        ...rule,
        enabled: action === "enable",
      });
      console.log(JSON.stringify({ ok: true, rule: updated }, null, 2));
      return;
    }
    if (action === "delete") {
      const ok = await engine.deleteRule(id);
      console.log(JSON.stringify({ ok, id }, null, 2));
      return;
    }
    throw new Error(`Unknown automations action "${action}".`);
  }

  if (
    cfg.command === "validate" ||
    cfg.command === "plan" ||
    cfg.command === "run"
  ) {
    const target = cfg.positional[0];
    if (!target) {
      throw new Error(
        `Missing recipe file or template ID for '${cfg.command}'.`,
      );
    }
    const loadedRecipe = await resolveRecipeInput(target, recipeStore);
    if (!loadedRecipe.ok) {
      const errOut = {
        ok: false,
        diagnostics: [
          {
            severity: "error",
            code: "invalid_workflow",
            hint: loadedRecipe.message,
          },
        ],
      };
      if (cfg.json) {
        console.log(JSON.stringify(errOut, null, 2));
      } else {
        process.stderr.write(`Recipe parse error: ${loadedRecipe.message}\n`);
      }
      process.exit(1);
    }

    const catalog = await buildHarnessCatalog(
      workspace,
      engineConfig,
      trustStore,
    );
    const validation = await validateRecipeWithHarness(
      loadedRecipe.data,
      catalog,
      {
        paramOverrides: cfg.params,
        approveDestructive: cfg.approveDestructive,
      },
    );

    if (cfg.command === "validate") {
      if (cfg.json) {
        console.log(JSON.stringify(validation, null, 2));
      } else if (validation.ok) {
        console.log(
          `OK: ${validation.recipe?.id} (${validation.executionOrder.join(" -> ")})`,
        );
      } else {
        for (const d of validation.diagnostics) {
          console.error(
            `[${d.severity.toUpperCase()}] ${d.code}${d.stepId ? ` @ ${d.stepId}` : ""}${d.field ? ` (${d.field})` : ""}: ${d.hint}`,
          );
        }
      }
      if (!validation.ok) process.exit(1);
      return;
    }

    // Expand input globs (or auto-discover matching accept extensions when omitted).
    let matchedFiles: string[] = [];
    if (cfg.inputs.length > 0) {
      matchedFiles = await workspace.expandGlobs(cfg.inputs);
    } else if (validation.recipe) {
      const firstInput = Object.values(validation.recipe.inputs)[0];
      const accept = firstInput?.accept ?? [];
      if (accept.length > 0) {
        matchedFiles = await workspace.expandGlobs(
          accept.map((ext) => `**/*${ext}`),
        );
      }
    }

    if (cfg.command === "plan") {
      const planOut = {
        ok: validation.ok,
        recipeId: validation.recipe?.id ?? null,
        executionOrder: validation.executionOrder,
        requiredEngines: validation.requiredEngines,
        resolvedParams: validation.resolvedParams,
        matchedInputs: matchedFiles,
        outputDir: cfg.outputSubdir ?? "dabang-output/<jobId>",
        sensitiveActions: validation.sensitiveActions,
        diagnostics: validation.diagnostics,
      };
      if (cfg.json) {
        console.log(JSON.stringify(planOut, null, 2));
      } else {
        console.log(`Plan for ${planOut.recipeId ?? target}`);
        console.log(`  Steps:   ${planOut.executionOrder.join(" -> ")}`);
        console.log(
          `  Engines: ${planOut.requiredEngines.join(", ") || "none"}`,
        );
        console.log(`  Inputs:  ${matchedFiles.length} file(s)`);
        for (const d of validation.diagnostics) {
          console.error(`  [${d.severity}] ${d.code}: ${d.hint}`);
        }
      }
      if (!validation.ok) process.exit(1);
      return;
    }

    // `run` command
    if (!validation.ok || !validation.recipe) {
      if (cfg.json) {
        console.log(JSON.stringify(validation, null, 2));
      } else {
        for (const d of validation.diagnostics) {
          console.error(`[${d.code}] ${d.hint}`);
        }
      }
      process.exit(1);
    }
    if (matchedFiles.length === 0) {
      const msg = "No matching input files found in authorized workspace.";
      if (cfg.json) {
        console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
      } else {
        console.error(msg);
      }
      process.exit(1);
    }

    const jobs = new JobManager(
      workspace,
      engineConfig,
      cfg.concurrency,
      {},
      trustStore,
    );
    const { jobId, outputDirRel } = jobs.submit({
      targetType: "recipe",
      targetId: validation.recipe.id,
      inputs: matchedFiles.map((relPath) => ({ relPath })),
      outputSubdir: cfg.outputSubdir,
      options: validation.resolvedParams,
      recipe: validation.recipe,
      approveDestructive: cfg.approveDestructive,
    });
    const record = jobs.get(jobId)!;
    await record.donePromise;
    const manifest = await jobs.getReviewManifest(jobId);
    const reviewUrl = `http://127.0.0.1:${cfg.port}/review/${jobId}`;
    const hasErrors =
      manifest?.items.some((i) => i.status === "error") ?? false;

    if (cfg.json) {
      console.log(
        JSON.stringify(
          {
            ok: !hasErrors,
            jobId,
            outputDir: outputDirRel,
            reviewUrl,
            items: manifest?.items ?? [],
          },
          null,
          2,
        ),
      );
    } else {
      console.log(`Job ${jobId} finished (${outputDirRel})`);
      for (const item of manifest?.items ?? []) {
        console.log(
          `  [${item.status.toUpperCase()}] ${item.inputRelPath} -> ${item.outputs.map((o) => o.relPath).join(", ") || item.errorCode || ""}`,
        );
      }
      console.log(`Review in Studio: ${reviewUrl}`);
    }
    if (hasErrors) process.exit(1);
    return;
  }

  if (cfg.command === "mcp") {
    const jobs = new JobManager(
      workspace,
      engineConfig,
      cfg.concurrency,
      {},
      trustStore,
    );
    const bridge = new McpRegistryBridge(
      workspace,
      engineConfig,
      presets,
      {},
      jobs,
      trustStore,
      `http://127.0.0.1:${cfg.port}`,
    );
    const server = new DabangMcpServer(bridge, {
      name: "dabang",
      version: RUNTIME_VERSION,
    });
    process.stderr.write(
      `[dabang] MCP stdio server ready (${workspace.listRoots().length} workspace root(s))\n`,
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
    trustStore,
    recipeStore,
  });

  await bundle.automations.start();

  const engines = await detectAllLocalEngines(engineConfig);
  const server = await startHttpServer({
    hostname: cfg.host,
    port: cfg.port,
    fetch: bundle.app.fetch,
  });

  const shutdown = () => {
    void bundle.automations.shutdown();
    bundle.downloads.cancelAll();
    terminateActiveChildren();
    server.stop();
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

if (isMainModule()) {
  main().catch((err) => {
    process.stderr.write(
      `[dabang] ${err instanceof Error ? err.message : String(err)}\n`,
    );
    process.exit(2);
  });
}
