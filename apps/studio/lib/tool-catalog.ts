import { DEFAULT_LOCALE, LOCALES, getMessages, type Locale } from "@repo/i18n";
import type { PluginManifest } from "@repo/plugin-sdk";
import { catalogMessages, networkKey } from "./messages";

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

/** Stable tag keys; display text comes from `catalogMessages`. */
export type ToolTag =
  | "Batch"
  | "Local-only"
  | "One-time download"
  | "Optional model"
  | "Offline";

export interface CatalogEntry {
  manifest: PluginManifest;
  route: string;
  category: ToolCategory;
  /** Short tag keys shown on the card, e.g. "Batch", "Local-only". */
  tags: ToolTag[];
  /** Lowercased haystack for client-side search, covering every locale. */
  searchText: string;
}

export interface CatalogGroup {
  category: ToolCategory;
  entries: CatalogEntry[];
}

// Display order for grouped sections. Categories with no tools are skipped.
// Experimental Labs ("AI") stays last so core file-processing tools always lead.
const CATEGORY_ORDER: readonly ToolCategory[] = [
  "Images",
  "Video",
  "Audio",
  "Documents",
  "Data",
  "Other",
  "AI",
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
export function deriveTags(manifest: PluginManifest): ToolTag[] {
  const tags: ToolTag[] = [];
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
export function getNetworkBadgeLabel(
  network: PluginManifest["network"],
  locale: Locale = DEFAULT_LOCALE,
): string {
  return getMessages(catalogMessages, locale).badges[networkKey(network)];
}

/** Manifest name/description in the given locale, falling back to English. */
export function localizeManifest(
  manifest: PluginManifest,
  locale: Locale,
): Pick<PluginManifest, "name" | "description"> {
  const translated =
    locale === "en" ? undefined : manifest.translations?.[locale];
  return (
    translated ?? { name: manifest.name, description: manifest.description }
  );
}

// Search must work in whichever language the visitor types, not just the UI locale.
function buildSearchText(
  manifest: PluginManifest,
  category: ToolCategory,
  tags: readonly ToolTag[],
): string {
  return LOCALES.flatMap((locale) => {
    const { name, description } = localizeManifest(manifest, locale);
    const labels = getMessages(catalogMessages, locale);
    return [
      name,
      description,
      labels.categories[category],
      ...tags.map((tag) => labels.tags[tag]),
    ];
  })
    .join(" ")
    .toLowerCase();
}

export function toCatalogEntry(
  manifest: PluginManifest,
  route: string,
): CatalogEntry {
  const category = deriveCategory(manifest);
  const tags = deriveTags(manifest);
  const searchText = buildSearchText(manifest, category, tags);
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
