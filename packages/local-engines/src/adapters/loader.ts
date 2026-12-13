import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import {
  adapterManifestSchema,
  type AdapterTrustSource,
  type LoadedAdapter,
} from "./manifest-schema";

export type AdapterLoadError = {
  filePath: string;
  source: AdapterTrustSource;
  message: string;
};

export type LoadAdaptersResult = {
  adapters: LoadedAdapter[];
  errors: AdapterLoadError[];
};

const ADAPTER_FILE_RE = /\.adapter\.(ya?ml|json)$/i;

export function defaultBuiltinAdaptersDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const packaged = path.resolve(here, "../assets/adapters");
  if (existsSync(packaged)) {
    return packaged;
  }
  return path.resolve(here, "../../adapters");
}

export function computeAdapterSha256(raw: string | Uint8Array): string {
  return createHash("sha256").update(raw).digest("hex");
}

async function scanDir(
  dirPath: string,
  source: AdapterTrustSource,
  out: LoadAdaptersResult,
): Promise<void> {
  let entries: string[];
  try {
    entries = await readdir(dirPath);
  } catch {
    return;
  }

  for (const entry of entries.sort()) {
    if (!ADAPTER_FILE_RE.test(entry)) continue;
    const filePath = path.join(dirPath, entry);
    try {
      const raw = await readFile(filePath, "utf8");
      const sha256 = computeAdapterSha256(raw);
      const data = entry.toLowerCase().endsWith(".json")
        ? (JSON.parse(raw) as unknown)
        : parseYaml(raw);
      const parsed = adapterManifestSchema.safeParse(data);
      if (!parsed.success) {
        out.errors.push({
          filePath,
          source,
          message: parsed.error.issues
            .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
            .join("; "),
        });
        continue;
      }
      out.adapters.push({
        manifest: parsed.data,
        source,
        filePath,
        sha256,
      });
    } catch (error) {
      out.errors.push({
        filePath,
        source,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

export type LoadAdaptersOptions = {
  builtinDir?: string;
  workspaceDirs?: readonly string[];
  userHomeDir?: string;
};

/**
 * Discovers declarative `*.adapter.{yaml,yml,json}` manifests across builtin, workspace, and user directories.
 * Later scopes with the same `id` do NOT silently override a builtin adapter.
 */
export async function loadDeclarativeAdapters(
  options: LoadAdaptersOptions = {},
): Promise<LoadAdaptersResult> {
  const result: LoadAdaptersResult = { adapters: [], errors: [] };
  const builtinDir = options.builtinDir ?? defaultBuiltinAdaptersDir();
  await scanDir(builtinDir, "builtin", result);

  for (const wsRoot of options.workspaceDirs ?? []) {
    await scanDir(
      path.join(wsRoot, ".dabang", "adapters"),
      "workspace",
      result,
    );
  }

  if (options.userHomeDir) {
    await scanDir(path.join(options.userHomeDir, "adapters"), "user", result);
  }

  // Deduplicate by adapter id keeping first discovered (builtin > workspace > user).
  const seen = new Set<string>();
  const deduped: LoadedAdapter[] = [];
  for (const item of result.adapters) {
    if (seen.has(item.manifest.id)) continue;
    seen.add(item.manifest.id);
    deduped.push(item);
  }
  result.adapters = deduped;
  return result;
}
