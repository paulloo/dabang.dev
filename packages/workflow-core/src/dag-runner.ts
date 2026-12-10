import { failure } from "./errors";
import type { AnyValue, NamedInputMap } from "./kinds";
import {
  parseParamReference,
  parseValueReference,
  type RecipeStep,
  type RecipeV2,
} from "./recipe";

export type DagStepExecutor = (args: {
  step: RecipeStep;
  input: AnyValue | NamedInputMap;
  options: Record<string, unknown>;
  signal: AbortSignal;
  onProgress: (pct: number) => void;
}) => Promise<AnyValue>;

export type DagStepRecord = {
  stepId: string;
  capabilityId: string;
  status: "done" | "skipped" | "reused";
  durationMs: number;
};

export type DagOutputRecord = {
  from: string;
  role: "review-primary" | "artifact";
  mode: "isolated-dir" | "in-place";
  value: AnyValue;
};

export type RunRecipeDagArgs = {
  recipe: RecipeV2;
  executionOrder: readonly string[];
  resolvedParams: Readonly<Record<string, string | number | boolean>>;
  resolvedStepOptions: Readonly<Record<string, Record<string, unknown>>>;
  inputs: Readonly<Record<string, AnyValue>>;
  executeStep: DagStepExecutor;
  signal: AbortSignal;
  /** Optional pre-seeded step outputs for partial reruns (e.g. re-running only `mux` after subtitle edit). */
  seedStepOutputs?: Readonly<Record<string, AnyValue>>;
  /** Optional step ID to start executing from; prior steps reuse `seedStepOutputs`. */
  fromStepId?: string;
  onStepStart?: (
    stepIndex: number,
    stepCount: number,
    step: RecipeStep,
  ) => void;
  onStepProgress?: (stepIndex: number, pct: number) => void;
};

export type RunRecipeDagResult = {
  stepOutputs: Record<string, AnyValue>;
  steps: DagStepRecord[];
  outputs: DagOutputRecord[];
};

export async function runRecipeDag(
  args: RunRecipeDagArgs,
): Promise<RunRecipeDagResult> {
  const {
    recipe,
    executionOrder,
    resolvedParams,
    resolvedStepOptions,
    inputs,
  } = args;
  const inputSlots = Object.keys(recipe.inputs);
  const defaultInputSlot = inputSlots.length === 1 ? inputSlots[0] : undefined;

  const stepById = new Map<string, RecipeStep>();
  for (const s of recipe.steps) stepById.set(s.id, s);

  const stepOutputs = new Map<string, AnyValue>();
  const skippedSteps = new Set<string>();
  const stepRecords: DagStepRecord[] = [];

  if (args.seedStepOutputs) {
    for (const [k, v] of Object.entries(args.seedStepOutputs)) {
      stepOutputs.set(k, v);
    }
  }

  let reachedFromStep = !args.fromStepId;

  const resolveSingleRef = (
    raw: string,
  ): { ok: true; value: AnyValue } | { ok: false; skipped: boolean } => {
    const ref = parseValueReference(raw, defaultInputSlot);
    if (ref.kind === "input") {
      const val = inputs[ref.slot];
      return val ? { ok: true, value: val } : { ok: false, skipped: false };
    }
    if (ref.kind === "step") {
      if (skippedSteps.has(ref.stepId)) {
        return { ok: false, skipped: true };
      }
      const val = stepOutputs.get(ref.stepId);
      return val ? { ok: true, value: val } : { ok: false, skipped: false };
    }
    return { ok: false, skipped: false };
  };

  for (const [index, stepId] of executionOrder.entries()) {
    if (args.signal.aborted) throw failure("cancelled");

    const step = stepById.get(stepId);
    if (!step) throw failure("invalid_workflow");

    if (!reachedFromStep) {
      if (stepId === args.fromStepId) {
        reachedFromStep = true;
      } else {
        stepRecords.push({
          stepId,
          capabilityId: step.uses,
          status: "reused",
          durationMs: 0,
        });
        continue;
      }
    }

    // Evaluate optional boolean `when` guard.
    if (step.when) {
      const pName = parseParamReference(step.when);
      const enabled = pName ? Boolean(resolvedParams[pName]) : false;
      if (!enabled) {
        skippedSteps.add(stepId);
        stepRecords.push({
          stepId,
          capabilityId: step.uses,
          status: "skipped",
          durationMs: 0,
        });
        continue;
      }
    }

    // Resolve step input(s); if an upstream step was skipped, cascade skip cleanly.
    let resolvedInput: AnyValue | NamedInputMap;
    let upstreamSkipped = false;
    if (typeof step.in === "string") {
      const res = resolveSingleRef(step.in);
      if (!res.ok) {
        if (res.skipped) {
          upstreamSkipped = true;
        } else {
          throw failure("unknown_step_ref");
        }
      } else {
        resolvedInput = res.value;
      }
    } else {
      const map: Record<string, AnyValue> = {};
      for (const [slot, refRaw] of Object.entries(step.in)) {
        const res = resolveSingleRef(refRaw);
        if (!res.ok) {
          if (res.skipped) {
            upstreamSkipped = true;
            break;
          }
          throw failure("unknown_step_ref");
        }
        map[slot] = res.value;
      }
      resolvedInput = map;
    }

    if (upstreamSkipped) {
      skippedSteps.add(stepId);
      stepRecords.push({
        stepId,
        capabilityId: step.uses,
        status: "skipped",
        durationMs: 0,
      });
      continue;
    }

    args.onStepStart?.(index, executionOrder.length, step);
    const start = Date.now();
    const out = await args.executeStep({
      step,
      input: resolvedInput!,
      options: resolvedStepOptions[stepId] ?? {},
      signal: args.signal,
      onProgress: (pct) => args.onStepProgress?.(index, pct),
    });
    stepOutputs.set(stepId, out);
    stepRecords.push({
      stepId,
      capabilityId: step.uses,
      status: "done",
      durationMs: Date.now() - start,
    });
  }

  const outputs: DagOutputRecord[] = [];
  for (const outDef of recipe.outputs) {
    const res = resolveSingleRef(outDef.from);
    if (!res.ok) {
      if (outDef.optional && res.skipped) continue;
      throw failure("unknown_step_ref");
    }
    outputs.push({
      from: outDef.from,
      role: outDef.role ?? "artifact",
      mode: outDef.mode,
      value: res.value,
    });
  }

  return {
    stepOutputs: Object.fromEntries(stepOutputs.entries()),
    steps: stepRecords,
    outputs,
  };
}
