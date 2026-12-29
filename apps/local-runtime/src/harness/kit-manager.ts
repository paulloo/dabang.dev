import { createHash } from "node:crypto";
import {
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { failure, type KitManifest } from "@repo/workflow-core";
import { loadInstalledKits, type LoadedKit } from "./kit-loader";

export type InstalledKitMetadata = {
  id: string;
  name: string;
  version: string;
  license: string;
  source: string;
  sha256: string;
  installedAt: string;
  capabilities: string[];
};

const SAFE_KIT_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const SAFE_KIT_FILE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;

export const DEFAULT_KITS_REGISTRY_BASE = "https://app.dabang.dev/api/pro/kits";

export type RemoteKitManifest = {
  schemaVersion: 1;
  id: string;
  version: string;
  files: { name: string; sha256: string; size?: number }[];
};

export function kitsBaseDir(homeDir: string): string {
  return path.join(homeDir, "kits");
}

function assertSafeKitId(id: string): void {
  if (!SAFE_KIT_ID_RE.test(id)) {
    throw new Error(
      `Invalid kit id '${id}': must match ${SAFE_KIT_ID_RE.source}.`,
    );
  }
}

async function sha256File(filePath: string): Promise<string> {
  const buf = await readFile(filePath);
  return createHash("sha256").update(buf).digest("hex");
}

async function validateKitEntry(entryFile: string): Promise<KitManifest> {
  // Append cache-busting query so repeated installs in the same process re-read updated modules.
  const url = `${pathToFileURL(entryFile).href}?t=${Date.now()}`;
  const mod = (await import(url)) as {
    kitManifest?: unknown;
    default?: unknown;
  };
  const manifest = (mod.kitManifest ?? mod.default) as Partial<KitManifest>;
  if (
    !manifest ||
    typeof manifest !== "object" ||
    manifest.schemaVersion !== 1 ||
    typeof manifest.id !== "string" ||
    typeof manifest.name !== "string" ||
    typeof manifest.version !== "string" ||
    !Array.isArray(manifest.capabilities) ||
    manifest.capabilities.length === 0
  ) {
    throw new Error(
      "Kit module does not export a valid KitManifest (schemaVersion: 1, non-empty capabilities).",
    );
  }
  assertSafeKitId(manifest.id);
  return manifest as KitManifest;
}

export async function listInstalledKitSummaries(homeDir: string): Promise<{
  kits: {
    id: string;
    name: string;
    version: string;
    license: string;
    source: "builtin" | "user-kit";
    location?: string;
    sha256?: string;
    installedAt?: string;
    capabilities: { id: string; entitlement: string; cliAlias?: string }[];
  }[];
  errors: { source: string; message: string }[];
}> {
  const loaded = await loadInstalledKits({ homeDir });
  const kits = await Promise.all(
    loaded.kits.map(async (k: LoadedKit) => {
      let sha256: string | undefined;
      let installedAt: string | undefined;
      if (k.location) {
        try {
          const metaRaw = await readFile(
            path.join(path.dirname(k.location), "kit-meta.json"),
            "utf8",
          );
          const meta = JSON.parse(metaRaw) as Partial<InstalledKitMetadata>;
          sha256 = meta.sha256;
          installedAt = meta.installedAt;
        } catch {
          // Optional metadata file
        }
      }
      return {
        id: k.manifest.id,
        name: k.manifest.name,
        version: k.manifest.version,
        license: k.manifest.license,
        source: k.source,
        ...(k.location ? { location: k.location } : {}),
        ...(sha256 ? { sha256 } : {}),
        ...(installedAt ? { installedAt } : {}),
        capabilities: k.manifest.capabilities.map((c) => ({
          id: c.id,
          entitlement: c.entitlement,
          ...(c.cliAlias ? { cliAlias: c.cliAlias } : {}),
        })),
      };
    }),
  );
  return { kits, errors: loaded.errors };
}

export async function installKitFromSource(args: {
  homeDir: string;
  source: string;
  expectedSha256?: string;
  authToken?: string;
  registryBaseUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<InstalledKitMetadata> {
  const base = kitsBaseDir(args.homeDir);
  await mkdir(base, { recursive: true });
  const stagingDir = await mkdtemp(path.join(os.tmpdir(), "dabang-kit-stage-"));

  try {
    const isHttpUrl = /^https?:\/\//i.test(args.source);
    const isShortKitId =
      !isHttpUrl &&
      SAFE_KIT_ID_RE.test(args.source) &&
      !(await stat(path.resolve(args.source)).catch(() => null));
    let stagedEntry: string;
    let recordedSource = args.source;

    if (isShortKitId) {
      const regBase = (
        args.registryBaseUrl ??
        process.env.DABANG_KITS_REGISTRY_URL?.trim() ??
        DEFAULT_KITS_REGISTRY_BASE
      ).replace(/\/+$/, "");
      const parsedBase = new URL(regBase);
      const isLoopback =
        parsedBase.hostname === "127.0.0.1" ||
        parsedBase.hostname === "localhost" ||
        parsedBase.hostname === "::1";
      if (parsedBase.protocol !== "https:" && !isLoopback) {
        throw failure("forbidden_network");
      }
      if (!args.authToken) {
        throw failure("license_required");
      }
      const fetchFn = args.fetchImpl ?? fetch;
      const headers = { authorization: `Bearer ${args.authToken}` };
      const manifestUrl = `${regBase}/${encodeURIComponent(args.source)}/manifest`;
      const manifestRes = await fetchFn(manifestUrl, { headers });
      if (manifestRes.status === 401 || manifestRes.status === 409) {
        throw failure("license_required");
      }
      if (!manifestRes.ok) {
        throw new Error(
          `Failed to fetch kit manifest (${manifestRes.status} ${manifestRes.statusText}).`,
        );
      }
      const remoteManifest =
        (await manifestRes.json()) as Partial<RemoteKitManifest>;
      if (
        remoteManifest.schemaVersion !== 1 ||
        !Array.isArray(remoteManifest.files) ||
        remoteManifest.files.length === 0
      ) {
        throw new Error("Invalid remote kit manifest.");
      }

      for (const fileSpec of remoteManifest.files) {
        if (
          !fileSpec?.name ||
          !SAFE_KIT_FILE_RE.test(fileSpec.name) ||
          fileSpec.name.includes("..")
        ) {
          throw new Error(
            `Unsafe filename in kit manifest: ${String(fileSpec?.name)}`,
          );
        }
        const fileUrl = `${regBase}/${encodeURIComponent(args.source)}/files/${encodeURIComponent(fileSpec.name)}`;
        const fileRes = await fetchFn(fileUrl, { headers });
        if (!fileRes.ok) {
          throw new Error(
            `Failed to download kit file '${fileSpec.name}' (${fileRes.status}).`,
          );
        }
        const bytes = new Uint8Array(await fileRes.arrayBuffer());
        const fileHash = createHash("sha256").update(bytes).digest("hex");
        if (fileSpec.sha256 && fileHash !== fileSpec.sha256.toLowerCase()) {
          throw failure("checksum_mismatch");
        }
        await writeFile(path.join(stagingDir, fileSpec.name), bytes);
      }
      stagedEntry = path.join(stagingDir, "index.mjs");
      const entryInfo = await stat(stagedEntry).catch(() => null);
      if (!entryInfo?.isFile()) {
        throw new Error("Remote kit manifest did not include index.mjs.");
      }
      recordedSource = manifestUrl;
    } else if (isHttpUrl) {
      const parsedUrl = new URL(args.source);
      const isLoopback =
        parsedUrl.hostname === "127.0.0.1" ||
        parsedUrl.hostname === "localhost" ||
        parsedUrl.hostname === "::1";
      if (parsedUrl.protocol !== "https:" && !isLoopback) {
        throw failure("forbidden_network");
      }
      const fetchFn = args.fetchImpl ?? fetch;
      const headers: Record<string, string> = {};
      if (args.authToken) {
        headers.authorization = `Bearer ${args.authToken}`;
      }
      const res = await fetchFn(args.source, { headers });
      if (!res.ok) {
        throw new Error(
          `Failed to download kit (${res.status} ${res.statusText}).`,
        );
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      stagedEntry = path.join(stagingDir, "index.mjs");
      await writeFile(stagedEntry, bytes);
    } else {
      const resolvedSource = path.resolve(args.source);
      const info = await stat(resolvedSource);
      if (info.isDirectory()) {
        await cp(resolvedSource, stagingDir, { recursive: true });
        stagedEntry = path.join(stagingDir, "index.mjs");
        const entryInfo = await stat(stagedEntry).catch(() => null);
        if (!entryInfo?.isFile()) {
          throw new Error(
            `Kit directory '${resolvedSource}' must contain an index.mjs entry file.`,
          );
        }
      } else if (info.isFile()) {
        stagedEntry = path.join(stagingDir, "index.mjs");
        await copyFile(resolvedSource, stagedEntry);
      } else {
        throw new Error(`Unsupported kit source: ${args.source}`);
      }
      recordedSource = resolvedSource;
    }

    const actualSha256 = await sha256File(stagedEntry);
    if (args.expectedSha256) {
      const want = args.expectedSha256.trim().toLowerCase();
      if (actualSha256 !== want) {
        throw failure("checksum_mismatch");
      }
    }

    // Validate KitManifest contract before promoting to ~/.dabang/kits/<id>/
    const manifest = await validateKitEntry(stagedEntry);
    const targetDir = path.join(base, manifest.id);
    const meta: InstalledKitMetadata = {
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      license: manifest.license,
      source: recordedSource,
      sha256: actualSha256,
      installedAt: new Date().toISOString(),
      capabilities: manifest.capabilities.map((c) => c.id),
    };
    await writeFile(
      path.join(stagingDir, "kit-meta.json"),
      `${JSON.stringify(meta, null, 2)}\n`,
      "utf8",
    );

    await rm(targetDir, { recursive: true, force: true });
    try {
      await rename(stagingDir, targetDir);
    } catch {
      // Cross-device fallback (e.g. %TEMP% on C: -> homeDir on D: on Windows)
      await cp(stagingDir, targetDir, { recursive: true });
      await rm(stagingDir, { recursive: true, force: true });
    }
    return meta;
  } catch (err) {
    await rm(stagingDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

export async function removeInstalledKit(
  homeDir: string,
  kitId: string,
): Promise<boolean> {
  assertSafeKitId(kitId);
  const targetDir = path.join(kitsBaseDir(homeDir), kitId);
  const info = await stat(targetDir).catch(() => null);
  if (!info?.isDirectory()) return false;
  await rm(targetDir, { recursive: true, force: true });
  return true;
}
