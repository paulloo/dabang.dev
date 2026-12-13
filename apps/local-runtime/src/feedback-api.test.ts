import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { LocalEngineConfig } from "@repo/local-engines";
import { WorkspaceGuard } from "./security/workspace-guard";
import { createLocalRuntimeApp } from "./server/app";

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe("Local Runtime /api/feedback & zero-telemetry stubs", () => {
  it("persists authenticated feedback locally to ~/.dabang/feedback.jsonl and rejects unauthenticated requests", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "dabang-feedback-"));
    tempDirs.push(tmp);
    const workspace = await WorkspaceGuard.create([tmp]);
    const engineConfig: LocalEngineConfig = {
      homeDir: tmp,
      enginesDir: path.join(tmp, "engines"),
      modelsDir: path.join(tmp, "models"),
      llmEndpoints: [],
    };
    const bundle = createLocalRuntimeApp({
      workspace,
      engineConfig,
      host: "127.0.0.1",
      port: 4173,
      authToken: "feedback-test-token",
    });

    const unauth = await bundle.app.request(
      "http://127.0.0.1:4173/api/feedback",
      {
        method: "POST",
        headers: {
          Host: "127.0.0.1:4173",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          category: "bug",
          message: "Should fail without bearer token",
          page: "/engines",
          locale: "en",
        }),
      },
    );
    expect(unauth.status).toBe(401);

    const ok = await bundle.app.request("http://127.0.0.1:4173/api/feedback", {
      method: "POST",
      headers: {
        Host: "127.0.0.1:4173",
        Authorization: "Bearer feedback-test-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        category: "idea",
        message: "Add a shortcut to open the last review job",
        page: "/recipes",
        locale: "zh",
        contact: "@paulloo",
      }),
    });
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as {
      ok: boolean;
      mode: string;
      savedPath: string;
    };
    expect(body.ok).toBe(true);
    expect(body.mode).toBe("local");

    const lines = (await readFile(body.savedPath, "utf8")).trim().split("\n");
    expect(lines).toHaveLength(1);
    const saved = JSON.parse(lines[0]!) as {
      category: string;
      message: string;
      page: string;
      locale: string;
      contact?: string;
    };
    expect(saved.category).toBe("idea");
    expect(saved.message).toBe("Add a shortcut to open the last review job");
    expect(saved.page).toBe("/recipes");
    expect(saved.contact).toBe("@paulloo");

    const telemetry = await bundle.app.request("http://127.0.0.1:4173/e", {
      method: "POST",
      headers: { Host: "127.0.0.1:4173" },
      body: "{}",
    });
    expect(telemetry.status).toBe(204);

    const clientLogs = await bundle.app.request(
      "http://127.0.0.1:4173/api/client-logs",
      {
        method: "POST",
        headers: { Host: "127.0.0.1:4173" },
        body: "{}",
      },
    );
    expect(clientLogs.status).toBe(204);
  });
});
