import {
  mkdtemp,
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { LocalEngineConfig } from "@repo/local-engines";
import { parseRecipeText } from "@repo/workflow-core/recipe-yaml";
import { parseCliArgs } from "./config";
import {
  buildHarnessCatalog,
  validateRecipeWithHarness,
} from "./harness/registry";
import { TrustStore } from "./security/trust-store";
import { WorkspaceGuard } from "./security/workspace-guard";
import {
  defaultSkillSourceDir,
  getDabangSkillStatus,
  installDabangSkill,
  uninstallDabangSkill,
} from "./skill-installer";

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe("Dabang Local Skill Installer & Starter Recipes", () => {
  it("parses `skill` CLI subcommands and options", () => {
    const cfg = parseCliArgs([
      "skill",
      "install",
      "--agent",
      "claude",
      "--json",
    ]);
    expect(cfg.command).toBe("skill");
    expect(cfg.positional).toEqual(["install"]);
    expect(cfg.agent).toBe("claude");
    expect(cfg.json).toBe(true);
  });

  it("installs into detected agent homes, reports up-to-date/outdated status, and uninstalls cleanly without touching sibling skills", async () => {
    const tmpHome = await mkdtemp(path.join(os.tmpdir(), "dabang-skill-home-"));
    tempDirs.push(tmpHome);

    // Pre-create ~/.claude with an existing sibling skill; leave ~/.codex and ~/.cursor absent.
    const siblingDir = path.join(tmpHome, ".claude", "skills", "other-skill");
    await mkdir(siblingDir, { recursive: true });
    await writeFile(path.join(siblingDir, "SKILL.md"), "# keep me\n", "utf8");

    const installed = await installDabangSkill({
      homeDir: tmpHome,
      agent: "detected",
      version: "0.2.0-test",
    });
    expect(installed.installed.map((t) => t.agent).sort()).toEqual([
      "agents",
      "claude",
    ]);
    expect(installed.skipped.map((s) => s.agent).sort()).toEqual([
      "codex",
      "cursor",
    ]);

    const statusFresh = await getDabangSkillStatus({ homeDir: tmpHome });
    const claudeEntry = statusFresh.targets.find((t) => t.agent === "claude");
    expect(claudeEntry?.installed).toBe(true);
    expect(claudeEntry?.upToDate).toBe(true);
    expect(claudeEntry?.installedVersion).toBe("0.2.0-test");

    // Verify starter recipes and references were copied alongside SKILL.md.
    const copiedExamples = await readdir(
      path.join(claudeEntry!.skillDir, "examples"),
    );
    expect(copiedExamples.length).toBeGreaterThanOrEqual(4);

    // Mutate installed SKILL.md to confirm outdated detection.
    await writeFile(
      path.join(claudeEntry!.skillDir, "SKILL.md"),
      "# modified\n",
      "utf8",
    );
    const statusStale = await getDabangSkillStatus({ homeDir: tmpHome });
    expect(
      statusStale.targets.find((t) => t.agent === "claude")?.upToDate,
    ).toBe(false);

    // Uninstall all and verify sibling skill remains intact.
    const removed = await uninstallDabangSkill({
      homeDir: tmpHome,
      agent: "all",
    });
    expect(removed.removed.map((t) => t.agent).sort()).toEqual([
      "agents",
      "claude",
    ]);
    expect((await stat(path.join(siblingDir, "SKILL.md"))).isFile()).toBe(true);
  });

  it("validates every bundled starter Recipe in skills/dabang-local/examples/ with zero diagnostics", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "dabang-examples-val-"));
    tempDirs.push(tmp);
    const wsDir = path.join(tmp, "ws");
    const homeDir = path.join(tmp, "home");
    await mkdir(wsDir, { recursive: true });
    await mkdir(homeDir, { recursive: true });

    const workspace = await WorkspaceGuard.create([wsDir]);
    const trustStore = new TrustStore(homeDir);
    await trustStore.load();
    const engineConfig: LocalEngineConfig = {
      homeDir,
      enginesDir: path.join(homeDir, "engines"),
      modelsDir: path.join(homeDir, "models"),
      llmEndpoints: ["http://127.0.0.1:11434"],
    };

    const catalog = await buildHarnessCatalog(
      workspace,
      engineConfig,
      trustStore,
      {
        ffmpeg: {
          findInPath: async () => null,
          isExecutable: async () => false,
        },
        whisper: {
          findInPath: async () => null,
          isExecutable: async () => false,
        },
        cli: {
          findInPathFn: async (bins) => `/usr/bin/${bins[0] ?? "tool"}`,
          spawn: async () => ({ exitCode: 0, stdout: "1.0.0", stderr: "" }),
        },
        ollama: {
          fetchImpl: (async () =>
            new Response(
              JSON.stringify({ models: [{ name: "gemma3:latest" }] }),
              { status: 200 },
            )) as unknown as typeof fetch,
        },
      },
    );

    const examplesDir = path.join(defaultSkillSourceDir(), "examples");
    const files = (await readdir(examplesDir))
      .filter((f) => f.endsWith(".recipe.yaml"))
      .sort();
    expect(files.length).toBeGreaterThanOrEqual(4);

    for (const file of files) {
      const raw = await readFile(path.join(examplesDir, file), "utf8");
      const parsed = parseRecipeText(raw, "yaml");
      expect(parsed.ok, `${file} failed YAML parse`).toBe(true);
      if (!parsed.ok) continue;

      const report = await validateRecipeWithHarness(parsed.data, catalog);
      expect(
        report.ok,
        `${file} failed harness validation: ${JSON.stringify(report.diagnostics)}`,
      ).toBe(true);
      expect(report.diagnostics).toEqual([]);
    }
  });
});
