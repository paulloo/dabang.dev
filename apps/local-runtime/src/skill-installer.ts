import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SKILL_NAME = "dabang";
export const SKILL_MANIFEST_FILE = ".dabang-skill-manifest.json";

export type SkillAgentId = "agents" | "claude" | "codex" | "cursor";

export type SkillTargetSpec = {
  agent: SkillAgentId | "custom";
  label: string;
  agentHomeDir: string;
  skillDir: string;
};

export type SkillManifest = {
  name: string;
  version: string;
  skillSha256: string;
  installedAt: string;
};

export type SkillStatusEntry = {
  agent: SkillAgentId | "custom";
  label: string;
  skillDir: string;
  agentHomeExists: boolean;
  installed: boolean;
  upToDate: boolean;
  installedVersion?: string;
  installedSha256?: string;
};

export type SkillInstallResult = {
  sourceDir: string;
  version: string;
  skillSha256: string;
  installed: SkillTargetSpec[];
  skipped: { agent: SkillAgentId | "custom"; reason: string }[];
};

export type SkillUninstallResult = {
  removed: SkillTargetSpec[];
  notFound: SkillTargetSpec[];
};

export function defaultSkillSourceDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const packaged = path.resolve(here, "../assets/skills/dabang");
  if (existsSync(path.join(packaged, "SKILL.md"))) {
    return packaged;
  }
  return path.resolve(here, "../../../skills/dabang");
}

async function pathExists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

export async function computeSkillSha256(sourceDir: string): Promise<string> {
  const content = await readFile(path.join(sourceDir, "SKILL.md"), "utf8");
  return createHash("sha256").update(content).digest("hex");
}

export function listStandardSkillTargets(
  homeDir: string = os.homedir(),
): SkillTargetSpec[] {
  return [
    {
      agent: "agents",
      label: "Universal Agent Skills (~/.agents/skills)",
      agentHomeDir: path.join(homeDir, ".agents"),
      skillDir: path.join(homeDir, ".agents", "skills", SKILL_NAME),
    },
    {
      agent: "claude",
      label: "Claude Code (~/.claude/skills)",
      agentHomeDir: path.join(homeDir, ".claude"),
      skillDir: path.join(homeDir, ".claude", "skills", SKILL_NAME),
    },
    {
      agent: "codex",
      label: "Codex CLI (~/.codex/skills)",
      agentHomeDir: path.join(homeDir, ".codex"),
      skillDir: path.join(homeDir, ".codex", "skills", SKILL_NAME),
    },
    {
      agent: "cursor",
      label: "Cursor (~/.cursor/skills)",
      agentHomeDir: path.join(homeDir, ".cursor"),
      skillDir: path.join(homeDir, ".cursor", "skills", SKILL_NAME),
    },
  ];
}

function resolveCustomTarget(targetDir: string): SkillTargetSpec {
  const resolved = path.resolve(targetDir);
  const skillDir =
    path.basename(resolved) === SKILL_NAME
      ? resolved
      : path.join(resolved, SKILL_NAME);
  return {
    agent: "custom",
    label: `Custom (${skillDir})`,
    agentHomeDir: path.dirname(skillDir),
    skillDir,
  };
}

export async function getDabangSkillStatus(options: {
  sourceDir?: string;
  homeDir?: string;
  targetDir?: string;
}): Promise<{
  sourceDir: string;
  sourceSha256: string;
  targets: SkillStatusEntry[];
}> {
  const sourceDir = options.sourceDir ?? defaultSkillSourceDir();
  const sourceSha256 = await computeSkillSha256(sourceDir);
  const specs = options.targetDir
    ? [resolveCustomTarget(options.targetDir)]
    : listStandardSkillTargets(options.homeDir);

  const targets: SkillStatusEntry[] = [];
  for (const spec of specs) {
    const agentHomeExists = await pathExists(spec.agentHomeDir);
    const skillMdPath = path.join(spec.skillDir, "SKILL.md");
    const installed = await pathExists(skillMdPath);
    let installedVersion: string | undefined;
    let installedSha256: string | undefined;
    let upToDate = false;

    if (installed) {
      try {
        const installedContent = await readFile(skillMdPath, "utf8");
        installedSha256 = createHash("sha256")
          .update(installedContent)
          .digest("hex");
        upToDate = installedSha256 === sourceSha256;
      } catch {
        upToDate = false;
      }
      try {
        const raw = await readFile(
          path.join(spec.skillDir, SKILL_MANIFEST_FILE),
          "utf8",
        );
        const parsed = JSON.parse(raw) as Partial<SkillManifest>;
        if (typeof parsed.version === "string") {
          installedVersion = parsed.version;
        }
      } catch {
        // Manifest optional for manually copied installs.
      }
    }

    targets.push({
      agent: spec.agent,
      label: spec.label,
      skillDir: spec.skillDir,
      agentHomeExists,
      installed,
      upToDate,
      installedVersion,
      installedSha256,
    });
  }

  return { sourceDir, sourceSha256, targets };
}

export async function installDabangSkill(options: {
  sourceDir?: string;
  homeDir?: string;
  agent?: SkillAgentId | "all" | "detected";
  targetDir?: string;
  version: string;
}): Promise<SkillInstallResult> {
  const sourceDir = options.sourceDir ?? defaultSkillSourceDir();
  const skillSha256 = await computeSkillSha256(sourceDir);

  const installed: SkillTargetSpec[] = [];
  const skipped: { agent: SkillAgentId | "custom"; reason: string }[] = [];

  let chosen: SkillTargetSpec[];
  if (options.targetDir) {
    chosen = [resolveCustomTarget(options.targetDir)];
  } else {
    const all = listStandardSkillTargets(options.homeDir);
    const mode = options.agent ?? "detected";
    if (mode === "all") {
      chosen = all;
    } else if (mode === "detected") {
      chosen = [];
      for (const spec of all) {
        const homeExists = await pathExists(spec.agentHomeDir);
        if (spec.agent === "agents" || homeExists) {
          chosen.push(spec);
        } else {
          skipped.push({
            agent: spec.agent,
            reason: `${spec.agentHomeDir} does not exist (pass --agent ${spec.agent} or --agent all to create it)`,
          });
        }
      }
    } else {
      const found = all.find((s) => s.agent === mode);
      if (!found) {
        throw new Error(
          `Unknown --agent "${mode}". Expected one of: detected, all, agents, claude, codex, cursor.`,
        );
      }
      chosen = [found];
    }
  }

  const manifest: SkillManifest = {
    name: SKILL_NAME,
    version: options.version,
    skillSha256,
    installedAt: new Date().toISOString(),
  };

  for (const spec of chosen) {
    await mkdir(path.dirname(spec.skillDir), { recursive: true });
    await rm(spec.skillDir, { recursive: true, force: true });
    await cp(sourceDir, spec.skillDir, { recursive: true });
    await writeFile(
      path.join(spec.skillDir, SKILL_MANIFEST_FILE),
      JSON.stringify(manifest, null, 2) + "\n",
      "utf8",
    );
    installed.push(spec);
  }

  return {
    sourceDir,
    version: options.version,
    skillSha256,
    installed,
    skipped,
  };
}

export async function uninstallDabangSkill(options: {
  homeDir?: string;
  agent?: SkillAgentId | "all";
  targetDir?: string;
}): Promise<SkillUninstallResult> {
  const removed: SkillTargetSpec[] = [];
  const notFound: SkillTargetSpec[] = [];

  let chosen: SkillTargetSpec[];
  if (options.targetDir) {
    chosen = [resolveCustomTarget(options.targetDir)];
  } else {
    const all = listStandardSkillTargets(options.homeDir);
    const mode = options.agent ?? "all";
    if (mode === "all") {
      chosen = all;
    } else {
      const found = all.find((s) => s.agent === mode);
      if (!found) {
        throw new Error(
          `Unknown --agent "${mode}". Expected one of: all, agents, claude, codex, cursor.`,
        );
      }
      chosen = [found];
    }
  }

  for (const spec of chosen) {
    if (await pathExists(spec.skillDir)) {
      await rm(spec.skillDir, { recursive: true, force: true });
      removed.push(spec);
    } else {
      notFound.push(spec);
    }
  }

  return { removed, notFound };
}
