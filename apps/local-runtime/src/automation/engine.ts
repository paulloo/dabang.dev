import { randomBytes } from "node:crypto";
import { watch as fsWatch, type FSWatcher } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import type { LocalEngineConfig } from "@repo/local-engines";
import {
  ALL_WORKFLOW_TEMPLATES,
  codeOf,
  failure,
  normalizeWorkflowToRecipe,
  videoSubtitlesTranslateBurnRecipe,
  type RecipeV2,
} from "@repo/workflow-core";
import {
  buildHarnessCatalog,
  validateRecipeWithHarness,
  type HarnessDeps,
} from "../harness/registry";
import type { JobManager } from "../jobs/manager";
import {
  assertProCapability,
  isProActive,
  type ProLicenseStatus,
} from "../license/offline-verify";
import type { RecipeStore } from "../recipes/store";
import type { TrustStore } from "../security/trust-store";
import type { WorkspaceGuard } from "../security/workspace-guard";
import { getNextCronRuns, matchesCronDate, parseCronExpression } from "./cron";
import {
  AutomationStore,
  validateAutomationTrigger,
  type AutomationDryRunResult,
  type AutomationEvent,
  type AutomationRule,
  type AutomationRuleInput,
  type AutomationRunRecord,
} from "./schema";
import { AutomationStateLedger } from "./state-ledger";

const IGNORED_PATH_SEGMENTS = new Set([
  "dabang-output",
  ".dabang",
  "node_modules",
  ".git",
]);

const IGNORED_TEMP_SUFFIXES = [
  ".tmp",
  ".part",
  ".crdownload",
  ".download",
  ".partial",
];

function isExcludedPath(relPosix: string): boolean {
  const parts = relPosix.split("/").filter(Boolean);
  for (const part of parts) {
    if (IGNORED_PATH_SEGMENTS.has(part)) return true;
  }
  const base = parts[parts.length - 1] ?? "";
  if (base.startsWith("~$") || base.startsWith(".")) return true;
  const lower = base.toLowerCase();
  return IGNORED_TEMP_SUFFIXES.some((s) => lower.endsWith(s));
}

/**
 * Single-pass glob compiler: `**` / `**\/` / `*` / `?` are translated in one
 * scan so later replacements cannot corrupt earlier ones.
 */
export function globToRegExp(glob: string): RegExp {
  const norm = glob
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
  return new RegExp(`${regex}$`, "i");
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type ScannedFile = {
  rootId: string;
  relPath: string;
  absPath: string;
  size: number;
  mtimeMs: number;
};

export type AutomationEngineOptions = {
  homeDir: string;
  workspace: WorkspaceGuard;
  engineConfig: LocalEngineConfig;
  trustStore: TrustStore;
  recipeStore: RecipeStore;
  jobs: JobManager;
  getLicense: () => Promise<ProLicenseStatus>;
  getReviewBaseUrl: () => string;
  harnessDeps?: HarnessDeps;
  fallbackPollIntervalMs?: number;
  cronTickIntervalMs?: number;
  cooldownMs?: number;
};

type ActiveWatcher = {
  watcher?: FSWatcher;
  debounceTimer?: ReturnType<typeof setTimeout>;
  pollTimer?: ReturnType<typeof setInterval>;
};

/**
 * Coordinates Watch Folder runners (with anti-loop & settle guard) and 5-field Cron schedules.
 * `dryRun` is always free; continuous background triggers require Pro (`017` ES256 offline license).
 */
export class AutomationEngine {
  readonly store: AutomationStore;
  readonly ledger: AutomationStateLedger;

  private readonly workspace: WorkspaceGuard;
  private readonly engineConfig: LocalEngineConfig;
  private readonly trustStore: TrustStore;
  private readonly recipeStore: RecipeStore;
  private readonly jobs: JobManager;
  private readonly getLicense: () => Promise<ProLicenseStatus>;
  private readonly getReviewBaseUrl: () => string;
  private readonly harnessDeps?: HarnessDeps;
  private readonly fallbackPollIntervalMs: number;
  private readonly cronTickIntervalMs: number;
  private readonly cooldownMs: number;

  private readonly watchers = new Map<string, ActiveWatcher>();
  private readonly listeners = new Set<(event: AutomationEvent) => void>();
  private readonly lastRunAt = new Map<string, number>();
  private readonly lastCronMinute = new Map<string, string>();
  private readonly inflightRules = new Set<string>();
  private cronTimer?: ReturnType<typeof setInterval>;
  private started = false;

  constructor(options: AutomationEngineOptions) {
    this.store = new AutomationStore(options.homeDir);
    this.ledger = new AutomationStateLedger(options.homeDir);
    this.workspace = options.workspace;
    this.engineConfig = options.engineConfig;
    this.trustStore = options.trustStore;
    this.recipeStore = options.recipeStore;
    this.jobs = options.jobs;
    this.getLicense = options.getLicense;
    this.getReviewBaseUrl = options.getReviewBaseUrl;
    this.harnessDeps = options.harnessDeps;
    this.fallbackPollIntervalMs = options.fallbackPollIntervalMs ?? 30_000;
    this.cronTickIntervalMs = options.cronTickIntervalMs ?? 15_000;
    this.cooldownMs = options.cooldownMs ?? 2_000;
  }

  subscribe(fn: (event: AutomationEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(event: AutomationEvent): void {
    for (const fn of this.listeners) {
      try {
        fn(event);
      } catch {
        // Ignore subscriber failure.
      }
    }
  }

  async resolveRecipeById(recipeId: string): Promise<RecipeV2 | null> {
    if (recipeId === videoSubtitlesTranslateBurnRecipe.id) {
      return videoSubtitlesTranslateBurnRecipe;
    }
    const saved = await this.recipeStore.get(recipeId);
    if (saved) return saved.recipe;
    const tpl = ALL_WORKFLOW_TEMPLATES.find((t) => t.id === recipeId);
    if (tpl) {
      return normalizeWorkflowToRecipe(tpl.workflow, {
        inputKind: tpl.runtime === "native-only" ? "file-ref" : "bytes",
        accept: tpl.acceptedExtensions,
        description: tpl.description.en,
      });
    }
    return null;
  }

  async scanRuleFiles(
    trigger: AutomationRule["trigger"],
  ): Promise<ScannedFile[]> {
    const resolvedDir = await this.workspace.resolveRead(
      trigger.relDir || ".",
      trigger.rootId,
    );
    const dirAbs = resolvedDir.absPath;
    const dirInfo = await stat(dirAbs);
    if (!dirInfo.isDirectory()) {
      throw failure("path_outside_workspace");
    }

    const matcher = globToRegExp(trigger.glob);
    const baseRel = trigger.relDir
      .replaceAll("\\", "/")
      .replace(/^\/+|\/+$/g, "");
    const results: ScannedFile[] = [];

    const walk = async (curAbs: string, subRel: string): Promise<void> => {
      const entries = await readdir(curAbs, { withFileTypes: true });
      for (const entry of entries) {
        const relInsideTarget = subRel ? `${subRel}/${entry.name}` : entry.name;
        const workspaceRel = baseRel
          ? `${baseRel}/${relInsideTarget}`
          : relInsideTarget;
        if (isExcludedPath(workspaceRel)) continue;

        const fullAbs = path.join(curAbs, entry.name);
        if (entry.isDirectory()) {
          if (trigger.recursive) {
            await walk(fullAbs, relInsideTarget);
          }
          continue;
        }
        if (!entry.isFile()) continue;

        const matchTarget = trigger.glob.includes("/")
          ? relInsideTarget
          : entry.name;
        if (!matcher.test(matchTarget)) continue;

        try {
          // Canonical containment check against symlink escapes.
          await this.workspace.resolveRead(workspaceRel, trigger.rootId);
          const st = await stat(fullAbs);
          results.push({
            rootId: trigger.rootId,
            relPath: workspaceRel,
            absPath: fullAbs,
            size: st.size,
            mtimeMs: st.mtimeMs,
          });
        } catch {
          // Ignore broken symlinks or out-of-workspace targets.
        }
      }
    };

    await walk(dirAbs, "");
    return results.sort((a, b) => a.relPath.localeCompare(b.relPath));
  }

  /**
   * Free preview: scans matching files, checks idempotent ledger, validates the recipe,
   * and returns next Cron firing times without mutating ledger or creating jobs.
   */
  async dryRun(
    rule: Pick<AutomationRule, "id" | "recipeId" | "params" | "trigger">,
  ): Promise<AutomationDryRunResult> {
    validateAutomationTrigger(rule.trigger);
    const recipe = await this.resolveRecipeById(rule.recipeId);
    if (!recipe) throw failure("invalid_workflow");

    const catalog = await buildHarnessCatalog(
      this.workspace,
      this.engineConfig,
      this.trustStore,
      this.harnessDeps,
    );
    const validation = await validateRecipeWithHarness(recipe, catalog, {
      paramOverrides: rule.params,
      approveDestructive: false,
    });

    const scanned = await this.scanRuleFiles(rule.trigger);
    const newOrChangedFiles: string[] = [];
    const skippedAlreadyProcessed: string[] = [];

    for (const file of scanned) {
      const seen = rule.id
        ? await this.ledger.isAlreadyProcessed(
            rule.id,
            file.relPath,
            file.size,
            file.mtimeMs,
          )
        : false;
      if (seen) {
        skippedAlreadyProcessed.push(file.relPath);
      } else {
        newOrChangedFiles.push(file.relPath);
      }
    }

    const nextRuns =
      rule.trigger.type === "schedule"
        ? getNextCronRuns(rule.trigger.cron, 3)
        : [];

    return {
      ruleId: rule.id,
      matchedFiles: scanned.map((f) => f.relPath),
      newOrChangedFiles,
      skippedAlreadyProcessed,
      nextRuns,
      validation,
    };
  }

  async createOrUpdateRule(
    input: AutomationRuleInput,
  ): Promise<AutomationRule> {
    validateAutomationTrigger(input.trigger);
    // Validate workspace containment immediately.
    await this.workspace.resolveRead(
      input.trigger.relDir || ".",
      input.trigger.rootId,
    );

    const license = await this.getLicense();
    if (input.enabled) {
      assertProCapability(
        license,
        input.trigger.type === "watch" ? "watch_folder" : "cron_schedule",
      );
    }

    const existing = input.id ? await this.store.get(input.id) : null;
    const now = new Date().toISOString();
    const id = input.id ?? `auto_${randomBytes(4).toString("hex")}`;
    const rule: AutomationRule = {
      id,
      name: input.name,
      enabled: input.enabled,
      recipeId: input.recipeId,
      params: input.params ?? {},
      outputSubdir: input.outputSubdir,
      trigger: input.trigger,
      pausedReason: undefined,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    await this.store.upsert(rule);
    if (this.started) {
      await this.reload();
    }
    return rule;
  }

  async deleteRule(id: string): Promise<boolean> {
    const removed = await this.store.delete(id);
    if (removed) {
      this.stopWatcher(id);
      await this.ledger.clearRule(id);
    }
    return removed;
  }

  /**
   * Waits for file sizes/mtimes to stabilize before processing (`settleMs`),
   * preventing partial writes from triggering premature media/PDF jobs.
   */
  private async waitForSettledFiles(
    candidates: readonly ScannedFile[],
    settleMs: number,
  ): Promise<ScannedFile[]> {
    if (candidates.length === 0 || settleMs <= 0) return [...candidates];
    const maxAttempts = 5;

    // Settle all files concurrently: total latency ~= settleMs * attempts,
    // not settleMs * fileCount.
    const settleOne = async (
      initial: ScannedFile,
    ): Promise<ScannedFile | null> => {
      let prevSize = initial.size;
      let prevMtime = initial.mtimeMs;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        await delay(settleMs);
        try {
          const st = await stat(initial.absPath);
          if (st.size === prevSize && Math.abs(st.mtimeMs - prevMtime) < 1) {
            return { ...initial, size: st.size, mtimeMs: st.mtimeMs };
          }
          prevSize = st.size;
          prevMtime = st.mtimeMs;
        } catch {
          // File was deleted or moved while settling.
          return null;
        }
      }
      // Still mutating; next event or poll picks it up.
      return null;
    };

    const results = await Promise.all(candidates.map(settleOne));
    return results.filter((f): f is ScannedFile => f !== null);
  }

  private async pauseRuleForTrustFailure(
    rule: AutomationRule,
    code: string,
    reason: string,
  ): Promise<AutomationRunRecord> {
    const updated: AutomationRule = {
      ...rule,
      enabled: false,
      pausedReason: `${code}: ${reason}`,
      updatedAt: new Date().toISOString(),
    };
    await this.store.upsert(updated);
    this.stopWatcher(rule.id);
    const timestamp = new Date().toISOString();
    const record: AutomationRunRecord = {
      id: `run_${randomBytes(4).toString("hex")}`,
      ruleId: rule.id,
      ruleName: rule.name,
      triggerType: rule.trigger.type,
      status: "paused",
      fileCount: 0,
      message: `${code}: ${reason}`,
      timestamp,
    };
    await this.ledger.appendHistory(record);
    this.emit({
      type: "rule-paused",
      ruleId: rule.id,
      code: "automation_paused_untrusted",
      reason: `${code}: ${reason}`,
      timestamp,
    });
    return record;
  }

  async runRulePass(
    ruleId: string,
    triggerType: "watch" | "schedule" | "manual",
    options?: { skipCooldown?: boolean; skipSettle?: boolean },
  ): Promise<AutomationRunRecord> {
    const rule = await this.store.get(ruleId);
    if (!rule) throw failure("invalid_workflow");

    const license = await this.getLicense();
    assertProCapability(
      license,
      rule.trigger.type === "watch" ? "watch_folder" : "cron_schedule",
    );

    if (this.inflightRules.has(ruleId)) {
      return {
        id: `run_${randomBytes(4).toString("hex")}`,
        ruleId: rule.id,
        ruleName: rule.name,
        triggerType,
        status: "noop",
        fileCount: 0,
        message: "Rule pass already in flight.",
        timestamp: new Date().toISOString(),
      };
    }

    const nowMs = Date.now();
    const lastMs = this.lastRunAt.get(ruleId) ?? 0;
    if (!options?.skipCooldown && nowMs - lastMs < this.cooldownMs) {
      return {
        id: `run_${randomBytes(4).toString("hex")}`,
        ruleId: rule.id,
        ruleName: rule.name,
        triggerType,
        status: "noop",
        fileCount: 0,
        message: "Cooldown active.",
        timestamp: new Date().toISOString(),
      };
    }

    this.inflightRules.add(ruleId);
    try {
      const recipe = await this.resolveRecipeById(rule.recipeId);
      if (!recipe) throw failure("invalid_workflow");

      const catalog = await buildHarnessCatalog(
        this.workspace,
        this.engineConfig,
        this.trustStore,
        this.harnessDeps,
      );
      const validation = await validateRecipeWithHarness(recipe, catalog, {
        paramOverrides: rule.params,
        approveDestructive: false,
      });

      const trustIssue = validation.diagnostics.find(
        (d) =>
          d.code === "adapter_untrusted" ||
          d.code === "adapter_hash_mismatch" ||
          d.code === "approval_required",
      );
      if (trustIssue) {
        return await this.pauseRuleForTrustFailure(
          rule,
          trustIssue.code,
          trustIssue.hint,
        );
      }
      if (!validation.ok) {
        const msg = validation.diagnostics
          .map((d) => `${d.code}: ${d.hint}`)
          .join("; ");
        const record: AutomationRunRecord = {
          id: `run_${randomBytes(4).toString("hex")}`,
          ruleId: rule.id,
          ruleName: rule.name,
          triggerType,
          status: "failed",
          fileCount: 0,
          message: msg,
          timestamp: new Date().toISOString(),
        };
        await this.ledger.appendHistory(record);
        this.emit({
          type: "rule-error",
          ruleId: rule.id,
          message: msg,
          timestamp: record.timestamp,
        });
        return record;
      }

      const scanned = await this.scanRuleFiles(rule.trigger);
      const pending: ScannedFile[] = [];
      for (const file of scanned) {
        const seen = await this.ledger.isAlreadyProcessed(
          rule.id,
          file.relPath,
          file.size,
          file.mtimeMs,
        );
        if (!seen) pending.push(file);
      }

      if (pending.length === 0) {
        const timestamp = new Date().toISOString();
        const record: AutomationRunRecord = {
          id: `run_${randomBytes(4).toString("hex")}`,
          ruleId: rule.id,
          ruleName: rule.name,
          triggerType,
          status: "noop",
          fileCount: 0,
          timestamp,
        };
        if (triggerType !== "watch") {
          await this.ledger.appendHistory(record);
        }
        this.emit({ type: "rule-noop", ruleId: rule.id, timestamp });
        return record;
      }

      const settleMs =
        !options?.skipSettle && rule.trigger.type === "watch"
          ? rule.trigger.settleMs
          : 0;
      const settled = await this.waitForSettledFiles(pending, settleMs);
      if (settled.length === 0) {
        return {
          id: `run_${randomBytes(4).toString("hex")}`,
          ruleId: rule.id,
          ruleName: rule.name,
          triggerType,
          status: "noop",
          fileCount: 0,
          message: "Files still writing; deferred until settled.",
          timestamp: new Date().toISOString(),
        };
      }

      this.lastRunAt.set(ruleId, Date.now());
      const submitted = this.jobs.submit({
        targetType: "recipe",
        targetId: recipe.id,
        rootId: rule.trigger.rootId,
        recipe,
        inputs: settled.map((f) => ({ relPath: f.relPath })),
        options: rule.params,
        outputSubdir: rule.outputSubdir,
        approveDestructive: false,
      });

      await this.ledger.markProcessed(rule.id, settled, submitted.jobId);
      this.retryFailedItemsLater(rule.id, rule.trigger.rootId, submitted.jobId);
      const reviewUrl = `${this.getReviewBaseUrl().replace(/\/+$/, "")}/review/${submitted.jobId}`;
      const timestamp = new Date().toISOString();
      const record: AutomationRunRecord = {
        id: `run_${randomBytes(4).toString("hex")}`,
        ruleId: rule.id,
        ruleName: rule.name,
        triggerType,
        status: "triggered",
        jobId: submitted.jobId,
        reviewUrl,
        fileCount: settled.length,
        timestamp,
      };
      await this.ledger.appendHistory(record);
      this.emit({
        type: "rule-triggered",
        ruleId: rule.id,
        jobId: submitted.jobId,
        reviewUrl,
        fileCount: settled.length,
        timestamp,
      });
      return record;
    } catch (error) {
      const msg =
        error instanceof Error
          ? `${codeOf(error)}: ${error.message}`
          : String(error);
      const timestamp = new Date().toISOString();
      const record: AutomationRunRecord = {
        id: `run_${randomBytes(4).toString("hex")}`,
        ruleId: rule.id,
        ruleName: rule.name,
        triggerType,
        status: "failed",
        fileCount: 0,
        message: msg,
        timestamp,
      };
      await this.ledger.appendHistory(record);
      this.emit({
        type: "rule-error",
        ruleId: rule.id,
        message: msg,
        timestamp,
      });
      return record;
    } finally {
      this.inflightRules.delete(ruleId);
    }
  }

  /**
   * Files are recorded in the ledger at submit time (so concurrent passes do not
   * double-submit). Once the job settles, any item that did not finish `done`
   * is removed again so the next pass retries it instead of skipping it forever.
   */
  private retryFailedItemsLater(
    ruleId: string,
    rootId: string,
    jobId: string,
  ): void {
    const record = this.jobs.get(jobId);
    if (!record) return;
    void record.donePromise
      .then(async () => {
        const manifest = await this.jobs.getReviewManifest(jobId, rootId);
        if (!manifest) return;
        const failed = manifest.items
          .filter((item) => item.status !== "done")
          .map((item) => item.inputRelPath);
        if (failed.length > 0) {
          await this.ledger.unmarkProcessed(ruleId, failed, jobId);
        }
      })
      .catch(() => {
        // Best effort: a failed bookkeeping update must not crash the daemon.
      });
  }

  private stopWatcher(ruleId: string): void {
    const active = this.watchers.get(ruleId);
    if (!active) return;
    if (active.debounceTimer) clearTimeout(active.debounceTimer);
    if (active.pollTimer) clearInterval(active.pollTimer);
    try {
      active.watcher?.close();
    } catch {
      // Ignore close error.
    }
    this.watchers.delete(ruleId);
  }

  private async startWatchRule(rule: AutomationRule): Promise<void> {
    if (rule.trigger.type !== "watch") return;
    const resolvedDir = await this.workspace.resolveRead(
      rule.trigger.relDir || ".",
      rule.trigger.rootId,
    );
    const dirAbs = resolvedDir.absPath;

    const schedulePass = () => {
      const current = this.watchers.get(rule.id);
      if (!current) return;
      if (current.debounceTimer) clearTimeout(current.debounceTimer);
      current.debounceTimer = setTimeout(
        () => {
          void this.runRulePass(rule.id, "watch");
        },
        rule.trigger.type === "watch" ? rule.trigger.debounceMs : 500,
      );
    };

    const active: ActiveWatcher = {};
    try {
      active.watcher = fsWatch(
        dirAbs,
        { recursive: rule.trigger.recursive },
        (_eventType, filename) => {
          if (typeof filename === "string") {
            const posix = filename.replaceAll("\\", "/");
            if (isExcludedPath(posix)) return;
          }
          schedulePass();
        },
      );
      active.watcher.on("error", () => {
        // Fallback polling continues even if native watcher errors.
      });
    } catch {
      // Fallback polling handles filesystems where fs.watch is unavailable.
    }

    active.pollTimer = setInterval(() => {
      void this.runRulePass(rule.id, "watch");
    }, this.fallbackPollIntervalMs);

    this.watchers.set(rule.id, active);
  }

  private async tickCron(now: Date = new Date()): Promise<void> {
    const license = await this.getLicense();
    if (!isProActive(license)) return;

    const minuteKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${now.getHours()}-${now.getMinutes()}`;
    const rules = await this.store.list();
    for (const rule of rules) {
      if (!rule.enabled || rule.trigger.type !== "schedule") continue;
      if (this.lastCronMinute.get(rule.id) === minuteKey) continue;
      try {
        const parsed = parseCronExpression(rule.trigger.cron);
        if (matchesCronDate(parsed, now)) {
          this.lastCronMinute.set(rule.id, minuteKey);
          void this.runRulePass(rule.id, "schedule", {
            skipCooldown: true,
            skipSettle: true,
          });
        }
      } catch {
        // Invalid cron ignored during tick.
      }
    }
  }

  async start(): Promise<void> {
    this.started = true;
    await this.ledger.load();
    await this.reload();
    if (!this.cronTimer) {
      this.cronTimer = setInterval(() => {
        void this.tickCron(new Date());
      }, this.cronTickIntervalMs);
    }
  }

  async reload(): Promise<void> {
    for (const id of Array.from(this.watchers.keys())) {
      this.stopWatcher(id);
    }
    const license = await this.getLicense();
    if (!isProActive(license)) return;

    const rules = await this.store.list();
    for (const rule of rules) {
      if (!rule.enabled) continue;
      if (rule.trigger.type === "watch") {
        try {
          await this.startWatchRule(rule);
        } catch (error) {
          this.emit({
            type: "rule-error",
            ruleId: rule.id,
            message: error instanceof Error ? error.message : String(error),
            timestamp: new Date().toISOString(),
          });
        }
      }
    }
  }

  async shutdown(): Promise<void> {
    this.started = false;
    if (this.cronTimer) {
      clearInterval(this.cronTimer);
      this.cronTimer = undefined;
    }
    for (const id of Array.from(this.watchers.keys())) {
      this.stopWatcher(id);
    }
  }
}
