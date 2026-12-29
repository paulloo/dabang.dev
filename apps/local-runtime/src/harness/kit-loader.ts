import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { imageKitManifest } from "@repo/kit-image";
import { pdfKitManifest } from "@repo/kit-pdf";
import type { KitManifest } from "@repo/workflow-core";

export type LoadedKit = {
  manifest: KitManifest;
  source: "builtin" | "user-kit";
  location?: string;
};

export type KitLoadResult = {
  kits: LoadedKit[];
  errors: { source: string; message: string }[];
};

function isValidKitManifest(value: unknown): value is KitManifest {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<KitManifest>;
  return (
    candidate.schemaVersion === 1 &&
    typeof candidate.id === "string" &&
    candidate.id.length > 0 &&
    typeof candidate.name === "string" &&
    typeof candidate.version === "string" &&
    Array.isArray(candidate.capabilities) &&
    candidate.capabilities.every(
      (c) =>
        c &&
        typeof c === "object" &&
        typeof c.id === "string" &&
        typeof c.kit === "string" &&
        typeof c.execute === "function",
    )
  );
}

/**
 * Open-Core Kit SPI loader:
 * 1. Registers built-in MIT open-source kits (`@repo/kit-pdf`, `@repo/kit-image`).
 * 2. Optionally discovers installed commercial or user kits under `<homeDir>/kits/<name>/index.mjs`
 *    (each exporting `kitManifest` or default `KitManifest`).
 */
export async function loadInstalledKits(options?: {
  homeDir?: string;
  extraKits?: readonly KitManifest[];
  skipUserKitsDir?: boolean;
}): Promise<KitLoadResult> {
  const kits: LoadedKit[] = [
    { manifest: pdfKitManifest, source: "builtin" },
    { manifest: imageKitManifest, source: "builtin" },
  ];
  const errors: { source: string; message: string }[] = [];

  if (options?.extraKits) {
    for (const manifest of options.extraKits) {
      if (isValidKitManifest(manifest)) {
        kits.push({ manifest, source: "user-kit" });
      } else {
        errors.push({
          source: "extraKits",
          message: "Invalid KitManifest object supplied via extraKits.",
        });
      }
    }
  }

  if (options?.homeDir && !options.skipUserKitsDir) {
    const kitsDir = path.join(options.homeDir, "kits");
    try {
      const entries = await readdir(kitsDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const entryFile = path.join(kitsDir, entry.name, "index.mjs");
        try {
          const info = await stat(entryFile);
          if (!info.isFile()) continue;
        } catch {
          continue;
        }
        try {
          const mod = (await import(pathToFileURL(entryFile).href)) as {
            kitManifest?: unknown;
            default?: unknown;
          };
          const manifest = mod.kitManifest ?? mod.default;
          if (!isValidKitManifest(manifest)) {
            errors.push({
              source: entryFile,
              message:
                "External kit module did not export a valid KitManifest (schemaVersion: 1).",
            });
            continue;
          }
          kits.push({ manifest, source: "user-kit", location: entryFile });
        } catch (err) {
          errors.push({
            source: entryFile,
            message: err instanceof Error ? err.message : String(err),
          });
        }
      }
    } catch {
      // ~/.dabang/kits does not exist yet — normal for default installations.
    }
  }

  return { kits, errors };
}
