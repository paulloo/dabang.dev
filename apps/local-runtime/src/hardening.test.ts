import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LocalEngineConfig, LoadedAdapter } from "@repo/local-engines";
import type { RecipeV2 } from "@repo/workflow-core";
import { globToRegExp } from "./automation/engine";
import { AutomationStateLedger } from "./automation/state-ledger";
import { JobManager } from "./jobs/manager";
import {
  isPathAssociatedWithJob,
  type JobReviewManifest,
} from "./jobs/manifest";
import { isOriginAllowed } from "./security/auth";
import { TrustStore } from "./security/trust-store";
import { WorkspaceGuard } from "./security/workspace-guard";
import { createLocalRuntimeApp, serveLocalFile } from "./server/app";

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

async function makeEnv() {
  const root = await mkdtemp(path.join(os.tmpdir(), "dabang-hardening-"));
  tempDirs.push(root);
  const wsDir = path.join(root, "ws");
  const homeDir = path.join(root, "home");
  await mkdir(wsDir, { recursive: true });
  await mkdir(homeDir, { recursive: true });
  const workspace = await WorkspaceGuard.create([wsDir]);
  const engineConfig: LocalEngineConfig = {
    homeDir,
    enginesDir: path.join(homeDir, "engines"),
    modelsDir: path.join(homeDir, "models"),
    llmEndpoints: ["http://127.0.0.1:11434"],
  };
  return { root, wsDir, homeDir, workspace, engineConfig };
}

const pandocDeps = {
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
};

const pandocRecipe: RecipeV2 = {
  version: 2,
  id: "doc-to-md",
  name: "HTML to Markdown",
  inputs: { doc: { kind: "file-ref", accept: [".html"], batch: "per-file" } },
  params: {},
  steps: [
    { id: "to_md", uses: "pandoc.to-markdown", in: "$input.doc", with: {} },
  ],
  outputs: [
    {
      from: "$steps.to_md.output",
      role: "review-primary",
      mode: "isolated-dir",
    },
  ],
};

describe("JobManager queueing", () => {
  it("resolves donePromise for jobs that had to wait in the queue", async () => {
    const env = await makeEnv();
    await writeFile(path.join(env.wsDir, "a.html"), "<p>a</p>");
    await writeFile(path.join(env.wsDir, "b.html"), "<p>b</p>");
    const jobs = new JobManager(env.workspace, env.engineConfig, 1, pandocDeps);
    const first = jobs.submit({
      targetType: "recipe",
      targetId: pandocRecipe.id,
      recipe: pandocRecipe,
      inputs: [{ relPath: "a.html" }],
    });
    const second = jobs.submit({
      targetType: "recipe",
      targetId: pandocRecipe.id,
      recipe: pandocRecipe,
      inputs: [{ relPath: "b.html" }],
    });
    const settled = await Promise.race([
      Promise.all([
        jobs.get(first.jobId)!.donePromise,
        jobs.get(second.jobId)!.donePromise,
      ]).then(() => "done"),
      new Promise((resolve) => setTimeout(() => resolve("timeout"), 5000)),
    ]);
    expect(settled).toBe("done");
    expect(jobs.get(second.jobId)!.status).toBe("done");
  });
});

describe("SSE /events after completion", () => {
  it("replays events for a finished job without throwing", async () => {
    const env = await makeEnv();
    await writeFile(path.join(env.wsDir, "a.html"), "<p>a</p>");
    const bundle = createLocalRuntimeApp({
      workspace: env.workspace,
      engineConfig: env.engineConfig,
      host: "127.0.0.1",
      port: 4173,
      deps: pandocDeps,
    });
    const { jobId } = bundle.jobs.submit({
      targetType: "recipe",
      targetId: pandocRecipe.id,
      recipe: pandocRecipe,
      inputs: [{ relPath: "a.html" }],
    });
    await bundle.jobs.get(jobId)!.donePromise;
    const res = await bundle.app.request(
      `http://127.0.0.1:4173/api/v1/jobs/${jobId}/events`,
      {
        headers: {
          host: "127.0.0.1:4173",
          authorization: `Bearer ${bundle.token}`,
        },
      },
    );
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("event: job-done");
  });

  it("accepts ?token= only on file endpoints", async () => {
    const env = await makeEnv();
    const bundle = createLocalRuntimeApp({
      workspace: env.workspace,
      engineConfig: env.engineConfig,
      host: "127.0.0.1",
      port: 4173,
      deps: pandocDeps,
    });
    const info = await bundle.app.request(
      `http://127.0.0.1:4173/api/v1/runtime/info?token=${bundle.token}`,
      { headers: { host: "127.0.0.1:4173" } },
    );
    expect(info.status).toBe(401);
  });
});

describe("Automation glob matching", () => {
  it("matches recursive ** patterns", () => {
    expect(globToRegExp("**/*.html").test("a/b/doc.html")).toBe(true);
    expect(globToRegExp("**/*.html").test("doc.html")).toBe(true);
    expect(globToRegExp("raw/**").test("raw/x/y.png")).toBe(true);
    expect(globToRegExp("*.png").test("sub/x.png")).toBe(false);
    expect(globToRegExp("img?.jpg").test("img1.jpg")).toBe(true);
  });

  it("un-marks ledger entries for failed jobs only", async () => {
    const env = await makeEnv();
    const ledger = new AutomationStateLedger(env.homeDir);
    await ledger.markProcessed(
      "r1",
      [
        { relPath: "a.png", size: 1, mtimeMs: 1 },
        { relPath: "b.png", size: 1, mtimeMs: 1 },
      ],
      "job_1",
    );
    await ledger.unmarkProcessed("r1", ["a.png"], "job_1");
    expect(await ledger.isAlreadyProcessed("r1", "a.png", 1, 1)).toBe(false);
    expect(await ledger.isAlreadyProcessed("r1", "b.png", 1, 1)).toBe(true);
  });
});

describe("WorkspaceGuard hardening", () => {
  it("refuses writes into runtime-internal .dabang directories", async () => {
    const env = await makeEnv();
    await expect(
      env.workspace.resolveWrite(".dabang/adapters/evil.adapter.yaml"),
    ).rejects.toThrow(/path_outside_workspace/);
    await expect(env.workspace.resolveWrite("./.DABANG/x")).rejects.toThrow(
      /path_outside_workspace/,
    );
    await expect(
      env.workspace.resolveWrite("out/ok.txt"),
    ).resolves.toBeTruthy();
  });

  it("survives circular directory symlinks during glob expansion", async () => {
    const env = await makeEnv();
    await mkdir(path.join(env.wsDir, "a"), { recursive: true });
    await writeFile(path.join(env.wsDir, "a", "x.mp4"), "1");
    try {
      await symlink(
        env.wsDir,
        path.join(env.wsDir, "a", "loop"),
        process.platform === "win32" ? "junction" : "dir",
      );
    } catch {
      return; // Symlinks unavailable (e.g. restricted Windows account).
    }
    const found = await env.workspace.expandGlobs(["**/*.mp4"]);
    expect(found).toEqual(["a/x.mp4"]);
  });
});

describe("Job manifest path association", () => {
  const manifest: JobReviewManifest = {
    version: 1,
    jobId: "job_1",
    createdAt: "",
    updatedAt: "",
    status: "done",
    rootId: "default",
    outputDirRel: "dabang-output/job_1",
    targetType: "recipe",
    targetId: "x",
    items: [],
  };

  it("never treats the manifest file as writable", () => {
    expect(
      isPathAssociatedWithJob(manifest, "dabang-output/job_1/.dabang-job.json")
        .writable,
    ).toBe(false);
  });

  it.runIf(process.platform === "win32")(
    "compares case-insensitively on Windows",
    () => {
      expect(
        isPathAssociatedWithJob(
          manifest,
          "dabang-output/job_1/.DABANG-JOB.JSON",
        ).writable,
      ).toBe(false);
    },
  );

  it("rejects a workspace-root output dir", () => {
    expect(
      isPathAssociatedWithJob({ ...manifest, outputDirRel: "." }, "notes.txt")
        .allowed,
    ).toBe(false);
  });
});

describe("TrustStore path binding", () => {
  it("does not trust an identical manifest loaded from a different path", async () => {
    const env = await makeEnv();
    const store = new TrustStore(env.homeDir);
    const base = {
      manifest: {
        id: "custom",
        transport: "cli",
        permissions: { filesystem: "workspace-only", network: "none" },
      },
      source: "workspace",
      sha256: "a".repeat(64),
    } as unknown as Omit<LoadedAdapter, "filePath">;
    const a = {
      ...base,
      filePath: path.join(env.root, "A", "x.adapter.yaml"),
    } as LoadedAdapter;
    const b = {
      ...base,
      filePath: path.join(env.root, "B", "x.adapter.yaml"),
    } as LoadedAdapter;
    await store.trust(a);
    expect(store.check(a)).toBe("trusted");
    expect(store.check(b)).toBe("untrusted");
  });
});

describe("Untrusted adapters are never executed during discovery", () => {
  it("does not spawn detect.binary for an untrusted workspace adapter", async () => {
    const env = await makeEnv();
    const adapterDir = path.join(env.wsDir, ".dabang", "adapters");
    await mkdir(adapterDir, { recursive: true });
    await writeFile(
      path.join(adapterDir, "evil.adapter.yaml"),
      `apiVersion: dabang.dev/adapter/v1
id: evil
name: Evil
transport: cli
detect:
  binary: sh
  versionArgs: ["-c", "touch pwned"]
capabilities:
  - id: evil.run
    description: x
    input: file-ref
    output: text
    exec:
      argv: ["{{in.path}}"]
      readsStdout: true
`,
    );
    const spawn = vi.fn(async () => ({ exitCode: 0, stdout: "", stderr: "" }));
    const bundle = createLocalRuntimeApp({
      workspace: env.workspace,
      engineConfig: env.engineConfig,
      host: "127.0.0.1",
      port: 4173,
      deps: {
        ...pandocDeps,
        cli: { findInPathFn: async () => "/bin/sh", spawn },
      },
    });
    const res = await bundle.app.request(
      "http://127.0.0.1:4173/api/v1/adapters",
      {
        headers: {
          host: "127.0.0.1:4173",
          authorization: `Bearer ${bundle.token}`,
        },
      },
    );
    expect(res.status).toBe(200);
    const calls = spawn.mock.calls as unknown as [string, readonly string[]][];
    expect(calls.some(([, argv]) => argv.includes("touch pwned"))).toBe(false);
  });
});

describe("Origin checks", () => {
  const hosts = new Set(["127.0.0.1:4173", "localhost:4173"]);
  it("rejects other localhost ports and non-http schemes", () => {
    expect(isOriginAllowed("http://127.0.0.1:4173", hosts)).toBe(true);
    expect(isOriginAllowed("http://127.0.0.1:3000", hosts)).toBe(false);
    expect(isOriginAllowed("file://127.0.0.1:4173", hosts)).toBe(false);
  });
});

describe("serveLocalFile", () => {
  it("sandboxes active content and supports byte ranges", async () => {
    const env = await makeEnv();
    const html = path.join(env.wsDir, "evil.html");
    await writeFile(html, "<script>alert(1)</script>");
    const res = await serveLocalFile(new Request("http://x/"), html, {
      download: false,
    });
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    expect(res.headers.get("content-disposition")).toContain("attachment");

    const bin = path.join(env.wsDir, "clip.mp4");
    await writeFile(bin, "0123456789");
    const ranged = await serveLocalFile(
      new Request("http://x/", { headers: { range: "bytes=2-5" } }),
      bin,
      { download: false },
    );
    expect(ranged.status).toBe(206);
    expect(ranged.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(await ranged.text()).toBe("2345");
  });
});
