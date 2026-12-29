import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Kind, RecipeV2 } from "@repo/workflow-core";
import type { WorkspaceGuard } from "../security/workspace-guard";

export type JobManifestArtifact = {
  name: string;
  relPath: string;
  mime: string;
  kind: Kind;
  size: number;
  sha256?: string;
  role: "review-primary" | "artifact";
  fromStepId?: string;
  metadata?: Record<string, unknown>;
};

export type JobManifestStepSummary = {
  stepId: string;
  capabilityId: string;
  status: "done" | "skipped" | "reused" | "error";
  durationMs: number;
};

export type JobManifestItem = {
  itemId: string;
  inputRelPath: string;
  inputName: string;
  inputMime: string;
  inputSize: number;
  status: "queued" | "running" | "done" | "error";
  errorCode?: string;
  errorMessage?: string;
  durationMs: number;
  steps: JobManifestStepSummary[];
  outputs: JobManifestArtifact[];
};

export type JobReviewManifest = {
  version: 1;
  jobId: string;
  createdAt: string;
  updatedAt: string;
  status: "queued" | "running" | "done" | "cancelled";
  rootId: string;
  outputDirRel: string;
  targetType: "template" | "capability" | "recipe";
  targetId: string;
  recipeSnapshot?: RecipeV2;
  params?: Record<string, unknown>;
  items: JobManifestItem[];
};

export const JOB_MANIFEST_FILENAME = ".dabang-job.json";

export async function writeJobManifestAtomic(
  workspace: WorkspaceGuard,
  manifest: JobReviewManifest,
): Promise<string> {
  const outDir = await workspace.ensureOutputDir(
    manifest.jobId,
    manifest.rootId,
    manifest.outputDirRel,
  );
  const manifestAbs = path.join(outDir.absPath, JOB_MANIFEST_FILENAME);
  const tmpAbs = `${manifestAbs}.tmp-${process.pid}-${Date.now()}`;
  await mkdir(outDir.absPath, { recursive: true });
  await writeFile(tmpAbs, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  await rename(tmpAbs, manifestAbs);
  return path.posix.join(outDir.relPath, JOB_MANIFEST_FILENAME);
}

export async function readJobManifest(
  workspace: WorkspaceGuard,
  jobId: string,
  rootId = "default",
): Promise<JobReviewManifest | null> {
  const safeId = jobId.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeId) return null;
  const rel = path.posix.join("dabang-output", safeId, JOB_MANIFEST_FILENAME);
  try {
    const resolved = await workspace.resolveRead(rel, rootId);
    const raw = await readFile(resolved.absPath, "utf8");
    const parsed = JSON.parse(raw) as JobReviewManifest;
    if (parsed && parsed.version === 1 && parsed.jobId === jobId) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/** Checks whether a workspace-relative path belongs to a job's inputs or outputs. */
export function isPathAssociatedWithJob(
  manifest: JobReviewManifest,
  relPath: string,
): { allowed: boolean; writable: boolean } {
  // Windows/macOS default filesystems are case-insensitive: compare that way so
  // `.DABANG-JOB.JSON` cannot bypass the manifest write guard.
  const caseInsensitive =
    process.platform === "win32" || process.platform === "darwin";
  const norm = (p: string) => {
    const n = p.replaceAll("\\", "/").replace(/^\.\//, "");
    return caseInsensitive ? n.toLowerCase() : n;
  };
  const normalized = norm(relPath);
  if (!normalized || normalized.split("/").some((seg) => seg === "..")) {
    return { allowed: false, writable: false };
  }
  const isManifestFile =
    normalized === norm(JOB_MANIFEST_FILENAME) ||
    normalized.endsWith(`/${norm(JOB_MANIFEST_FILENAME)}`);

  for (const item of manifest.items) {
    if (norm(item.inputRelPath) === normalized) {
      // Source inputs are readable for before/after diffing, NEVER writable.
      return { allowed: true, writable: false };
    }
    for (const out of item.outputs) {
      if (out.relPath && norm(out.relPath) === normalized) {
        return { allowed: true, writable: !isManifestFile };
      }
    }
  }
  const outDir = norm(manifest.outputDirRel);
  // An output dir of "." or "" would make the whole workspace writable.
  if (!outDir || outDir === "." || outDir === "/") {
    return { allowed: false, writable: false };
  }
  const prefix = outDir.endsWith("/") ? outDir : `${outDir}/`;
  if (normalized.startsWith(prefix) && !isManifestFile) {
    return { allowed: true, writable: true };
  }
  return { allowed: false, writable: false };
}
