// Subpath entry kept separate from main/browser bundles so app.dabang.dev pays 0 bytes for YAML parsing.
export {
  parseRecipeText,
  stringifyRecipeYaml,
  type ParseRecipeTextResult,
} from "./src/recipe-yaml";
