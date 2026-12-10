import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { LocalEngineConfig } from "@repo/local-engines";
import { codeOf, type RecipeV2 } from "@repo/workflow-core";
import { JobManager } from "../jobs/manager";
import type { ProLicenseStatus } from "../license/offline-verify";
import { RecipeStore } from "../recipes/store";
import { TrustStore } from "../security/trust-store";
import { WorkspaceGuard } from "../security/workspace-guard";
import { getNextCronRuns, matchesCronDate, parseCronExpression } from "./cron";
import { AutomationEngine } from "./engine";
import type { AutomationEvent } from "./schema";

const tempDirs: string[] = [];
const enginesToClose: AutomationEngine[] = [];

afterEach(async () => {
  while (enginesToClose.length > 0) {
    await enginesToClose.pop()!.shutdown();
  }
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

const FREE: ProLicenseStatus = { tier: "free" };
const PRO: ProLicenseStatus = { tier: "pro", mode: "prod", instanceId: "i1" };

function makePandocRecipe(id = "doc-to-md"): RecipeV2 {
  return {
    version: 2,
    id,
    name: "HTML to Markdown",
    inputs: {
      doc: { kind: "file-ref", accept: [".html"], batch: "per-file" },
    },
    params: {},
    steps: [
      {
        id: "to_md",
        uses: "pandoc.to-markdown",
        in: "$input.doc",
        with: { wrap: "none" },
      },
    ],
    outputs: [
      {
        from: "$steps.to_md.output",
        role: "review-primary",
        mode: "isolated-dir",
      },
    ],
  };
}

async function setupAutomationEnv(license: ProLicenseStatus) {
  const root = await mkdtemp(path.join(os.tmpdir(), "dabang-auto-"));
  tempDirs.push(root);
  const wsDir = path.join(root, "ws");
  const homeDir = path.join(root, "home");
  await mkdir(path.join(wsDir, "inbox"), { recursive: true });
  await mkdir(homeDir, { recursive: true });

  const workspace = await WorkspaceGuard.create([wsDir]);
  const trustStore = new TrustStore(homeDir);
  await trustStore.load();
  const recipeStore = new RecipeStore(homeDir);
  const engineConfig: LocalEngineConfig = {
    homeDir,
    enginesDir: path.join(homeDir, "engines"),
    modelsDir: path.join(homeDir, "models"),
    llmEndpoints: ["http://127.0.0.1:11434"],
  };
  const harnessDeps = {
    ffmpeg: { findInPath: async () => null, isExecutable: async () => false },
    whisper: { findInPath: async () => null, isExecutable: async () => false },
    cli: {
      findInPathFn: async () => "/usr/bin/pandoc",
      spawn: async (_exe: string, argv: readonly string[]) => {
        const outIdx = argv.indexOf("-o");
        if (outIdx >= 0 && argv[outIdx + 1]) {
          await writeFile(argv[outIdx + 1]!, "# Converted\n", "utf8");
        }
        return { exitCode: 0, stdout: "pandoc 3.6.0", stderr: "" };
      },
    },
    ollama: {
      fetchImpl: (async () => {
        throw new Error("offline");
      }) as unknown as typeof fetch,
    },
  };

  let currentLicense = license;
  const jobs = new JobManager(
    workspace,
    engineConfig,
    1,
    harnessDeps,
    trustStore,
  );

  const makeEngine = () => {
    const engine = new AutomationEngine({
      homeDir,
      workspace,
      engineConfig,
      trustStore,
      recipeStore,
      jobs,
      getLicense: async () => currentLicense,
      getReviewBaseUrl: () => "http://127.0.0.1:4173",
      harnessDeps,
      cooldownMs: 0,
    });
    enginesToClose.push(engine);
    return engine;
  };

  return {
    root,
    wsDir,
    homeDir,
    workspace,
    trustStore,
    recipeStore,
    jobs,
    makeEngine,
    setLicense: (next: ProLicenseStatus) => {
      currentLicense = next;
    },
  };
}

describe("Cron Parser & AutomationEngine (Spec 021 Phase 2)", () => {
  it("parses standard 5-field cron expressions, computes next runs, and rejects invalid cron", () => {
    const parsed = parseCronExpression("*/15 9-17 * * 1-5");
    expect(matchesCronDate(parsed, new Date(2026, 11, 11, 9, 30, 0))).toBe(
      true,
    ); // Fri 09:30
    expect(matchesCronDate(parsed, new Date(2026, 11, 11, 9, 31, 0))).toBe(
      false,
    );
    expect(matchesCronDate(parsed, new Date(2026, 11, 12, 9, 30, 0))).toBe(
      false,
    ); // Sat

    const sundayAlias = parseCronExpression("0 8 * * 7");
    expect(matchesCronDate(sundayAlias, new Date(2026, 11, 13, 8, 0, 0))).toBe(
      true,
    ); // Sun

    const next = getNextCronRuns(
      "0 21 * * *",
      3,
      new Date(2026, 11, 10, 20, 0, 0),
    );
    expect(next).toHaveLength(3);
    expect(new Date(next[0]!).getHours()).toBe(21);
    expect(new Date(next[0]!).getMinutes()).toBe(0);

    try {
      parseCronExpression("not a cron");
      throw new Error("should fail");
    } catch (err) {
      expect(codeOf(err)).toBe("invalid_cron");
    }
  });

  it("allows Free dry-run previews with anti-loop exclusions while gating active watch/schedule behind Pro", async () => {
    const env = await setupAutomationEnv(FREE);
    await env.recipeStore.save({ recipe: makePandocRecipe(), license: FREE });

    // Place 1 valid file + temp/output files that MUST be ignored.
    await writeFile(
      path.join(env.wsDir, "inbox", "note.html"),
      "<p>hi</p>",
      "utf8",
    );
    await writeFile(
      path.join(env.wsDir, "inbox", "downloading.html.part"),
      "partial",
      "utf8",
    );
    await mkdir(path.join(env.wsDir, "inbox", "dabang-output"), {
      recursive: true,
    });
    await writeFile(
      path.join(env.wsDir, "inbox", "dabang-output", "echo.html"),
      "<p>loop</p>",
      "utf8",
    );

    const engine = env.makeEngine();

    // Free can create a disabled rule & preview dry-run freely.
    const draft = await engine.createOrUpdateRule({
      name: "Daily HTML Digest",
      enabled: false,
      recipeId: "doc-to-md",
      params: {},
      trigger: {
        type: "schedule",
        cron: "0 21 * * *",
        rootId: "default",
        relDir: "inbox",
        glob: "*.html",
        recursive: true,
      },
    });

    const preview = await engine.dryRun(draft);
    expect(preview.validation.ok).toBe(true);
    expect(preview.matchedFiles).toEqual(["inbox/note.html"]);
    expect(preview.newOrChangedFiles).toEqual(["inbox/note.html"]);
    expect(preview.nextRuns).toHaveLength(3);

    // Free cannot enable active automation.
    await expect(
      engine.createOrUpdateRule({ ...draft, enabled: true }),
    ).rejects.toThrow(/wf:pro_required/);
  });

  it("enforces idempotent ledger across engine restarts and re-triggers only when source changes", async () => {
    const env = await setupAutomationEnv(PRO);
    await env.recipeStore.save({ recipe: makePandocRecipe(), license: PRO });
    const htmlPath = path.join(env.wsDir, "inbox", "brief.html");
    await writeFile(htmlPath, "<h1>v1</h1>", "utf8");

    const engine1 = env.makeEngine();
    const rule = await engine1.createOrUpdateRule({
      name: "Inbox Watch",
      enabled: true,
      recipeId: "doc-to-md",
      params: {},
      trigger: {
        type: "watch",
        rootId: "default",
        relDir: "inbox",
        glob: "*.html",
        recursive: false,
        debounceMs: 100,
        settleMs: 100,
      },
    });

    const run1 = await engine1.runRulePass(rule.id, "watch");
    expect(run1.status).toBe("triggered");
    expect(run1.fileCount).toBe(1);
    expect(run1.jobId).toBeTruthy();
    await env.jobs.get(run1.jobId!)?.donePromise;

    // Simulate daemon restart with a brand-new AutomationEngine instance reading the same ledger.
    const engine2 = env.makeEngine();
    const run2 = await engine2.runRulePass(rule.id, "watch");
    expect(run2.status).toBe("noop");
    expect(run2.fileCount).toBe(0);

    // Modify file content (size changes) -> triggers cleanly once more.
    await writeFile(htmlPath, "<h1>v2 updated content</h1>", "utf8");
    const run3 = await engine2.runRulePass(rule.id, "watch");
    expect(run3.status).toBe("triggered");
    expect(run3.fileCount).toBe(1);
    await env.jobs.get(run3.jobId!)?.donePromise;
  });

  it("auto-pauses an automation rule when a referenced non-builtin adapter is untrusted or tampered", async () => {
    const env = await setupAutomationEnv(PRO);
    const adapterDir = path.join(env.wsDir, ".dabang", "adapters");
    await mkdir(adapterDir, { recursive: true });
    const adapterFile = path.join(adapterDir, "echo.adapter.yaml");
    await writeFile(
      adapterFile,
      `apiVersion: dabang.dev/adapter/v1
id: custom-echo
name: Custom Echo
transport: cli
detect:
  binary: echo
capabilities:
  - id: custom.echo
    description: Echo file
    input: file-ref
    output: text
    exec:
      argv: ["{{in.path}}"]
      readsStdout: true
`,
      "utf8",
    );

    const customRecipe: RecipeV2 = {
      version: 2,
      id: "use-custom-echo",
      name: "Use Custom Echo",
      inputs: {
        doc: { kind: "file-ref", accept: [".txt"], batch: "per-file" },
      },
      params: {},
      steps: [{ id: "s1", uses: "custom.echo", in: "$input.doc", with: {} }],
      outputs: [
        {
          from: "$steps.s1.output",
          role: "review-primary",
          mode: "isolated-dir",
        },
      ],
    };
    await env.recipeStore.save({ recipe: customRecipe, license: PRO });
    await writeFile(path.join(env.wsDir, "inbox", "a.txt"), "hello", "utf8");

    const engine = env.makeEngine();
    const events: AutomationEvent[] = [];
    engine.subscribe((e) => events.push(e));

    const rule = await engine.createOrUpdateRule({
      name: "Watch Custom Adapter",
      enabled: true,
      recipeId: "use-custom-echo",
      params: {},
      trigger: {
        type: "watch",
        rootId: "default",
        relDir: "inbox",
        glob: "*.txt",
        recursive: false,
        debounceMs: 100,
        settleMs: 100,
      },
    });

    const record = await engine.runRulePass(rule.id, "watch");
    expect(record.status).toBe("paused");
    expect(record.message).toContain("adapter_untrusted");
    expect(events.some((e) => e.type === "rule-paused")).toBe(true);

    const reloaded = await engine.store.get(rule.id);
    expect(reloaded?.enabled).toBe(false);
    expect(reloaded?.pausedReason).toContain("adapter_untrusted");
  });
});
