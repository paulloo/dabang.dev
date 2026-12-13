import { mkdtemp, rm } from "node:fs/promises";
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

describe("Local Runtime builtin recipe library filtering", () => {
  it("excludes browser-only templates like amazon-main and includes native & starter recipes", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "dabang-builtins-"));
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
      authToken: "builtin-test-token",
    });

    const listRes = await bundle.app.request(
      "http://127.0.0.1:4173/api/v1/recipes",
      {
        headers: {
          Host: "127.0.0.1:4173",
          Authorization: "Bearer builtin-test-token",
        },
      },
    );
    expect(listRes.status).toBe(200);
    const data = (await listRes.json()) as {
      builtins: { id: string; name: string; stepCount: number }[];
    };
    const ids = data.builtins.map((b) => b.id);

    // Browser-only templates must NOT leak into Local Runtime's Recipe Library.
    expect(ids).not.toContain("amazon-main");
    expect(ids).not.toContain("tiktok-shop");

    // Native & bundled starter recipes MUST be available and inspectable.
    expect(ids).toContain("video-subtitles-translate-burn");
    expect(ids).toContain("video-subtitles-local");
    expect(ids).toContain("audio-meeting-notes");
    expect(ids).toContain("image-batch-webp-watermark");
    expect(ids).toContain("docs-to-markdown-digest");
    expect(ids).toContain("image-ocr-summary");
    expect(ids).toContain("pdf-ocr-optimize");

    // Verify a bundled starter recipe can be fetched by ID with valid YAML.
    const detailRes = await bundle.app.request(
      "http://127.0.0.1:4173/api/v1/recipes/image-batch-webp-watermark",
      {
        headers: {
          Host: "127.0.0.1:4173",
          Authorization: "Bearer builtin-test-token",
        },
      },
    );
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as {
      id: string;
      yaml: string;
      recipe: { id: string };
    };
    expect(detail.id).toBe("image-batch-webp-watermark");
    expect(detail.recipe.id).toBe("image-batch-webp-watermark");
    expect(detail.yaml).toContain("imagemagick.convert");
  });
});
