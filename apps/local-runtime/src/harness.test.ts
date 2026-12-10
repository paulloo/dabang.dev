import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { LocalEngineConfig } from "@repo/local-engines";
import { videoSubtitlesTranslateBurnRecipe } from "@repo/workflow-core";
import { parseCliArgs } from "./config";
import { TrustStore } from "./security/trust-store";
import { WorkspaceGuard } from "./security/workspace-guard";
import { createLocalRuntimeApp } from "./server/app";

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

async function makeTempEnv() {
  const root = await mkdtemp(path.join(os.tmpdir(), "dabang-harness-"));
  tempDirs.push(root);
  const wsDir = path.join(root, "workspace");
  const homeDir = path.join(root, "home");
  await mkdir(wsDir, { recursive: true });
  await mkdir(homeDir, { recursive: true });
  const workspace = await WorkspaceGuard.create([wsDir]);
  const engineConfig: LocalEngineConfig = {
    homeDir,
    enginesDir: path.join(homeDir, "engines"),
    modelsDir: path.join(homeDir, "models"),
    llmEndpoints: ["http://127.0.0.1:11434", "http://127.0.0.1:8080"],
  };
  return { root, wsDir, homeDir, workspace, engineConfig };
}

describe("020 AI-First Workflow Harness (Trust, Async Batch MCP, DAG, Review API)", () => {
  it("parses new CLI subcommands (validate, plan, run, trust, adapters)", () => {
    const runCfg = parseCliArgs([
      "run",
      "recipe.yaml",
      "--dir",
      ".",
      "--input",
      "*.mp4",
      "--param",
      "bilingual=false",
      "--param",
      "batchSize=10",
      "--json",
    ]);
    expect(runCfg.command).toBe("run");
    expect(runCfg.positional).toEqual(["recipe.yaml"]);
    expect(runCfg.inputs).toEqual(["*.mp4"]);
    expect(runCfg.params).toEqual({ bilingual: false, batchSize: 10 });
    expect(runCfg.json).toBe(true);

    const trustCfg = parseCliArgs(["trust", "mcp:local-notes", "--revoke"]);
    expect(trustCfg.command).toBe("trust");
    expect(trustCfg.positional).toEqual(["mcp:local-notes"]);
    expect(trustCfg.revoke).toBe(true);
  });

  it("enforces SHA-256 TrustStore pinning and blocks untrusted or tampered workspace adapters", async () => {
    const { wsDir, workspace, engineConfig } = await makeTempEnv();
    const adapterDir = path.join(wsDir, ".dabang", "adapters");
    await mkdir(adapterDir, { recursive: true });
    const adapterFile = path.join(adapterDir, "notes.adapter.yaml");
    await writeFile(
      adapterFile,
      `apiVersion: dabang.dev/adapter/v1
id: mcp:local-notes
name: Local Notes MCP
transport: external-mcp
server:
  mode: stdio
  command: bun
  args: ["run", "mock.ts"]
capabilities:
  - id: mcp:local-notes.save_digest
    mcpTool: save_note
    description: Save digest
    input: text
    output: json
    argMapping:
      title: "{{in.name}}"
      content: "{{in.content}}"
`,
      "utf8",
    );
    await writeFile(path.join(wsDir, "doc.html"), "<h1>Title</h1>", "utf8");

    const bundle = createLocalRuntimeApp({
      workspace,
      engineConfig,
      host: "127.0.0.1",
      port: 4173,
      deps: {
        ffmpeg: {
          findInPath: async () => null,
          isExecutable: async () => false,
        },
        whisper: {
          findInPath: async () => null,
          isExecutable: async () => false,
        },
        cli: {
          findInPathFn: async () => "/usr/bin/pandoc",
          spawn: async (_exe, argv) => {
            const outIdx = argv.indexOf("-o");
            if (outIdx >= 0 && argv[outIdx + 1]) {
              await writeFile(argv[outIdx + 1]!, "# Converted Doc\n", "utf8");
            }
            return { exitCode: 0, stdout: "pandoc 3.6.0", stderr: "" };
          },
        },
        ollama: {
          fetchImpl: (async (url: string | URL) => {
            const s = String(url);
            if (s.endsWith("/api/tags")) {
              return new Response(
                JSON.stringify({ models: [{ name: "qwen2.5:7b" }] }),
                { status: 200 },
              );
            }
            return new Response(
              JSON.stringify({
                choices: [{ message: { content: "## Summary\nKey point." } }],
              }),
              { status: 200 },
            );
          }) as typeof fetch,
        },
        externalMcp: {
          runStdioRpc: async () => [
            {
              jsonrpc: "2.0",
              id: 1,
              result: { protocolVersion: "2025-03-26" },
            },
            {
              jsonrpc: "2.0",
              id: 2,
              result: {
                content: [
                  {
                    type: "text",
                    text: JSON.stringify({ indexed: true, id: "note_42" }),
                  },
                ],
              },
            },
          ],
        },
      },
    });

    const authHeaders = {
      host: "127.0.0.1:4173",
      authorization: `Bearer ${bundle.token}`,
      "content-type": "application/json",
    };

    const recipeYaml = `
version: 2
id: private-docs-digest
name: Private Docs Digest
inputs:
  doc:
    kind: file-ref
    accept: [".html"]
steps:
  - id: to_md
    uses: pandoc.to-markdown
    in: $input.doc
    with: { wrap: none }
  - id: summarize
    uses: llm.summarize-transcript
    in: $steps.to_md.output
    with: { language: en, style: executive-brief }
  - id: index_note
    uses: mcp:local-notes.save_digest
    in: $steps.summarize.output
outputs:
  - from: $steps.to_md.output
  - from: $steps.summarize.output
    role: review-primary
  - from: $steps.index_note.output
`;

    // 1) Before trust -> validate MUST reject with adapter_untrusted.
    const valBefore = await bundle.app.request(
      "http://127.0.0.1:4173/api/v1/recipes/validate",
      {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ recipe: recipeYaml }),
      },
    );
    expect(valBefore.status).toBe(422);
    const valBeforeJson = (await valBefore.json()) as {
      ok: boolean;
      diagnostics: { code: string }[];
    };
    expect(valBeforeJson.ok).toBe(false);
    expect(
      valBeforeJson.diagnostics.some((d) => d.code === "adapter_untrusted"),
    ).toBe(true);

    // 2) Approve trust via API.
    const trustRes = await bundle.app.request(
      `http://127.0.0.1:4173/api/v1/adapters/${encodeURIComponent("mcp:local-notes")}/trust`,
      { method: "POST", headers: authHeaders },
    );
    expect(trustRes.status).toBe(200);

    // 3) Run asynchronously via MCP dabang_run_recipe!
    const mcpRun = await bundle.mcpServer.handleMessage({
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: {
        name: "dabang_run_recipe",
        arguments: {
          recipe: recipeYaml,
          inputs: ["*.html"],
        },
      },
    });
    const runPayload = JSON.parse(
      (mcpRun?.result as { content: { text: string }[] }).content[0]!.text,
    ) as { ok: boolean; jobId: string; reviewUrl: string; totalItems: number };
    expect(runPayload.ok).toBe(true);
    expect(runPayload.totalItems).toBe(1);
    expect(runPayload.reviewUrl).toContain(`/review/${runPayload.jobId}`);

    await bundle.jobs.get(runPayload.jobId)!.donePromise;

    // 4) Query MCP job_status & HTTP /review endpoint.
    const mcpStatus = await bundle.mcpServer.handleMessage({
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: {
        name: "dabang_job_status",
        arguments: { jobId: runPayload.jobId },
      },
    });
    const statusPayload = JSON.parse(
      (mcpStatus?.result as { content: { text: string }[] }).content[0]!.text,
    ) as {
      status: string;
      items: { status: string; outputs: { kind: string; relPath: string }[] }[];
    };
    expect(statusPayload.status).toBe("done");
    expect(statusPayload.items[0]?.status).toBe("done");
    expect(statusPayload.items[0]?.outputs).toHaveLength(3);

    // 5) Tamper with adapter.yaml by 1 byte -> hash mismatch immediately blocks!
    await writeFile(
      adapterFile,
      `${await readFile(adapterFile, "utf8")}\n# tampered\n`,
      "utf8",
    );
    const valTampered = await bundle.app.request(
      "http://127.0.0.1:4173/api/v1/recipes/validate",
      {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ recipe: recipeYaml }),
      },
    );
    expect(valTampered.status).toBe(422);
    const tamperedJson = (await valTampered.json()) as {
      diagnostics: { code: string }[];
    };
    expect(
      tamperedJson.diagnostics.some((d) => d.code === "adapter_hash_mismatch"),
    ).toBe(true);
  });

  it("runs multi-input video-subtitles-translate-burn DAG, blocks source overwrite, edits translated subtitle, and partially reruns mux", async () => {
    const { wsDir, workspace, engineConfig } = await makeTempEnv();
    await writeFile(path.join(wsDir, "demo.mp4"), "FAKE_MP4", "utf8");
    const whisperModelDir = path.join(engineConfig.modelsDir, "whisper");
    await mkdir(whisperModelDir, { recursive: true });
    await writeFile(path.join(whisperModelDir, "ggml-small.bin"), "FAKE_MODEL");

    let whisperCalls = 0;
    let muxCalls = 0;
    let lastMuxSubContent = "";

    const bundle = createLocalRuntimeApp({
      workspace,
      engineConfig,
      host: "127.0.0.1",
      port: 4173,
      deps: {
        cli: {
          findInPathFn: async () => null,
        },
        ffmpeg: {
          findInPath: async () => "/usr/bin/ffmpeg",
          isExecutable: async () => true,
          spawn: async (_exe, argv) => {
            const outPath = argv[argv.length - 1]!;
            if (outPath.endsWith(".wav")) {
              await writeFile(outPath, "FAKE_WAV", "utf8");
            } else if (outPath.endsWith(".mp4")) {
              muxCalls++;
              const subArg = argv.find((a) => a.endsWith(".srt"));
              if (subArg) {
                lastMuxSubContent = await readFile(subArg, "utf8");
              }
              await writeFile(outPath, "MUXED_MP4", "utf8");
            }
            return { exitCode: 0, stdout: "ffmpeg version 7.1", stderr: "" };
          },
        },
        whisper: {
          findInPath: async () => "/usr/bin/whisper-cli",
          isExecutable: async () => true,
          spawn: async (_exe, argv) => {
            const ofIdx = argv.indexOf("-of");
            if (ofIdx >= 0) {
              whisperCalls++;
              const prefix = argv[ofIdx + 1]!;
              await writeFile(
                `${prefix}.srt`,
                "1\n00:00:00,000 --> 00:00:02,000\n你好世界\n",
                "utf8",
              );
            }
            return { exitCode: 0, stdout: "", stderr: "" };
          },
        },
        ollama: {
          fetchImpl: (async (url: string | URL) => {
            if (String(url).endsWith("/api/tags")) {
              return new Response(
                JSON.stringify({ models: [{ name: "qwen2.5:7b" }] }),
                { status: 200 },
              );
            }
            return new Response(
              JSON.stringify({
                choices: [{ message: { content: '{"1":"Hello World"}' } }],
              }),
              { status: 200 },
            );
          }) as typeof fetch,
        },
      },
    });

    const authHeaders = {
      host: "127.0.0.1:4173",
      authorization: `Bearer ${bundle.token}`,
      "content-type": "application/json",
    };

    // Submit DAG recipe job
    const createRes = await bundle.app.request(
      "http://127.0.0.1:4173/api/v1/jobs",
      {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          targetType: "recipe",
          targetId: videoSubtitlesTranslateBurnRecipe.id,
          inputs: [{ relPath: "demo.mp4" }],
          recipe: videoSubtitlesTranslateBurnRecipe,
        }),
      },
    );
    expect(createRes.status).toBe(202);
    const { jobId } = (await createRes.json()) as { jobId: string };
    await bundle.jobs.get(jobId)!.donePromise;
    expect(whisperCalls).toBe(1);
    expect(muxCalls).toBe(1);

    // Fetch review manifest
    const reviewRes = await bundle.app.request(
      `http://127.0.0.1:4173/api/v1/jobs/${jobId}/review`,
      { headers: authHeaders },
    );
    expect(reviewRes.status).toBe(200);
    const { manifest } = (await reviewRes.json()) as {
      manifest: {
        items: {
          itemId: string;
          outputs: { relPath: string; kind: string }[];
        }[];
      };
    };
    const item = manifest.items[0]!;
    const subOut = item.outputs.find((o) => o.kind === "subtitles")!;
    expect(subOut).toBeDefined();

    // Editing original source input MUST be rejected (403 approval_required)
    const badEdit = await bundle.app.request(
      `http://127.0.0.1:4173/api/v1/jobs/${jobId}/items/${item.itemId}/artifact`,
      {
        method: "PUT",
        headers: authHeaders,
        body: JSON.stringify({ relPath: "demo.mp4", content: "HACKED" }),
      },
    );
    expect(badEdit.status).toBe(403);

    // Editing translated subtitle output succeeds
    const editedSrt =
      "1\n00:00:00,000 --> 00:00:02,000\n你好世界\nHello Dabang Edited\n";
    const goodEdit = await bundle.app.request(
      `http://127.0.0.1:4173/api/v1/jobs/${jobId}/items/${item.itemId}/artifact`,
      {
        method: "PUT",
        headers: authHeaders,
        body: JSON.stringify({ relPath: subOut.relPath, content: editedSrt }),
      },
    );
    expect(goodEdit.status).toBe(200);

    // Partial rerun starting from `mux` MUST NOT rerun whisper, and MUST pick up edited subtitles!
    const rerunRes = await bundle.app.request(
      `http://127.0.0.1:4173/api/v1/jobs/${jobId}/items/${item.itemId}/rerun`,
      {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ fromStepId: "mux" }),
      },
    );
    expect(rerunRes.status).toBe(200);
    expect(whisperCalls).toBe(1);
    expect(muxCalls).toBe(2);
    expect(lastMuxSubContent).toContain("Hello Dabang Edited");
  });

  it("expands globs safely inside workspace while skipping dabang-output", async () => {
    const { wsDir, workspace } = await makeTempEnv();
    await mkdir(path.join(wsDir, "raw"), { recursive: true });
    await mkdir(path.join(wsDir, "dabang-output", "old"), { recursive: true });
    await writeFile(path.join(wsDir, "a.mp4"), "1");
    await writeFile(path.join(wsDir, "raw", "b.mp4"), "2");
    await writeFile(path.join(wsDir, "dabang-output", "old", "c.mp4"), "3");

    const found = await workspace.expandGlobs(["**/*.mp4"]);
    expect(found).toEqual(["a.mp4", "raw/b.mp4"]);

    const trustStore = new TrustStore(path.join(wsDir, ".home"));
    await trustStore.load();
    expect(trustStore.list()).toEqual([]);
  });
});
