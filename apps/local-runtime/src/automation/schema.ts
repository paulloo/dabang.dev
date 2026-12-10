import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { RecipeValidationResult } from "@repo/workflow-core";
import { z } from "zod";
import { parseCronExpression } from "./cron";

export const SAFE_AUTOMATION_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

export const watchTriggerSchema = z.object({
  type: z.literal("watch"),
  rootId: z.string().min(1).default("default"),
  relDir: z.string().default(""),
  glob: z.string().min(1).default("*"),
  recursive: z.boolean().default(false),
  debounceMs: z.number().int().min(100).max(60_000).default(500),
  settleMs: z.number().int().min(100).max(60_000).default(1500),
});

export const scheduleTriggerSchema = z.object({
  type: z.literal("schedule"),
  cron: z.string().min(1),
  rootId: z.string().min(1).default("default"),
  relDir: z.string().default(""),
  glob: z.string().min(1).default("*"),
  recursive: z.boolean().default(false),
});

export const automationTriggerSchema = z.discriminatedUnion("type", [
  watchTriggerSchema,
  scheduleTriggerSchema,
]);

export const automationRuleSchema = z.object({
  id: z.string().regex(SAFE_AUTOMATION_ID_RE),
  name: z.string().min(1).max(120),
  enabled: z.boolean().default(false),
  recipeId: z.string().min(1),
  params: z.record(z.string(), z.unknown()).default({}),
  outputSubdir: z.string().min(1).max(120).optional(),
  trigger: automationTriggerSchema,
  pausedReason: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const automationRuleInputSchema = z.object({
  id: z.string().regex(SAFE_AUTOMATION_ID_RE).optional(),
  name: z.string().min(1).max(120),
  enabled: z.boolean().default(false),
  recipeId: z.string().min(1),
  params: z.record(z.string(), z.unknown()).default({}),
  outputSubdir: z.string().min(1).max(120).optional(),
  trigger: automationTriggerSchema,
});

const automationsFileSchema = z.object({
  version: z.literal(1),
  rules: z.array(automationRuleSchema).default([]),
});

export type WatchTrigger = z.infer<typeof watchTriggerSchema>;
export type ScheduleTrigger = z.infer<typeof scheduleTriggerSchema>;
export type AutomationTrigger = z.infer<typeof automationTriggerSchema>;
export type AutomationRule = z.infer<typeof automationRuleSchema>;
export type AutomationRuleInput = z.infer<typeof automationRuleInputSchema>;

export type AutomationRunRecord = {
  id: string;
  ruleId: string;
  ruleName: string;
  triggerType: "watch" | "schedule" | "manual";
  status: "triggered" | "noop" | "paused" | "failed";
  jobId?: string;
  reviewUrl?: string;
  fileCount: number;
  message?: string;
  timestamp: string;
};

export type AutomationEvent =
  | {
      type: "rule-triggered";
      ruleId: string;
      jobId: string;
      reviewUrl: string;
      fileCount: number;
      timestamp: string;
    }
  | {
      type: "rule-noop";
      ruleId: string;
      timestamp: string;
    }
  | {
      type: "rule-paused";
      ruleId: string;
      code: string;
      reason: string;
      timestamp: string;
    }
  | {
      type: "rule-error";
      ruleId: string;
      message: string;
      timestamp: string;
    };

export type AutomationDryRunResult = {
  ruleId?: string;
  matchedFiles: string[];
  newOrChangedFiles: string[];
  skippedAlreadyProcessed: string[];
  nextRuns: string[];
  validation: RecipeValidationResult;
};

export function validateAutomationTrigger(trigger: AutomationTrigger): void {
  if (trigger.type === "schedule") {
    parseCronExpression(trigger.cron);
  }
}

export class AutomationStore {
  readonly filePath: string;

  constructor(homeDir: string) {
    this.filePath = path.join(homeDir, "automations.json");
  }

  async list(): Promise<AutomationRule[]> {
    try {
      const raw = await readFile(this.filePath, "utf8");
      const parsed = automationsFileSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data.rules : [];
    } catch {
      return [];
    }
  }

  async get(id: string): Promise<AutomationRule | null> {
    const rules = await this.list();
    return rules.find((r) => r.id === id) ?? null;
  }

  async saveAll(rules: readonly AutomationRule[]): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(
      tmp,
      JSON.stringify({ version: 1, rules }, null, 2) + "\n",
      "utf8",
    );
    await rename(tmp, this.filePath);
  }

  async upsert(rule: AutomationRule): Promise<AutomationRule> {
    validateAutomationTrigger(rule.trigger);
    const rules = await this.list();
    const idx = rules.findIndex((r) => r.id === rule.id);
    if (idx >= 0) {
      rules[idx] = rule;
    } else {
      rules.push(rule);
    }
    await this.saveAll(rules);
    return rule;
  }

  async delete(id: string): Promise<boolean> {
    const rules = await this.list();
    const next = rules.filter((r) => r.id !== id);
    if (next.length === rules.length) return false;
    await this.saveAll(next);
    return true;
  }
}
