import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { recipeV2Schema, type RecipeV2 } from "./recipe";

export type ParseRecipeTextResult =
  | { ok: true; data: unknown; format: "yaml" | "json" }
  | { ok: false; message: string; format: "yaml" | "json" };

/** Parses raw YAML or JSON text into an unvalidated JS object (no Node/fs deps). */
export function parseRecipeText(
  raw: string,
  hint?: "yaml" | "json",
): ParseRecipeTextResult {
  const trimmed = raw.trim();
  const format: "yaml" | "json" =
    hint ?? (trimmed.startsWith("{") ? "json" : "yaml");
  if (!trimmed) {
    return { ok: false, message: "Recipe document is empty.", format };
  }
  try {
    const data =
      format === "json" ? (JSON.parse(trimmed) as unknown) : parseYaml(trimmed);
    if (!data || typeof data !== "object") {
      return {
        ok: false,
        message: "Recipe root must be a YAML/JSON object.",
        format,
      };
    }
    return { ok: true, data, format };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
      format,
    };
  }
}

export function stringifyRecipeYaml(recipe: RecipeV2): string {
  const validated = recipeV2Schema.parse(recipe);
  return stringifyYaml(validated, { lineWidth: 100 });
}
