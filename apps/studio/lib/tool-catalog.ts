import type { PluginManifest } from "@repo/plugin-sdk";

/**
 * The tool catalog is derived entirely from plugin manifests — no per-tool
 * hardcoding — so the home page scales automatically as plugins are added.
 */
export type ToolCategory =
  | "Images"
  | "Video"
  | "Audio"
  | "Documents"
  | "Data"
  | "AI"
  | "Other";

export interface CatalogEntry {
  manifest: PluginManifest;
  route: string;
  category: ToolCategory;
  /** Short human tags shown on the card, e.g. "Batch", "Local-only". */
  tags: string[];
  /** Lowercased haystack for client-side search. */
  searchText: string;
}

export interface CatalogGroup {
  category: ToolCategory;
  entries: CatalogEntry[];
}

// Display order for grouped sections. Categories with no tools are skipped.
const CATEGORY_ORDER: readonly ToolCategory[] = [
  "Images",
  "Video",
  "Audio",
  "Documents",
  "Data",
  "AI",
  "Other",
];

/** Map a manifest to a single primary category, inferred from its inputs. */
export function deriveCategory(manifest: PluginManifest): ToolCategory {
  const inputs = manifest.inputs ?? [];
  const startsWithAny = (prefix: string) =>
    inputs.some((mime) => mime.startsWith(prefix));

  if (startsWithAny("image/")) return "Images";
  if (startsWithAny("video/")) return "Video";
  if (startsWithAny("audio/")) return "Audio";
  if (
    inputs.some(
      (mime) =>
        mime === "application/pdf" ||
        mime.includes("markdown") ||
        mime.startsWith("text/"),
    )
  ) {
    return "Documents";
  }
  if (inputs.some((mime) => mime.includes("json") || mime.includes("csv"))) {
    return "Data";
  }
  if (
    (manifest.capabilities ?? []).some(
      (cap) => cap === "chat" || cap === "streaming",
    )
  ) {
    return "AI";
  }
  return "Other";
}

/** Human-facing capability/privacy tags for a tool card. */
export function deriveTags(manifest: PluginManifest): string[] {
  const tags: string[] = [];
  const caps = manifest.capabilities ?? [];
  if (caps.includes("batch")) tags.push("Batch");
  if (manifest.network === false) tags.push("Local-only");
  else if (manifest.network === "model-download-only")
    tags.push("One-time download");
  else if (manifest.network === "optional-model-download")
    tags.push("Optional model");
  if (caps.includes("offline")) tags.push("Offline");
  return tags;
}

/** Short badge label for the tool card's top-line status indicator. */
export function getNetworkBadgeLabel(network: PluginManifest["network"]): string {
  if (network === false) return "Local only";
  if (network === "model-download-only") return "One-time download";
  if (network === "optional-model-download") return "Local first";
  return "Network opt-in";
}

export function toCatalogEntry(
  manifest: PluginManifest,
  route: string,
): CatalogEntry {
  const category = deriveCategory(manifest);
  const tags = deriveTags(manifest);
  const searchText = [manifest.name, manifest.description, category, ...tags]
    .join(" ")
    .toLowerCase();
  return { manifest, route, category, tags, searchText };
}

export function buildCatalog(
  registry: readonly PluginManifest[],
  routes: Record<string, string>,
): CatalogEntry[] {
  return registry.map((manifest) =>
    toCatalogEntry(manifest, routes[manifest.id] ?? "/"),
  );
}

/** Filter by a free-text query (matched against name, description, tags). */
export function filterCatalog(
  entries: readonly CatalogEntry[],
  query: string,
): CatalogEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...entries];
  return entries.filter((entry) => entry.searchText.includes(q));
}

/** The categories actually present, in display order. */
export function presentCategories(
  entries: readonly CatalogEntry[],
): ToolCategory[] {
  const present = new Set(entries.map((entry) => entry.category));
  return CATEGORY_ORDER.filter((category) => present.has(category));
}

/** Group entries into ordered, non-empty category sections. */
export function groupByCategory(
  entries: readonly CatalogEntry[],
): CatalogGroup[] {
  return presentCategories(entries).map((category) => ({
    category,
    entries: entries.filter((entry) => entry.category === category),
  }));
}
