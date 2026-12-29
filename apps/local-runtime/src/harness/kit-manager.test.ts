import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { codeOf } from "@repo/workflow-core";
import {
  installKitFromSource,
  listInstalledKitSummaries,
  removeInstalledKit,
} from "./kit-manager";

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

const SAMPLE_KIT_SOURCE = `
export const kitManifest = {
  schemaVersion: 1,
  id: "demo-pro",
  name: "Demo Commercial Kit",
  version: "1.0.0",
  description: "Test external kit",
  license: "Commercial",
  capabilities: [
    {
      id: "demo.ping",
      kit: "demo",
      cliAlias: "ping",
      title: "Demo Ping",
      description: "Returns pong",
      entitlement: "pdf-pro",
      inputMode: "per-file",
      input: "file-ref",
      output: "json",
      requiredEngines: [],
      permissions: { filesystem: "read-only", network: "none" },
      optionsSchema: { safeParse: (v) => ({ success: true, data: v ?? {} }) },
      async execute() {
        return { value: { kind: "json", name: "pong.json", data: { pong: true } }, summary: "pong" };
      },
    },
  ],
};
`;

describe("Open-Core Kit Manager (install / list / sha256 / remove)", () => {
  it("installs a local kit bundle with SHA-256 verification, lists it, and removes it cleanly", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "dabang-kit-mgr-"));
    tempDirs.push(tmp);
    const homeDir = path.join(tmp, "home");
    const bundleFile = path.join(tmp, "demo-pro.mjs");
    await writeFile(bundleFile, SAMPLE_KIT_SOURCE, "utf8");
    const expectedSha256 = createHash("sha256")
      .update(Buffer.from(SAMPLE_KIT_SOURCE, "utf8"))
      .digest("hex");

    // Reject mismatched SHA-256
    await expect(
      installKitFromSource({
        homeDir,
        source: bundleFile,
        expectedSha256: "0".repeat(64),
      }),
    ).rejects.toSatisfy((err: unknown) => codeOf(err) === "checksum_mismatch");

    // Install with valid SHA-256
    const installed = await installKitFromSource({
      homeDir,
      source: bundleFile,
      expectedSha256,
    });
    expect(installed.id).toBe("demo-pro");
    expect(installed.sha256).toBe(expectedSha256);
    expect(installed.capabilities).toEqual(["demo.ping"]);

    // List includes builtins (pdf, image) + installed user-kit (demo-pro)
    const listed = await listInstalledKitSummaries(homeDir);
    const ids = listed.kits.map((k) => k.id);
    expect(ids).toContain("pdf");
    expect(ids).toContain("image");
    expect(ids).toContain("demo-pro");

    // Remove deletes cleanly
    expect(await removeInstalledKit(homeDir, "demo-pro")).toBe(true);
    expect(await removeInstalledKit(homeDir, "demo-pro")).toBe(false);
    const afterRemove = await listInstalledKitSummaries(homeDir);
    expect(afterRemove.kits.map((k) => k.id)).not.toContain("demo-pro");
  });

  it("supports authenticated remote URL install over loopback/HTTPS and rejects plain remote HTTP", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "dabang-kit-http-"));
    tempDirs.push(tmp);
    const homeDir = path.join(tmp, "home");

    await expect(
      installKitFromSource({
        homeDir,
        source: "http://evil.example/kit.mjs",
      }),
    ).rejects.toSatisfy((err: unknown) => codeOf(err) === "forbidden_network");

    let seenAuth = "";
    const meta = await installKitFromSource({
      homeDir,
      source: "https://app.dabang.dev/api/pro/kits/demo-pro",
      authToken: "es256.test.token",
      fetchImpl: (async (_url, init) => {
        seenAuth =
          (init?.headers as Record<string, string>)?.authorization ?? "";
        return new Response(SAMPLE_KIT_SOURCE, { status: 200 });
      }) as typeof fetch,
    });
    expect(seenAuth).toBe("Bearer es256.test.token");
    expect(meta.id).toBe("demo-pro");
  });

  it("installs multi-file remote kits by short-name (e.g. `dabang kit install demo-pro`) with per-file SHA-256 verification", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "dabang-kit-short-"));
    tempDirs.push(tmp);
    const homeDir = path.join(tmp, "home");
    const workerSrc = "export const worker = true;";
    const entryHash = createHash("sha256")
      .update(Buffer.from(SAMPLE_KIT_SOURCE, "utf8"))
      .digest("hex");
    const workerHash = createHash("sha256")
      .update(Buffer.from(workerSrc, "utf8"))
      .digest("hex");

    // Missing license token -> license_required
    await expect(
      installKitFromSource({
        homeDir,
        source: "demo-pro",
      }),
    ).rejects.toSatisfy((err: unknown) => codeOf(err) === "license_required");

    const meta = await installKitFromSource({
      homeDir,
      source: "demo-pro",
      authToken: "es256.jws.v2",
      registryBaseUrl: "https://app.dabang.dev/api/pro/kits",
      fetchImpl: (async (url) => {
        const s = String(url);
        if (s.endsWith("/demo-pro/manifest")) {
          return new Response(
            JSON.stringify({
              schemaVersion: 1,
              id: "demo-pro",
              version: "1.0.0",
              files: [
                { name: "index.mjs", sha256: entryHash },
                { name: "pdf.worker.mjs", sha256: workerHash },
              ],
            }),
            { status: 200 },
          );
        }
        if (s.endsWith("/demo-pro/files/index.mjs")) {
          return new Response(SAMPLE_KIT_SOURCE, { status: 200 });
        }
        if (s.endsWith("/demo-pro/files/pdf.worker.mjs")) {
          return new Response(workerSrc, { status: 200 });
        }
        return new Response("not found", { status: 404 });
      }) as typeof fetch,
    });
    expect(meta.id).toBe("demo-pro");
    expect(meta.sha256).toBe(entryHash);
  });
});
