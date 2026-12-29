import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { inspectPdf } from "@repo/kit-pdf";
import type { LocalEngineConfig } from "@repo/local-engines";
import {
  CLI_EXIT_CODES,
  executionResultEnvelopeSchema,
  type KitManifest,
  type RecipeV2,
} from "@repo/workflow-core";
import { parseCliArgs } from "./config";
import {
  buildHarnessCatalog,
  findCapabilityByCliAlias,
  invokeCapabilityDirect,
} from "./harness/registry";
import { JobManager } from "./jobs/manager";
import { McpRegistryBridge } from "./mcp/registry-bridge";
import { DabangMcpServer } from "./mcp/server";
import { TrustStore } from "./security/trust-store";
import { WorkspaceGuard } from "./security/workspace-guard";
import { createLocalRuntimeApp } from "./server/app";

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

/**
 * Generates a minimal, spec-valid 1-page PDF 1.4 containing real Helvetica text
 * and optional Info dictionary metadata (zero external devDeps needed).
 */
function buildMinimalPdf(
  text: string,
  meta?: { title?: string; author?: string },
): Uint8Array {
  const escaped = text
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
  const stream = `BT\n/F1 14 Tf\n48 760 Td\n(${escaped}) Tj\nET\n`;
  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    `5 0 obj\n<< /Length ${Buffer.byteLength(stream, "utf8")} >>\nstream\n${stream}endstream\nendobj\n`,
  ];
  let infoRef = "";
  if (meta?.title || meta?.author) {
    const entries: string[] = [];
    if (meta.title) entries.push(`/Title (${meta.title})`);
    if (meta.author) entries.push(`/Author (${meta.author})`);
    objects.push(`6 0 obj\n<< ${entries.join(" ")} >>\nendobj\n`);
    infoRef = " /Info 6 0 R";
  }

  let body = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, "utf8"));
    body += obj;
  }
  const xrefPos = Buffer.byteLength(body, "utf8");
  body += `xref\n0 ${objects.length + 1}\n`;
  body += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i++) {
    body += `${String(offsets[i]!).padStart(10, "0")} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${infoRef} >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(body, "utf8"));
}

async function makeTempEnv() {
  const root = await mkdtemp(path.join(os.tmpdir(), "dabang-kit-exec-"));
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
    llmEndpoints: ["http://127.0.0.1:11434"],
  };
  const trustStore = new TrustStore(homeDir);
  return { root, wsDir, homeDir, workspace, engineConfig, trustStore };
}

describe("Stage 2 Unified Execution Engine, PDF Kit, File-Set Batch & Dynamic MCP", () => {
  it("parses direct CLI commands (exec / pdf / image) with --opt and kebab-case flags", () => {
    const pdfCfg = parseCliArgs([
      "pdf",
      "split",
      "--dir",
      ".",
      "--input",
      "contract.pdf",
      "--range",
      "1-2,3",
      "--low-text-threshold",
      "15",
      "--json",
    ]);
    expect(pdfCfg.command).toBe("pdf");
    expect(pdfCfg.positional).toEqual(["split"]);
    expect(pdfCfg.inputs).toEqual(["contract.pdf"]);
    expect(pdfCfg.params).toEqual({ range: "1-2,3", lowTextThreshold: 15 });
    expect(pdfCfg.json).toBe(true);

    const execCfg = parseCliArgs([
      "exec",
      "pdf.merge",
      "--dir",
      ".",
      "--input",
      "*.pdf",
      "--opt",
      "outputName=combined.pdf",
      "--json",
    ]);
    expect(execCfg.command).toBe("exec");
    expect(execCfg.positional).toEqual(["pdf.merge"]);
    expect(execCfg.params).toEqual({ outputName: "combined.pdf" });
  });

  it("executes all 5 free PDF Kit capabilities via invokeCapabilityDirect returning ExecutionResultEnvelope v1", async () => {
    const { wsDir, workspace, engineConfig, trustStore } = await makeTempEnv();
    await writeFile(
      path.join(wsDir, "a.pdf"),
      buildMinimalPdf("Contract Section Alpha 1234567890", {
        title: "Confidential Agreement",
        author: "Jane Doe",
      }),
    );
    await writeFile(
      path.join(wsDir, "b.pdf"),
      buildMinimalPdf("Appendix Beta 9876543210"),
    );

    const catalog = await buildHarnessCatalog(
      workspace,
      engineConfig,
      trustStore,
      {},
      { skipEngineProbes: true },
    );
    expect(findCapabilityByCliAlias(catalog, "pdf", "merge")?.id).toBe(
      "pdf.merge",
    );

    // 1) pdf.info
    const infoEnv = await invokeCapabilityDirect({
      capabilityId: "pdf.info",
      relPaths: ["a.pdf"],
      workspace,
      engineConfig,
      trustStore,
      catalog,
    });
    expect(executionResultEnvelopeSchema.safeParse(infoEnv).success).toBe(true);
    expect(infoEnv.ok).toBe(true);
    expect(infoEnv.exitCode).toBe(0);
    expect(infoEnv.artifacts[0]?.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect((infoEnv.data as { pageCount: number }).pageCount).toBe(1);

    // 2) pdf.merge (N-to-1 file-set)
    const mergeEnv = await invokeCapabilityDirect({
      capabilityId: "pdf.merge",
      relPaths: ["a.pdf", "b.pdf"],
      options: { outputName: "merged-all.pdf" },
      workspace,
      engineConfig,
      trustStore,
      catalog,
    });
    expect(executionResultEnvelopeSchema.safeParse(mergeEnv).success).toBe(
      true,
    );
    expect(mergeEnv.ok).toBe(true);
    expect(mergeEnv.stats.inputCount).toBe(2);
    expect(mergeEnv.artifacts).toHaveLength(1);
    const mergedRel = mergeEnv.artifacts[0]!.relPath;
    const mergedBytes = new Uint8Array(
      await readFile(path.join(wsDir, mergedRel)),
    );
    const mergedInfo = await inspectPdf(mergedBytes, { detectText: false });
    expect(mergedInfo.pageCount).toBe(2);

    // 3) pdf.split (1-to-N file-set output)
    const splitEnv = await invokeCapabilityDirect({
      capabilityId: "pdf.split",
      relPaths: [mergedRel],
      options: { every: 1 },
      workspace,
      engineConfig,
      trustStore,
      catalog,
    });
    expect(splitEnv.ok).toBe(true);
    expect(splitEnv.artifacts).toHaveLength(2);
    expect(splitEnv.artifacts.every((a) => Boolean(a.sha256))).toBe(true);

    // 4) pdf.extract-text
    const textEnv = await invokeCapabilityDirect({
      capabilityId: "pdf.extract-text",
      relPaths: ["a.pdf"],
      workspace,
      engineConfig,
      trustStore,
      catalog,
    });
    expect(textEnv.ok).toBe(true);
    expect(
      (textEnv.data as { pages: { text: string }[] }).pages[0]?.text,
    ).toContain("Contract Section Alpha");

    // 5) pdf.strip-metadata
    const stripEnv = await invokeCapabilityDirect({
      capabilityId: "pdf.strip-metadata",
      relPaths: ["a.pdf"],
      workspace,
      engineConfig,
      trustStore,
      catalog,
    });
    expect(stripEnv.ok).toBe(true);
    const cleanRel = stripEnv.artifacts[0]!.relPath;
    const cleanInfo = await inspectPdf(
      new Uint8Array(await readFile(path.join(wsDir, cleanRel))),
      { detectText: false },
    );
    expect(cleanInfo.metadata.author ?? "").toBe("");
    expect(cleanInfo.metadata.title ?? "").toBe("");
  });

  it("enforces ES256 v2 entitlements on Open-Core SPI commercial kits (exitCode 4 when unlicensed)", async () => {
    const { wsDir, workspace, engineConfig, trustStore } = await makeTempEnv();
    await writeFile(
      path.join(wsDir, "doc.pdf"),
      buildMinimalPdf("Sensitive SSN 123-45-6789"),
    );

    const mockProKit: KitManifest = {
      schemaVersion: 1,
      id: "pdf-pro-mock",
      name: "Dabang PDF Pro (Mock SPI)",
      version: "0.2.0",
      description: "Mock commercial SPI kit",
      license: "Commercial",
      capabilities: [
        {
          id: "pdf.redact",
          kit: "pdf",
          cliAlias: "redact",
          title: "Redact PII",
          description: "Redact sensitive strings",
          entitlement: "pdf-pro",
          inputMode: "per-file",
          input: "file-ref",
          output: "json",
          requiredEngines: [],
          permissions: { filesystem: "workspace-write", network: "none" },
          optionsSchema: z.object({}),
          async execute() {
            return {
              value: {
                kind: "json",
                name: "audit.json",
                data: { redactedCount: 1 },
              },
              summary: "Redacted 1 match",
            };
          },
        },
      ],
    };

    // Unlicensed -> exitCode 4 + license_required
    const denied = await invokeCapabilityDirect({
      capabilityId: "pdf.redact",
      relPaths: ["doc.pdf"],
      workspace,
      engineConfig,
      trustStore,
      license: { tier: "free", entitlements: [] },
      deps: { extraKits: [mockProKit], skipUserKitsDir: true },
    });
    expect(denied.ok).toBe(false);
    expect(denied.exitCode).toBe(CLI_EXIT_CODES.AUTH_OR_LICENSE_REQUIRED);
    expect(denied.error?.code).toBe("license_required");
    expect(denied.error?.requiredEntitlement).toBe("pdf-pro");
    expect(denied.error?.upgradeUrl).toContain("pdf-pro");

    // Licensed with pdf-pro -> succeeds
    const allowed = await invokeCapabilityDirect({
      capabilityId: "pdf.redact",
      relPaths: ["doc.pdf"],
      workspace,
      engineConfig,
      trustStore,
      license: { tier: "pro", entitlements: ["pdf-pro"] },
      deps: { extraKits: [mockProKit], skipUserKitsDir: true },
    });
    expect(allowed.ok).toBe(true);
    expect(allowed.exitCode).toBe(0);
    expect((allowed.data as { redactedCount: number }).redactedCount).toBe(1);
  });

  it("supports batch: 'all' (file-set) recipes in JobManager and dynamic MCP PDF tools + Local API", async () => {
    const { wsDir, workspace, engineConfig, trustStore } = await makeTempEnv();
    await writeFile(path.join(wsDir, "01.pdf"), buildMinimalPdf("Page One"));
    await writeFile(path.join(wsDir, "02.pdf"), buildMinimalPdf("Page Two"));

    // 1) JobManager batch: "all" recipe execution
    const jobs = new JobManager(workspace, engineConfig, 1, {}, trustStore);
    const mergeRecipe: RecipeV2 = {
      version: 2,
      id: "merge-all-pdfs",
      name: "Merge All PDFs",
      inputs: {
        docs: { kind: "file-set", accept: [".pdf"], batch: "all" },
      },
      steps: [
        {
          id: "merge",
          uses: "pdf.merge",
          in: "$input.docs",
          with: { outputName: "batch-merged.pdf" },
        },
      ],
      outputs: [
        {
          from: "$steps.merge.output",
          role: "review-primary",
          mode: "isolated-dir",
        },
      ],
    };

    const { jobId } = jobs.submit({
      targetType: "recipe",
      targetId: mergeRecipe.id,
      inputs: [{ relPath: "01.pdf" }, { relPath: "02.pdf" }],
      recipe: mergeRecipe,
    });
    await jobs.get(jobId)!.donePromise;
    const manifest = await jobs.getReviewManifest(jobId);
    expect(manifest?.status).toBe("done");
    expect(manifest?.items).toHaveLength(1);
    expect(manifest?.items[0]?.status).toBe("done");
    expect(manifest?.items[0]?.outputs[0]?.name).toBe("batch-merged.pdf");
    expect(manifest?.items[0]?.outputs[0]?.sha256).toMatch(/^[a-f0-9]{64}$/);

    // 2) Dynamic MCP server lists PDF Kit + trusted declarative adapters + invokes dabang_pdf_merge
    const bridge = new McpRegistryBridge(
      workspace,
      engineConfig,
      new Map(),
      {},
      jobs,
      trustStore,
    );
    const mcp = new DabangMcpServer(bridge);
    const listResp = await mcp.handleMessage({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
    });
    const tools = (listResp?.result as { tools: { name: string }[] }).tools;
    const names = tools.map((t) => t.name);
    expect(names).toContain("dabang_list_capabilities");
    expect(names).toContain("dabang_pdf_info");
    expect(names).toContain("dabang_pdf_merge");
    expect(names).toContain("dabang_pdf_split");
    expect(names).toContain("dabang_pdf_extract_text");
    expect(names).toContain("dabang_pdf_strip_metadata");
    expect(names).toContain("dabang_qpdf_decrypt");

    const mergeResp = await mcp.handleMessage({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "dabang_pdf_merge",
        arguments: {
          inputs: ["01.pdf", "02.pdf"],
          outputName: "mcp-merged.pdf",
        },
      },
    });
    const mergePayload = JSON.parse(
      (
        mergeResp?.result as {
          content: { text: string }[];
        }
      ).content[0]!.text,
    ) as { ok: boolean; schemaVersion: string; artifacts: { name: string }[] };
    expect(mergePayload.ok).toBe(true);
    expect(mergePayload.schemaVersion).toBe("1.0");
    expect(mergePayload.artifacts[0]?.name).toBe("mcp-merged.pdf");

    // 3) Local HTTP API POST /api/v1/capabilities/pdf.info/run
    const bundle = createLocalRuntimeApp({
      workspace,
      engineConfig,
      host: "127.0.0.1",
      port: 4173,
      authToken: "kit-test-tok",
    });
    const apiRes = await bundle.app.request(
      "http://127.0.0.1:4173/api/v1/capabilities/pdf.info/run",
      {
        method: "POST",
        headers: {
          host: "127.0.0.1:4173",
          authorization: "Bearer kit-test-tok",
          "content-type": "application/json",
        },
        body: JSON.stringify({ inputs: ["01.pdf"] }),
      },
    );
    expect(apiRes.status).toBe(200);
    const apiBody = (await apiRes.json()) as {
      ok: boolean;
      schemaVersion: string;
      data: { pageCount: number };
    };
    expect(apiBody.ok).toBe(true);
    expect(apiBody.schemaVersion).toBe("1.0");
    expect(apiBody.data.pageCount).toBe(1);
  });
});
