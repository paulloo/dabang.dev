import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { LoadedAdapter } from "@repo/local-engines";

export type AdapterTrustDecision =
  | "builtin"
  | "trusted"
  | "untrusted"
  | "hash-mismatch";

const trustedEntrySchema = z.object({
  id: z.string().min(1),
  sha256: z.string().length(64),
  sourcePath: z.string().min(1),
  approvedAt: z.string().min(1),
  transport: z.enum(["cli", "local-http", "external-mcp"]),
  permissions: z.object({
    filesystem: z.string(),
    network: z.string(),
  }),
});

const trustFileSchema = z.object({
  version: z.literal(1),
  adapters: z.record(z.string(), trustedEntrySchema),
});

export type TrustedAdapterEntry = z.infer<typeof trustedEntrySchema>;

function sameFsPath(a: string, b: string): boolean {
  const norm = (p: string) => {
    const resolved = path.resolve(p);
    return process.platform === "win32" ? resolved.toLowerCase() : resolved;
  };
  return norm(a) === norm(b);
}

export class TrustStore {
  private readonly filePath: string;
  private entries = new Map<string, TrustedAdapterEntry>();

  constructor(homeDir: string) {
    this.filePath = path.join(homeDir, "trusted-adapters.json");
  }

  async load(): Promise<void> {
    this.entries.clear();
    try {
      const raw = await readFile(this.filePath, "utf8");
      const parsed = trustFileSchema.safeParse(JSON.parse(raw));
      if (parsed.success) {
        for (const [id, entry] of Object.entries(parsed.data.adapters)) {
          this.entries.set(id, entry);
        }
      }
    } catch {
      // Missing trust store starts empty (default-deny for non-builtin adapters).
    }
  }

  private async save(): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const payload = {
      version: 1 as const,
      adapters: Object.fromEntries(this.entries.entries()),
    };
    const tmpPath = `${this.filePath}.tmp-${process.pid}-${Date.now()}`;
    await writeFile(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
    await rename(tmpPath, this.filePath);
  }

  check(adapter: LoadedAdapter): AdapterTrustDecision {
    if (adapter.source === "builtin") return "builtin";
    const stored = this.entries.get(adapter.manifest.id);
    if (!stored) return "untrusted";
    if (stored.sha256 !== adapter.sha256) return "hash-mismatch";
    // Bind approval to the exact file location so an identical manifest copied
    // into another (untrusted) workspace does not inherit trust.
    if (!sameFsPath(stored.sourcePath, adapter.filePath)) return "untrusted";
    return "trusted";
  }

  async trust(adapter: LoadedAdapter): Promise<TrustedAdapterEntry> {
    const entry: TrustedAdapterEntry = {
      id: adapter.manifest.id,
      sha256: adapter.sha256,
      sourcePath: adapter.filePath,
      approvedAt: new Date().toISOString(),
      transport: adapter.manifest.transport,
      permissions: { ...adapter.manifest.permissions },
    };
    this.entries.set(adapter.manifest.id, entry);
    await this.save();
    return entry;
  }

  async revoke(adapterId: string): Promise<boolean> {
    const existed = this.entries.delete(adapterId);
    if (existed) {
      await this.save();
    }
    return existed;
  }

  list(): TrustedAdapterEntry[] {
    return Array.from(this.entries.values()).sort((a, b) =>
      a.id.localeCompare(b.id),
    );
  }
}
