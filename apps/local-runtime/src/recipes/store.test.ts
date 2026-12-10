import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { codeOf, type RecipeV2 } from "@repo/workflow-core";
import type { ProLicenseStatus } from "../license/offline-verify";
import { RecipeStore } from "./store";

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function makeRecipe(id: string, name = `Recipe ${id}`): RecipeV2 {
  return {
    version: 2,
    id,
    name,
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

const FREE: ProLicenseStatus = { tier: "free" };
const PRO: ProLicenseStatus = { tier: "pro", mode: "prod", instanceId: "i1" };

describe("RecipeStore (Saved Recipe Library & Portable Pack v1)", () => {
  it("enforces Free 3-recipe cap on new saves while allowing updates, deletes, and Pro unlimited saves", async () => {
    const home = await mkdtemp(path.join(os.tmpdir(), "dabang-recipes-"));
    tempDirs.push(home);
    const store = new RecipeStore(home);

    await store.save({
      recipe: makeRecipe("r1"),
      tags: ["docs"],
      license: FREE,
    });
    await store.save({
      recipe: makeRecipe("r2"),
      tags: ["docs"],
      license: FREE,
    });
    await store.save({
      recipe: makeRecipe("r3"),
      tags: ["media"],
      license: FREE,
    });
    expect((await store.list()).map((r) => r.id).sort()).toEqual([
      "r1",
      "r2",
      "r3",
    ]);

    // Updating an existing saved recipe stays free even at the 3-recipe limit.
    const updated = await store.save({
      recipe: makeRecipe("r2", "Updated R2"),
      tags: ["updated"],
      license: FREE,
    });
    expect(updated.name).toBe("Updated R2");

    // Saving a 4th distinct recipe under Free fails with recipe_limit_reached.
    await expect(
      store.save({ recipe: makeRecipe("r4"), license: FREE }),
    ).rejects.toThrow(/wf:recipe_limit_reached/);

    // Upgrading to Pro unlocks unlimited saves.
    await store.save({ recipe: makeRecipe("r4"), tags: ["pro"], license: PRO });
    expect((await store.list()).length).toBe(4);

    // Deleting brings Free back under limit.
    expect(await store.delete("r4")).toBe(true);
    expect(await store.delete("r3")).toBe(true);
    await store.save({ recipe: makeRecipe("r5"), license: FREE });
    expect((await store.list()).length).toBe(3);
  });

  it("exports and imports signed-checksum portable recipe packs under Pro and blocks tampered packs", async () => {
    const homeA = await mkdtemp(path.join(os.tmpdir(), "dabang-pack-a-"));
    const homeB = await mkdtemp(path.join(os.tmpdir(), "dabang-pack-b-"));
    tempDirs.push(homeA, homeB);

    const storeA = new RecipeStore(homeA);
    const storeB = new RecipeStore(homeB);

    await storeA.save({
      recipe: makeRecipe("doc-brief"),
      tags: ["docs", "offline"],
      sourceJobId: "job_123",
      license: PRO,
    });

    // Free cannot export portable pack.
    await expect(storeA.exportPack({ license: FREE })).rejects.toThrow(
      /wf:pro_required/,
    );

    const pack = await storeA.exportPack({ license: PRO });
    expect(pack.apiVersion).toBe("dabang.dev/recipe-pack/v1");
    expect(pack.recipes).toHaveLength(1);

    // Tampered pack fails checksum verification.
    try {
      await storeB.importPack({
        pack: { ...pack, checksumSha256: "0".repeat(64) },
        license: PRO,
      });
      throw new Error("should have thrown");
    } catch (err) {
      expect(codeOf(err)).toBe("checksum_mismatch");
    }

    // Valid import succeeds and skips on second import when strategy="skip".
    const res1 = await storeB.importPack({ pack, license: PRO });
    expect(res1).toEqual({ imported: ["doc-brief"], skipped: [], failed: [] });

    const res2 = await storeB.importPack({
      pack,
      strategy: "skip",
      license: PRO,
    });
    expect(res2).toEqual({ imported: [], skipped: ["doc-brief"], failed: [] });

    const loaded = await storeB.get("doc-brief");
    expect(loaded?.tags).toEqual(["docs", "offline"]);
    expect(loaded?.sourceJobId).toBe("job_123");
  });
});
