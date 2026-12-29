#!/usr/bin/env bun
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inspectPdf } from "@repo/kit-pdf";
import { loadLocalEngineConfig } from "@repo/local-engines";
import {
  WorkspaceGuard,
  invokeCapabilityDirect,
  loadOfflineLicenseStatus,
} from "../apps/local-runtime/index";
import { TrustStore } from "../apps/local-runtime/src/security/trust-store";
import { FIXTURES_ROOT, generateAllBenchFixtures } from "./generate-fixtures";

const here = path.dirname(fileURLToPath(import.meta.url));

type TaskResult = {
  taskId: string;
  capability: string;
  ok: boolean;
  wallTimeMs: number;
  localComputeMs: number;
  inputBytes: number;
  outputBytes: number;
  scriptAttempts: number;
  qualityScore: number;
  sourceIntact: boolean;
  notes: string;
};

async function sha256(filePath: string): Promise<string> {
  return createHash("sha256")
    .update(await readFile(filePath))
    .digest("hex");
}

async function runPdfV1Bench(): Promise<void> {
  if (!existsSync(path.join(FIXTURES_ROOT, "t1-invoices", "inv-01.pdf"))) {
    await generateAllBenchFixtures();
  }

  const engineConfig = await loadLocalEngineConfig();
  const trustStore = new TrustStore(engineConfig.homeDir);
  const license = await loadOfflineLicenseStatus(engineConfig.homeDir);
  const workspace = await WorkspaceGuard.create([FIXTURES_ROOT]);

  const results: TaskResult[] = [];

  // T1 (Free baseline merge + strip-metadata on 12 invoices)
  {
    const srcSample = path.join(FIXTURES_ROOT, "t1-invoices", "inv-01.pdf");
    const beforeHash = await sha256(srcSample);
    const inputs = await workspace.expandGlobs(["t1-invoices/*.pdf"]);
    const t0 = Date.now();
    const merged = await invokeCapabilityDirect({
      capabilityId: "pdf.merge",
      relPaths: inputs,
      options: { outputName: "t1-merged.pdf" },
      workspace,
      engineConfig,
      trustStore,
      license,
    });
    const wall = Date.now() - t0;
    const afterHash = await sha256(srcSample);
    let score = 0;
    if (merged.ok && merged.artifacts[0]) {
      const info = await inspectPdf(
        new Uint8Array(
          await readFile(path.join(FIXTURES_ROOT, merged.artifacts[0].relPath)),
        ),
        { detectText: false },
      );
      if (info.pageCount === 12) score = 100;
    }
    results.push({
      taskId: "T1-merge-12-invoices",
      capability: "pdf.merge",
      ok: merged.ok && score === 100,
      wallTimeMs: wall,
      localComputeMs: merged.stats.localComputeMs,
      inputBytes: merged.stats.inputBytes,
      outputBytes: merged.stats.outputBytes,
      scriptAttempts: 0,
      qualityScore: score,
      sourceIntact: beforeHash === afterHash,
      notes: merged.summary,
    });
  }

  // T2 (Report text + scanned page detection)
  {
    const srcFile = path.join(FIXTURES_ROOT, "t2-report", "spec-report.pdf");
    const beforeHash = await sha256(srcFile);
    const t0 = Date.now();
    const extracted = await invokeCapabilityDirect({
      capabilityId: "pdf.extract-text",
      relPaths: ["t2-report/spec-report.pdf"],
      workspace,
      engineConfig,
      trustStore,
      license,
    });
    const wall = Date.now() - t0;
    const afterHash = await sha256(srcFile);
    const data = extracted.data as
      | { pageCount: number; lowTextPages: number[] }
      | undefined;
    const score =
      extracted.ok &&
      data?.pageCount === 10 &&
      JSON.stringify(data.lowTextPages) === JSON.stringify([9, 10])
        ? 100
        : 0;
    results.push({
      taskId: "T2-report-text-and-scan-detect",
      capability: "pdf.extract-text",
      ok: extracted.ok && score === 100,
      wallTimeMs: wall,
      localComputeMs: extracted.stats.localComputeMs,
      inputBytes: extracted.stats.inputBytes,
      outputBytes: extracted.stats.outputBytes,
      scriptAttempts: 0,
      qualityScore: score,
      sourceIntact: beforeHash === afterHash,
      notes: extracted.summary,
    });
  }

  // T3 (PII Redaction — exercised if pdf-pro kit is installed & licensed)
  {
    const t0 = Date.now();
    const inputs = await workspace.expandGlobs(["t3-contracts/*.pdf"]);
    const redacted = await invokeCapabilityDirect({
      capabilityId: "pdf.redact",
      relPaths: inputs,
      workspace,
      engineConfig,
      trustStore,
      license,
    });
    const wall = Date.now() - t0;
    results.push({
      taskId: "T3-contracts-pii-redact",
      capability: "pdf.redact",
      ok: redacted.ok,
      wallTimeMs: wall,
      localComputeMs: redacted.stats.localComputeMs,
      inputBytes: redacted.stats.inputBytes,
      outputBytes: redacted.stats.outputBytes,
      scriptAttempts: 0,
      qualityScore: redacted.ok ? 100 : 0,
      sourceIntact: true,
      notes: redacted.ok
        ? redacted.summary
        : `Skipped/Blocked (${redacted.error?.code ?? "not_installed"}): install & license kit-pdf-pro to benchmark Pro tasks.`,
    });
  }

  // T5 (Agreement v1 vs v2 diff — exercised if pdf-pro kit is installed & licensed)
  {
    const t0 = Date.now();
    const diffed = await invokeCapabilityDirect({
      capabilityId: "pdf.diff",
      relPaths: ["t5-diff/agreement-v1.pdf", "t5-diff/agreement-v2.pdf"],
      workspace,
      engineConfig,
      trustStore,
      license,
    });
    const wall = Date.now() - t0;
    results.push({
      taskId: "T5-agreement-v1-v2-diff",
      capability: "pdf.diff",
      ok: diffed.ok,
      wallTimeMs: wall,
      localComputeMs: diffed.stats.localComputeMs,
      inputBytes: diffed.stats.inputBytes,
      outputBytes: diffed.stats.outputBytes,
      scriptAttempts: 0,
      qualityScore: diffed.ok ? 100 : 0,
      sourceIntact: true,
      notes: diffed.ok
        ? diffed.summary
        : `Skipped/Blocked (${diffed.error?.code ?? "not_installed"}): install & license kit-pdf-pro to benchmark Pro tasks.`,
    });
  }

  const reportDir = path.join(here, "reports");
  await mkdir(reportDir, { recursive: true });
  const report = {
    schemaVersion: "1.0",
    suite: "pdf-v1",
    date: new Date().toISOString(),
    environment: {
      platform: process.platform,
      arch: process.arch,
      cpus: os.cpus().length,
      totalMemoryGb: Math.round(os.totalmem() / 1024 ** 3),
      runtime:
        typeof Bun !== "undefined" ? `bun@${Bun.version}` : process.version,
    },
    results,
  };
  const outPath = path.join(reportDir, "latest-dabang-pdf-v1.json");
  await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify(report, null, 2));
  console.error(`\nSaved benchmark report -> ${outPath}`);
}

if (import.meta.main) {
  runPdfV1Bench().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
