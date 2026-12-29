import { lstat, mkdir, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { failure } from "@repo/workflow-core";

export type WorkspaceRootInfo = {
  id: string;
  label: string;
  /** Canonical absolute path on the host (never serialized to untrusted remotes if omitted). */
  realPath: string;
};

export type WorkspaceFileEntry = {
  rootId: string;
  relPath: string;
  name: string;
  isDirectory: boolean;
  mime: string;
  size: number;
  mtimeMs: number;
};

const MIME_BY_EXT: Record<string, string> = {
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".webm": "video/webm",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".flac": "audio/flac",
  ".srt": "application/x-subrip",
  ".vtt": "text/vtt",
  ".md": "text/markdown",
  ".txt": "text/plain",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
  ".docx":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".html": "text/html",
  ".htm": "text/html",
  ".epub": "application/epub+zip",
  ".rtf": "application/rtf",
  ".json": "application/json",
  ".yaml": "application/yaml",
  ".yml": "application/yaml",
};

export function guessMime(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

function assertCleanRelativePath(relPath: string): void {
  if (/^[a-zA-Z]:/.test(relPath) || relPath.includes(":")) {
    throw failure("path_outside_workspace");
  }
  if (relPath.includes("\0")) throw failure("path_outside_workspace");
  if (path.isAbsolute(relPath)) throw failure("path_outside_workspace");
  const normalized = relPath.replaceAll("\\", "/");
  if (normalized.startsWith("/")) throw failure("path_outside_workspace");
  const segments = normalized.split("/");
  if (segments.some((seg) => seg === "..")) {
    throw failure("path_outside_workspace");
  }
}

const CASE_INSENSITIVE_FS = process.platform === "win32";

function fsKey(p: string): string {
  return CASE_INSENSITIVE_FS ? p.toLowerCase() : p;
}

function isInsideRoot(realRoot: string, realTarget: string): boolean {
  const root = fsKey(realRoot);
  const target = fsKey(realTarget);
  if (target === root) return true;
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  return target.startsWith(prefix);
}

/** Runtime-internal directories (adapters, trust, config) are never writable via the API. */
function assertNotProtectedWritePath(relPath: string): void {
  const segments = relPath
    .replaceAll("\\", "/")
    .split("/")
    .filter((seg) => seg.length > 0 && seg !== ".");
  if (segments.length === 0) throw failure("path_outside_workspace");
  const first = segments[0]!.toLowerCase();
  if (first === ".dabang" || first.startsWith(".dabang-tmp")) {
    throw failure("path_outside_workspace");
  }
}

async function resolveNearestExistingRealPath(
  targetPath: string,
): Promise<string> {
  const tail: string[] = [];
  let cursor = targetPath;
  while (true) {
    try {
      const resolved = await realpath(cursor);
      return tail.length === 0
        ? resolved
        : path.join(resolved, ...tail.reverse());
    } catch {
      const parent = path.dirname(cursor);
      if (parent === cursor) throw failure("path_outside_workspace");
      tail.push(path.basename(cursor));
      cursor = parent;
    }
  }
}

export class WorkspaceGuard {
  private readonly roots: ReadonlyMap<string, WorkspaceRootInfo>;

  private constructor(roots: readonly WorkspaceRootInfo[]) {
    this.roots = new Map(roots.map((r) => [r.id, r]));
  }

  static async create(rawDirs: readonly string[]): Promise<WorkspaceGuard> {
    if (rawDirs.length === 0) {
      throw failure("path_outside_workspace");
    }
    const roots: WorkspaceRootInfo[] = [];
    for (const [idx, raw] of rawDirs.entries()) {
      const resolved = await realpath(path.resolve(raw));
      const info = await stat(resolved);
      if (!info.isDirectory()) {
        throw new Error(`Workspace path is not a directory: ${raw}`);
      }
      roots.push({
        id: idx === 0 ? "default" : `root-${idx + 1}`,
        label: path.basename(resolved) || resolved,
        realPath: resolved,
      });
    }
    return new WorkspaceGuard(roots);
  }

  listRoots(): readonly { id: string; label: string }[] {
    return Array.from(this.roots.values()).map(({ id, label }) => ({
      id,
      label,
    }));
  }

  getRoot(rootId = "default"): WorkspaceRootInfo {
    const root = this.roots.get(rootId);
    if (!root) throw failure("path_outside_workspace");
    return root;
  }

  /**
   * Resolves an existing file or directory for reading, strictly verifying
   * that canonical realpath (after symlink resolution) stays inside the root.
   */
  async resolveRead(
    relPath: string,
    rootId = "default",
  ): Promise<{ absPath: string; relPath: string; rootId: string }> {
    assertCleanRelativePath(relPath);
    const root = this.getRoot(rootId);
    const candidate = path.resolve(root.realPath, relPath);
    let realTarget: string;
    try {
      realTarget = await realpath(candidate);
    } catch {
      throw failure("path_outside_workspace");
    }
    if (!isInsideRoot(root.realPath, realTarget)) {
      throw failure("path_outside_workspace");
    }
    const canonicalRel = path
      .relative(root.realPath, realTarget)
      .replaceAll("\\", "/");
    return { absPath: realTarget, relPath: canonicalRel, rootId: root.id };
  }

  /**
   * Resolves a target output path (may not exist yet), checking the nearest
   * existing ancestor via realpath so symlinks cannot redirect writes outside.
   */
  async resolveWrite(
    relPath: string,
    rootId = "default",
  ): Promise<{ absPath: string; relPath: string; rootId: string }> {
    assertCleanRelativePath(relPath);
    assertNotProtectedWritePath(relPath);
    const root = this.getRoot(rootId);
    const candidate = path.resolve(root.realPath, relPath);
    const resolved = await resolveNearestExistingRealPath(candidate);
    if (!isInsideRoot(root.realPath, resolved)) {
      throw failure("path_outside_workspace");
    }
    const canonicalRel = path
      .relative(root.realPath, resolved)
      .replaceAll("\\", "/");
    // Re-check after symlink resolution (e.g. `out -> .dabang`).
    assertNotProtectedWritePath(canonicalRel || ".");
    return { absPath: resolved, relPath: canonicalRel, rootId: root.id };
  }

  async ensureOutputDir(
    jobId: string,
    rootId = "default",
    customSubdir?: string,
  ): Promise<{ absPath: string; relPath: string; rootId: string }> {
    const safeJobId = jobId.replace(/[^a-zA-Z0-9_-]/g, "");
    const rel = customSubdir
      ? customSubdir
      : path.posix.join("dabang-output", safeJobId);
    const resolved = await this.resolveWrite(rel, rootId);
    await mkdir(resolved.absPath, { recursive: true });
    return resolved;
  }

  async listFiles(
    subdir = "",
    rootId = "default",
  ): Promise<WorkspaceFileEntry[]> {
    const target = subdir
      ? await this.resolveRead(subdir, rootId)
      : { absPath: this.getRoot(rootId).realPath, relPath: "", rootId };

    const entries = await readdir(target.absPath, { withFileTypes: true });
    const results: WorkspaceFileEntry[] = [];
    const root = this.getRoot(rootId);

    for (const entry of entries) {
      if (entry.name.startsWith(".dabang-tmp")) continue;
      const entryAbs = path.join(target.absPath, entry.name);
      try {
        const linkInfo = await lstat(entryAbs);
        const real = await realpath(entryAbs);
        if (!isInsideRoot(root.realPath, real)) continue;
        const info = linkInfo.isSymbolicLink() ? await stat(real) : linkInfo;
        const rel = path.relative(root.realPath, real).replaceAll("\\", "/");
        results.push({
          rootId: root.id,
          relPath: rel,
          name: entry.name,
          isDirectory: info.isDirectory(),
          mime: info.isDirectory() ? "inode/directory" : guessMime(entry.name),
          size: info.isDirectory() ? 0 : info.size,
          mtimeMs: info.mtimeMs,
        });
      } catch {
        // Skip dangling symlinks or unreadable entries silently.
      }
    }

    return results.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  /**
   * Expands one or more relative file paths or POSIX globs (e.g. `*.mp4`, `raw/**\/*.docx`)
   * strictly inside the allowlisted root, skipping symlinks outside root and `dabang-output/`.
   */
  async expandGlobs(
    patterns: readonly string[],
    rootId = "default",
  ): Promise<string[]> {
    const root = this.getRoot(rootId);
    const matched = new Set<string>();

    const compileGlob = (pattern: string): RegExp => {
      // Collapse runs like `**/**/` so nested `.*` quantifiers cannot explode.
      const norm = pattern
        .replaceAll("\\", "/")
        .replace(/^\.\//, "")
        .replace(/(?:\*\*\/)+/g, "**/")
        .replace(/\*{3,}/g, "**");
      let regex = "^";
      for (let i = 0; i < norm.length; i++) {
        const ch = norm[i]!;
        if (ch === "*") {
          if (norm[i + 1] === "*") {
            if (norm[i + 2] === "/") {
              regex += "(?:.*/)?";
              i += 2;
            } else {
              regex += ".*";
              i += 1;
            }
          } else {
            regex += "[^/]*";
          }
        } else if (ch === "?") {
          regex += "[^/]";
        } else if (".+^${}()|[]\\".includes(ch)) {
          regex += `\\${ch}`;
        } else {
          regex += ch;
        }
      }
      regex += "$";
      return new RegExp(regex, CASE_INSENSITIVE_FS ? "i" : "");
    };

    const allFiles: string[] = [];
    const visitedDirs = new Set<string>();
    const walk = async (absDir: string): Promise<void> => {
      // Guards against circular symlinks (a -> ..) and duplicate traversal.
      const dirKey = fsKey(absDir);
      if (visitedDirs.has(dirKey)) return;
      visitedDirs.add(dirKey);
      const entries = await readdir(absDir, { withFileTypes: true });
      for (const entry of entries) {
        if (
          entry.name.startsWith(".dabang-tmp") ||
          entry.name === "dabang-output"
        ) {
          continue;
        }
        const entryAbs = path.join(absDir, entry.name);
        try {
          const real = await realpath(entryAbs);
          if (!isInsideRoot(root.realPath, real)) continue;
          const info = await stat(real);
          if (info.isDirectory()) {
            await walk(real);
          } else {
            allFiles.push(
              path.relative(root.realPath, real).replaceAll("\\", "/"),
            );
          }
        } catch {
          // Ignore broken symlinks.
        }
      }
    };

    let walked = false;
    for (const rawPattern of patterns) {
      assertCleanRelativePath(rawPattern);
      const isGlob = /[*?]/.test(rawPattern);
      if (!isGlob) {
        const resolved = await this.resolveRead(rawPattern, rootId);
        const info = await stat(resolved.absPath);
        if (info.isDirectory()) {
          if (!walked) {
            await walk(root.realPath);
            walked = true;
          }
          const prefix = resolved.relPath ? `${resolved.relPath}/` : "";
          for (const rel of allFiles) {
            if (!prefix || rel.startsWith(prefix)) matched.add(rel);
          }
        } else {
          matched.add(resolved.relPath);
        }
        continue;
      }

      if (!walked) {
        await walk(root.realPath);
        walked = true;
      }
      const re = compileGlob(rawPattern);
      for (const rel of allFiles) {
        if (re.test(rel)) matched.add(rel);
      }
    }

    return Array.from(matched).sort();
  }
}
