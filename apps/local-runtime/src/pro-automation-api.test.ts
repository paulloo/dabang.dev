import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { LocalEngineConfig } from "@repo/local-engines";
import type { RecipeV2 } from "@repo/workflow-core";
import type { PublicJwk } from "./license/offline-verify";
import { WorkspaceGuard } from "./security/workspace-guard";
import { createLocalRuntimeApp } from "./server/app";

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function base64UrlEncode(input: Uint8Array | string): string {
  const buf =
    typeof input === "string" ? Buffer.from(input, "utf8") : Buffer.from(input);
  return buf
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

async function createSignedProToken(): Promise<{
  publicJwk: PublicJwk;
  token: string;
}> {
  const kid = "pro-api-test-1";
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const pub = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const publicJwk: PublicJwk = { ...pub, kid };
  const header = base64UrlEncode(JSON.stringify({ alg: "ES256", kid }));
  const payload = base64UrlEncode(
    JSON.stringify({
      v: 1,
      key: "DABANG-PRO-TEST-9999",
      instanceId: "inst_api_test",
      productId: "prod_dabang_pro",
      mode: "prod",
      iat: Math.floor(Date.now() / 1000),
    }),
  );
  const sig = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    pair.privateKey,
    new TextEncoder().encode(`${header}.${payload}`),
  );
  return {
    publicJwk,
    token: `${header}.${payload}.${base64UrlEncode(new Uint8Array(sig))}`,
  };
}

function makeRecipe(id: string): RecipeV2 {
  return {
    version: 2,
    id,
    name: `Saved ${id}`,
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

describe("Spec 021 HTTP API & MCP Integration (License, RecipeStore, Automations)", () => {
  it("handles offline Pro license sync, Free/Pro recipe library limits, MCP saved recipes, and automation dry-run/trigger", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "dabang-021-api-"));
    tempDirs.push(root);
    const wsDir = path.join(root, "ws");
    const homeDir = path.join(root, "home");
    await mkdir(path.join(wsDir, "inbox"), { recursive: true });
    await mkdir(homeDir, { recursive: true });
    await writeFile(
      path.join(wsDir, "inbox", "doc.html"),
      "<h1>Hello 021</h1>",
      "utf8",
    );

    const { publicJwk, token: proToken } = await createSignedProToken();
    const workspace = await WorkspaceGuard.create([wsDir]);
    const engineConfig: LocalEngineConfig = {
      homeDir,
      enginesDir: path.join(homeDir, "engines"),
      modelsDir: path.join(homeDir, "models"),
      llmEndpoints: ["http://127.0.0.1:11434"],
    };

    const bundle = createLocalRuntimeApp({
      workspace,
      engineConfig,
      host: "127.0.0.1",
      port: 4173,
      proPublicKeys: [publicJwk],
      proExpectedMode: "prod",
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
              await writeFile(argv[outIdx + 1]!, "# Converted 021\n", "utf8");
            }
            return { exitCode: 0, stdout: "pandoc 3.6.0", stderr: "" };
          },
        },
        ollama: {
          fetchImpl: (async () => {
            throw new Error("offline");
          }) as unknown as typeof fetch,
        },
      },
    });

    const headers = {
      host: "127.0.0.1:4173",
      authorization: `Bearer ${bundle.token}`,
      "content-type": "application/json",
    };

    // 1. Save 3 recipes under Free; 4th returns 402 recipe_limit_reached.
    for (const id of ["r1", "r2", "r3"]) {
      const res = await bundle.app.request("/api/v1/recipes", {
        method: "POST",
        headers,
        body: JSON.stringify({ recipe: makeRecipe(id), tags: ["docs"] }),
      });
      expect(res.status).toBe(201);
    }
    const fourthFree = await bundle.app.request("/api/v1/recipes", {
      method: "POST",
      headers,
      body: JSON.stringify({ recipe: makeRecipe("r4") }),
    });
    expect(fourthFree.status).toBe(402);

    // 2. Free dry-run succeeds while enabling automation returns 402.
    const dryRes = await bundle.app.request("/api/v1/automations/dry-run", {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Inbox Watch",
        enabled: false,
        recipeId: "r1",
        params: {},
        trigger: {
          type: "watch",
          rootId: "default",
          relDir: "inbox",
          glob: "*.html",
          recursive: false,
          debounceMs: 200,
          settleMs: 100,
        },
      }),
    });
    expect(dryRes.status).toBe(200);
    const dryJson = (await dryRes.json()) as {
      ok: boolean;
      preview: { matchedFiles: string[] };
    };
    expect(dryJson.preview.matchedFiles).toEqual(["inbox/doc.html"]);

    const enableFree = await bundle.app.request("/api/v1/automations", {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Inbox Watch",
        enabled: true,
        recipeId: "r1",
        params: {},
        trigger: {
          type: "watch",
          rootId: "default",
          relDir: "inbox",
          glob: "*.html",
          recursive: false,
          debounceMs: 200,
          settleMs: 100,
        },
      }),
    });
    expect(enableFree.status).toBe(402);

    // 3. Activate Pro offline via POST /api/v1/license -> unlocks 4th recipe, pack export, and active automation.
    const licRes = await bundle.app.request("/api/v1/license", {
      method: "POST",
      headers,
      body: JSON.stringify({ token: proToken }),
    });
    expect(licRes.status).toBe(200);
    const licJson = (await licRes.json()) as {
      ok: boolean;
      license: { tier: string };
    };
    expect(licJson.license.tier).toBe("pro");

    // 4. MCP dabang_save_recipe + dabang_list_recipes + dabang_run_recipe by saved ID.
    const mcpSave = await bundle.app.request("/mcp", {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "dabang_save_recipe",
          arguments: { recipe: makeRecipe("mcp-saved-4"), tags: ["mcp"] },
        },
      }),
    });
    expect(mcpSave.status).toBe(200);
    const mcpSaveJson = (await mcpSave.json()) as {
      result: { isError?: boolean; content: { text: string }[] };
    };
    expect(mcpSaveJson.result.isError).toBeFalsy();
    expect(JSON.parse(mcpSaveJson.result.content[0]!.text).id).toBe(
      "mcp-saved-4",
    );

    const mcpList = await bundle.app.request("/mcp", {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "dabang_list_recipes", arguments: {} },
      }),
    });
    const mcpListJson = (await mcpList.json()) as {
      result: { content: { text: string }[] };
    };
    const listed = JSON.parse(mcpListJson.result.content[0]!.text) as {
      tier: string;
      saved: { id: string }[];
    };
    expect(listed.tier).toBe("pro");
    expect(listed.saved.map((r) => r.id)).toContain("mcp-saved-4");

    // 5. Create & trigger automation under Pro.
    const createAuto = await bundle.app.request("/api/v1/automations", {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Pro Watch",
        enabled: true,
        recipeId: "mcp-saved-4",
        params: {},
        trigger: {
          type: "watch",
          rootId: "default",
          relDir: "inbox",
          glob: "*.html",
          recursive: false,
          debounceMs: 200,
          settleMs: 100,
        },
      }),
    });
    expect(createAuto.status).toBe(201);
    const createdAuto = (await createAuto.json()) as { rule: { id: string } };

    const trig = await bundle.app.request(
      `/api/v1/automations/${createdAuto.rule.id}/trigger`,
      { method: "POST", headers },
    );
    expect(trig.status).toBe(200);
    const trigJson = (await trig.json()) as {
      record: { status: string; jobId?: string; reviewUrl?: string };
    };
    expect(trigJson.record.status).toBe("triggered");
    expect(trigJson.record.reviewUrl).toContain("/review/");
    if (trigJson.record.jobId) {
      await bundle.jobs.get(trigJson.record.jobId)?.donePromise;
    }

    await bundle.automations.shutdown();
  });
});
