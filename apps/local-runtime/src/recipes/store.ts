import { createHash } from "node:crypto";
import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  failure,
  recipeV2Schema,
  type RecipeV2,
  type RecipeValidationResult,
} from "@repo/workflow-core";
import {
  parseRecipeText,
  stringifyRecipeYaml,
} from "@repo/workflow-core/recipe-yaml";
import { z } from "zod";
import {
  FREE_SAVED_RECIPE_LIMIT,
  isProActive,
  type ProLicenseStatus,
} from "../license/offline-verify";

const SAFE_RECIPE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const INDEX_FILE = "recipes-index.json";

const recipeMetaEntrySchema = z.object({
  id: z.string().regex(SAFE_RECIPE_ID_RE),
  name: z.string().min(1),
  description: z.string().optional(),
  tags: z.array(z.string().min(1).max(32)).max(16).default([]),
  sourceJobId: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const recipeIndexFileSchema = z.object({
  version: z.literal(1),
  entries: z.record(z.string(), recipeMetaEntrySchema).default({}),
});

export type SavedRecipeMeta = z.infer<typeof recipeMetaEntrySchema>;

export type SavedRecipeSummary = SavedRecipeMeta & {
  filePath: string;
  stepCount: number;
};

export type SavedRecipeDetail = SavedRecipeSummary & {
  recipe: RecipeV2;
  yaml: string;
};

export const recipePackV1Schema = z.object({
  apiVersion: z.literal("dabang.dev/recipe-pack/v1"),
  exportedAt: z.string(),
  checksumSha256: z.string().length(64),
  recipes: z
    .array(
      z.object({
        id: z.string().regex(SAFE_RECIPE_ID_RE),
        tags: z.array(z.string().min(1).max(32)).default([]),
        sourceJobId: z.string().optional(),
        yaml: z.string().min(1),
      }),
    )
    .min(1),
});

export type RecipePackV1 = z.infer<typeof recipePackV1Schema>;

export type RecipePackImportResult = {
  imported: string[];
  skipped: string[];
  failed: { id: string; reason: string }[];
};

function computePackChecksum(
  recipes: readonly { id: string; tags: readonly string[]; yaml: string }[],
): string {
  const canonical = recipes.map((r) => ({
    id: r.id,
    tags: [...r.tags],
    yaml: r.yaml,
  }));
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

function assertSafeRecipeId(id: string): void {
  if (!SAFE_RECIPE_ID_RE.test(id)) {
    throw failure("invalid_workflow");
  }
}

export function resolveRecipesDir(
  homeDir: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return env.DABANG_RECIPES_DIR?.trim()
    ? path.resolve(env.DABANG_RECIPES_DIR.trim())
    : path.join(homeDir, "recipes");
}

/**
 * Local-first Saved Recipe library (`~/.dabang/recipes/*.recipe.yaml` or `DABANG_RECIPES_DIR`).
 * Free tier allows up to 3 saved recipes (updates/deletes & running external files are always free);
 * Pro unlocks unlimited saved recipes and portable pack export/import.
 */
export class RecipeStore {
  readonly dir: string;

  constructor(
    homeDir: string,
    options?: { dirOverride?: string; env?: NodeJS.ProcessEnv },
  ) {
    this.dir = options?.dirOverride ?? resolveRecipesDir(homeDir, options?.env);
  }

  private recipePath(id: string): string {
    assertSafeRecipeId(id);
    return path.join(this.dir, `${id}.recipe.yaml`);
  }

  private indexPath(): string {
    return path.join(this.dir, INDEX_FILE);
  }

  private async readIndex(): Promise<Record<string, SavedRecipeMeta>> {
    try {
      const raw = await readFile(this.indexPath(), "utf8");
      const parsed = recipeIndexFileSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data.entries : {};
    } catch {
      return {};
    }
  }

  private async writeIndex(
    entries: Record<string, SavedRecipeMeta>,
  ): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const tmp = `${this.indexPath()}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(
      tmp,
      JSON.stringify({ version: 1, entries }, null, 2) + "\n",
      "utf8",
    );
    await rename(tmp, this.indexPath());
  }

  async list(): Promise<SavedRecipeSummary[]> {
    let files: string[];
    try {
      files = await readdir(this.dir);
    } catch {
      return [];
    }

    const index = await this.readIndex();
    const out: SavedRecipeSummary[] = [];

    for (const file of files.sort()) {
      if (!file.endsWith(".recipe.yaml")) continue;
      const filePath = path.join(this.dir, file);
      try {
        const raw = await readFile(filePath, "utf8");
        const parsedText = parseRecipeText(raw, "yaml");
        if (!parsedText.ok) continue;
        const parsed = recipeV2Schema.safeParse(parsedText.data);
        if (!parsed.success) continue;
        const recipe = parsed.data;
        const meta = index[recipe.id];
        const now = new Date().toISOString();
        out.push({
          id: recipe.id,
          name: recipe.name,
          description: recipe.description ?? meta?.description,
          tags: meta?.tags ?? [],
          sourceJobId: meta?.sourceJobId,
          createdAt: meta?.createdAt ?? now,
          updatedAt: meta?.updatedAt ?? now,
          filePath,
          stepCount: recipe.steps.length,
        });
      } catch {
        // Ignore unreadable or corrupted files in directory listing.
      }
    }

    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async get(id: string): Promise<SavedRecipeDetail | null> {
    if (!SAFE_RECIPE_ID_RE.test(id)) return null;
    const filePath = this.recipePath(id);
    try {
      const yaml = await readFile(filePath, "utf8");
      const parsedText = parseRecipeText(yaml, "yaml");
      if (!parsedText.ok) return null;
      const parsed = recipeV2Schema.safeParse(parsedText.data);
      if (!parsed.success) return null;
      const recipe = parsed.data;
      const index = await this.readIndex();
      const meta = index[recipe.id];
      const now = new Date().toISOString();
      return {
        id: recipe.id,
        name: recipe.name,
        description: recipe.description ?? meta?.description,
        tags: meta?.tags ?? [],
        sourceJobId: meta?.sourceJobId,
        createdAt: meta?.createdAt ?? now,
        updatedAt: meta?.updatedAt ?? now,
        filePath,
        stepCount: recipe.steps.length,
        recipe,
        yaml,
      };
    } catch {
      return null;
    }
  }

  async save(args: {
    recipe: RecipeV2;
    tags?: string[];
    sourceJobId?: string;
    license: ProLicenseStatus;
  }): Promise<SavedRecipeDetail> {
    const validated = recipeV2Schema.parse(args.recipe);
    assertSafeRecipeId(validated.id);

    const existingList = await this.list();
    const existing = existingList.find((r) => r.id === validated.id);
    if (
      !existing &&
      !isProActive(args.license) &&
      existingList.length >= FREE_SAVED_RECIPE_LIMIT
    ) {
      throw failure("recipe_limit_reached");
    }

    await mkdir(this.dir, { recursive: true });
    const yaml = stringifyRecipeYaml(validated);
    const filePath = this.recipePath(validated.id);
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, yaml, "utf8");
    await rename(tmp, filePath);

    const now = new Date().toISOString();
    const cleanTags = Array.from(
      new Set(
        (args.tags ?? existing?.tags ?? [])
          .map((t) => t.trim())
          .filter((t) => t.length > 0 && t.length <= 32),
      ),
    ).slice(0, 16);

    const index = await this.readIndex();
    const meta: SavedRecipeMeta = {
      id: validated.id,
      name: validated.name,
      description: validated.description,
      tags: cleanTags,
      sourceJobId: args.sourceJobId ?? existing?.sourceJobId,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    index[validated.id] = meta;
    await this.writeIndex(index);

    return {
      ...meta,
      filePath,
      stepCount: validated.steps.length,
      recipe: validated,
      yaml,
    };
  }

  async delete(id: string): Promise<boolean> {
    if (!SAFE_RECIPE_ID_RE.test(id)) return false;
    const existing = await this.get(id);
    if (!existing) return false;
    await rm(this.recipePath(id), { force: true });
    const index = await this.readIndex();
    delete index[id];
    await this.writeIndex(index);
    return true;
  }

  async exportPack(args: {
    ids?: readonly string[];
    license: ProLicenseStatus;
  }): Promise<RecipePackV1> {
    if (!isProActive(args.license)) {
      throw failure("pro_required");
    }
    const all = await this.list();
    const selectedIds =
      args.ids && args.ids.length > 0 ? args.ids : all.map((r) => r.id);

    const recipes: RecipePackV1["recipes"] = [];
    for (const id of selectedIds) {
      const detail = await this.get(id);
      if (!detail) continue;
      recipes.push({
        id: detail.id,
        tags: detail.tags,
        sourceJobId: detail.sourceJobId,
        yaml: detail.yaml,
      });
    }
    if (recipes.length === 0) {
      throw failure("invalid_workflow");
    }
    return {
      apiVersion: "dabang.dev/recipe-pack/v1",
      exportedAt: new Date().toISOString(),
      checksumSha256: computePackChecksum(recipes),
      recipes,
    };
  }

  async importPack(args: {
    pack: unknown;
    strategy?: "skip" | "overwrite";
    license: ProLicenseStatus;
    validate?: (recipe: RecipeV2) => Promise<RecipeValidationResult>;
  }): Promise<RecipePackImportResult> {
    if (!isProActive(args.license)) {
      throw failure("pro_required");
    }
    const parsedPack = recipePackV1Schema.safeParse(args.pack);
    if (!parsedPack.success) {
      throw failure("invalid_workflow");
    }
    const expectedChecksum = computePackChecksum(parsedPack.data.recipes);
    if (expectedChecksum !== parsedPack.data.checksumSha256) {
      throw failure("checksum_mismatch");
    }

    const strategy = args.strategy ?? "skip";
    const result: RecipePackImportResult = {
      imported: [],
      skipped: [],
      failed: [],
    };

    for (const entry of parsedPack.data.recipes) {
      const existing = await this.get(entry.id);
      if (existing && strategy === "skip") {
        result.skipped.push(entry.id);
        continue;
      }
      const parsedYaml = parseRecipeText(entry.yaml, "yaml");
      if (!parsedYaml.ok) {
        result.failed.push({ id: entry.id, reason: parsedYaml.message });
        continue;
      }
      const parsedRecipe = recipeV2Schema.safeParse(parsedYaml.data);
      if (!parsedRecipe.success) {
        result.failed.push({
          id: entry.id,
          reason: parsedRecipe.error.issues.map((i) => i.message).join("; "),
        });
        continue;
      }
      if (args.validate) {
        const report = await args.validate(parsedRecipe.data);
        if (!report.ok) {
          result.failed.push({
            id: entry.id,
            reason: report.diagnostics
              .map((d) => `${d.code}: ${d.hint}`)
              .join("; "),
          });
          continue;
        }
      }
      await this.save({
        recipe: { ...parsedRecipe.data, id: entry.id },
        tags: entry.tags,
        sourceJobId: entry.sourceJobId,
        license: args.license,
      });
      result.imported.push(entry.id);
    }

    return result;
  }
}
