import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { AutomationRunRecord } from "./schema";

const MAX_HISTORY_RECORDS = 100;

const fingerprintSchema = z.object({
  size: z.number().int().nonnegative(),
  mtimeMs: z.number().nonnegative(),
  lastJobId: z.string(),
  processedAt: z.string(),
});

const runRecordSchema = z.object({
  id: z.string(),
  ruleId: z.string(),
  ruleName: z.string(),
  triggerType: z.enum(["watch", "schedule", "manual"]),
  status: z.enum(["triggered", "noop", "paused", "failed"]),
  jobId: z.string().optional(),
  reviewUrl: z.string().optional(),
  fileCount: z.number().int().nonnegative(),
  message: z.string().optional(),
  timestamp: z.string(),
});

const stateFileSchema = z.object({
  version: z.literal(1),
  processed: z
    .record(z.string(), z.record(z.string(), fingerprintSchema))
    .default({}),
  history: z.array(runRecordSchema).default([]),
});

export type FileFingerprint = z.infer<typeof fingerprintSchema>;

type PersistedState = z.infer<typeof stateFileSchema>;

/**
 * Atomic idempotent ledger (`~/.dabang/automation-state.json`).
 * Tracks `(size, mtimeMs)` per `(ruleId, relPath)` so restarts, cron ticks, and watch bounces
 * never re-run already processed unchanged files.
 */
export class AutomationStateLedger {
  readonly filePath: string;
  private state: PersistedState = { version: 1, processed: {}, history: [] };
  private loaded = false;
  private flushChain: Promise<void> = Promise.resolve();
  private flushSeq = 0;

  constructor(homeDir: string) {
    this.filePath = path.join(homeDir, "automation-state.json");
  }

  async load(): Promise<void> {
    try {
      const raw = await readFile(this.filePath, "utf8");
      const parsed = stateFileSchema.safeParse(JSON.parse(raw));
      if (parsed.success) {
        this.state = parsed.data;
      }
    } catch {
      this.state = { version: 1, processed: {}, history: [] };
    }
    this.loaded = true;
  }

  private async ensureLoaded(): Promise<void> {
    if (!this.loaded) await this.load();
  }

  private async flush(): Promise<void> {
    // Serialize writes so concurrent passes never interleave or collide on tmp names.
    const run = async () => {
      await mkdir(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.${process.pid}.${Date.now()}.${this.flushSeq++}.tmp`;
      await writeFile(tmp, JSON.stringify(this.state, null, 2) + "\n", "utf8");
      await rename(tmp, this.filePath);
    };
    const next = this.flushChain.then(run, run);
    this.flushChain = next.catch(() => {});
    await next;
  }

  async isAlreadyProcessed(
    ruleId: string,
    relPath: string,
    size: number,
    mtimeMs: number,
  ): Promise<boolean> {
    await this.ensureLoaded();
    const rec = this.state.processed[ruleId]?.[relPath];
    if (!rec) return false;
    return rec.size === size && Math.abs(rec.mtimeMs - mtimeMs) < 1;
  }

  async markProcessed(
    ruleId: string,
    files: readonly { relPath: string; size: number; mtimeMs: number }[],
    jobId: string,
  ): Promise<void> {
    await this.ensureLoaded();
    const bucket = (this.state.processed[ruleId] ??= {});
    const processedAt = new Date().toISOString();
    for (const f of files) {
      bucket[f.relPath] = {
        size: f.size,
        mtimeMs: f.mtimeMs,
        lastJobId: jobId,
        processedAt,
      };
    }
    await this.flush();
  }

  /**
   * Removes ledger entries that were recorded for `jobId` but did not finish
   * successfully, so the next watch/cron pass retries them.
   */
  async unmarkProcessed(
    ruleId: string,
    relPaths: readonly string[],
    jobId: string,
  ): Promise<void> {
    await this.ensureLoaded();
    const bucket = this.state.processed[ruleId];
    if (!bucket) return;
    let changed = false;
    for (const relPath of relPaths) {
      if (bucket[relPath]?.lastJobId === jobId) {
        delete bucket[relPath];
        changed = true;
      }
    }
    if (changed) await this.flush();
  }

  async appendHistory(record: AutomationRunRecord): Promise<void> {
    await this.ensureLoaded();
    this.state.history.unshift(record);
    if (this.state.history.length > MAX_HISTORY_RECORDS) {
      this.state.history.length = MAX_HISTORY_RECORDS;
    }
    await this.flush();
  }

  async getHistory(ruleId?: string): Promise<AutomationRunRecord[]> {
    await this.ensureLoaded();
    if (!ruleId) return [...this.state.history];
    return this.state.history.filter((h) => h.ruleId === ruleId);
  }

  async clearRule(ruleId: string): Promise<void> {
    await this.ensureLoaded();
    delete this.state.processed[ruleId];
    await this.flush();
  }
}
