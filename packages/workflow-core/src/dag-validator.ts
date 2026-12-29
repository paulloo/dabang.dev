import type { CapabilitySpec, EngineId } from "./capability";
import type { Kind } from "./kinds";
import {
  normalizeWorkflowToRecipe,
  parseParamReference,
  parseValueReference,
  recipeV2Schema,
  resolveStepOptions,
  type RecipeV2,
} from "./recipe";
import { workflowSchema } from "./workflow";

export type ValidationDiagnostic = {
  severity: "error" | "warning";
  code: string;
  stepId?: string;
  field?: string;
  expected?: string;
  actual?: string;
  hint: string;
};

export type SensitiveAction =
  | { kind: "in-place-overwrite"; outputFrom: string }
  | { kind: "untrusted-adapter"; engineId: string; stepId: string }
  | { kind: "hash-mismatch-adapter"; engineId: string; stepId: string };

export type EngineAvailability = {
  available: boolean;
  trust?: "builtin" | "trusted" | "untrusted" | "hash-mismatch";
  installHint?: string;
};

export type ValidateRecipeContext = {
  capabilities: ReadonlyMap<string, CapabilitySpec>;
  /** Optional runtime engine availability & trust map. When omitted, only structural/type checks run. */
  engines?: ReadonlyMap<EngineId, EngineAvailability>;
  /** Optional param overrides passed via CLI `--param k=v` or API. */
  paramOverrides?: Readonly<Record<string, unknown>>;
  /** Must be true when any output declares `mode: "in-place"`. */
  approveDestructive?: boolean;
  /** Default input kind when auto-normalizing a v1 linear workflow. */
  v1InputKind?: Kind;
};

export type RecipeValidationResult = {
  ok: boolean;
  recipe: RecipeV2 | null;
  resolvedParams: Record<string, string | number | boolean>;
  resolvedStepOptions: Record<string, Record<string, unknown>>;
  executionOrder: string[];
  requiredEngines: string[];
  sensitiveActions: SensitiveAction[];
  diagnostics: ValidationDiagnostic[];
};

/**
 * `subtitles` is a structured text payload (SRT/VTT), so any capability that
 * accepts plain `text` can also consume it (e.g. summarize a transcript).
 */
export function isKindCompatible(expected: Kind, actual: Kind): boolean {
  if (expected === actual) return true;
  return expected === "text" && actual === "subtitles";
}

function coerceParamValue(
  raw: unknown,
  type: "string" | "number" | "boolean",
): { ok: true; value: string | number | boolean } | { ok: false } {
  if (type === "string") {
    return typeof raw === "string" ? { ok: true, value: raw } : { ok: false };
  }
  if (type === "number") {
    if (typeof raw === "number" && Number.isFinite(raw)) {
      return { ok: true, value: raw };
    }
    if (typeof raw === "string" && raw.trim() !== "") {
      const n = Number(raw);
      if (Number.isFinite(n)) return { ok: true, value: n };
    }
    return { ok: false };
  }
  if (typeof raw === "boolean") return { ok: true, value: raw };
  if (raw === "true") return { ok: true, value: true };
  if (raw === "false") return { ok: true, value: false };
  return { ok: false };
}

/**
 * Statically validates a Recipe v2 DAG (or auto-normalizes a v1 linear Workflow).
 * Pure in-memory, <50ms for 100 nodes, zero external I/O.
 */
export function validateRecipe(
  input: unknown,
  ctx: ValidateRecipeContext,
): RecipeValidationResult {
  const diagnostics: ValidationDiagnostic[] = [];
  const sensitiveActions: SensitiveAction[] = [];
  const emptyFail = (): RecipeValidationResult => ({
    ok: false,
    recipe: null,
    resolvedParams: {},
    resolvedStepOptions: {},
    executionOrder: [],
    requiredEngines: [],
    sensitiveActions,
    diagnostics,
  });

  // Auto-normalize v1 linear workflows for seamless backward compatibility.
  let recipe: RecipeV2;
  if (
    input &&
    typeof input === "object" &&
    (input as { version?: unknown }).version === 1
  ) {
    const v1 = workflowSchema.safeParse(input);
    if (!v1.success) {
      for (const issue of v1.error.issues) {
        diagnostics.push({
          severity: "error",
          code: "invalid_workflow",
          field: issue.path.join(".") || undefined,
          hint: issue.message,
        });
      }
      return emptyFail();
    }
    recipe = normalizeWorkflowToRecipe(v1.data, {
      inputKind: ctx.v1InputKind ?? "bytes",
    });
  } else {
    const parsed = recipeV2Schema.safeParse(input);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        diagnostics.push({
          severity: "error",
          code: "invalid_workflow",
          field: issue.path.join(".") || undefined,
          hint: issue.message,
        });
      }
      return emptyFail();
    }
    recipe = parsed.data;
  }

  // 1. Resolve and validate recipe params.
  const resolvedParams: Record<string, string | number | boolean> = {};
  const paramDefs = recipe.params ?? {};
  const overrides = ctx.paramOverrides ?? {};

  for (const [key, def] of Object.entries(paramDefs)) {
    const hasOverride =
      Object.prototype.hasOwnProperty.call(overrides, key) &&
      overrides[key] !== undefined;
    const rawVal = hasOverride ? overrides[key] : def.default;
    if (rawVal === undefined) {
      diagnostics.push({
        severity: "error",
        code: "invalid_options",
        field: `params.${key}`,
        expected: def.type,
        actual: "undefined",
        hint: `Parameter '${key}' is required (provide --param ${key}=<value> or set a default).`,
      });
      continue;
    }
    const coerced = coerceParamValue(rawVal, def.type);
    if (!coerced.ok) {
      diagnostics.push({
        severity: "error",
        code: "invalid_options",
        field: `params.${key}`,
        expected: def.type,
        actual: typeof rawVal,
        hint: `Parameter '${key}' must be of type ${def.type}.`,
      });
      continue;
    }
    if (
      def.enum &&
      !(def.enum as readonly (string | number)[]).includes(
        coerced.value as string | number,
      )
    ) {
      diagnostics.push({
        severity: "error",
        code: "invalid_options",
        field: `params.${key}`,
        expected: def.enum.join(" | "),
        actual: String(coerced.value),
        hint: `Parameter '${key}' must be one of: ${def.enum.join(", ")}.`,
      });
      continue;
    }
    resolvedParams[key] = coerced.value;
  }

  for (const key of Object.keys(overrides)) {
    if (!Object.prototype.hasOwnProperty.call(paramDefs, key)) {
      diagnostics.push({
        severity: "warning",
        code: "invalid_options",
        field: `params.${key}`,
        hint: `Override '${key}' is not declared in recipe.params and will be ignored.`,
      });
    }
  }

  // 2. Index steps & detect duplicate IDs.
  const stepById = new Map<string, RecipeV2["steps"][number]>();
  for (const step of recipe.steps) {
    if (stepById.has(step.id)) {
      diagnostics.push({
        severity: "error",
        code: "invalid_workflow",
        stepId: step.id,
        field: "steps.id",
        hint: `Duplicate step id '${step.id}'. Every step id must be unique.`,
      });
    } else {
      stepById.set(step.id, step);
    }
  }

  // 3. Build DAG adjacency and check references + capabilities.
  const inputSlots = Object.keys(recipe.inputs);
  const defaultInputSlot = inputSlots.length === 1 ? inputSlots[0] : undefined;

  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  for (const id of stepById.keys()) {
    inDegree.set(id, 0);
    dependents.set(id, []);
  }

  const requiredEnginesSet = new Set<string>();
  const stepCapMap = new Map<string, CapabilitySpec>();
  const resolvedStepOptions: Record<string, Record<string, unknown>> = {};

  for (const step of recipe.steps) {
    // Validate `when` guard: only `$params.<boolParam>` is allowed.
    if (step.when !== undefined) {
      const pName = parseParamReference(step.when);
      if (!pName || !paramDefs[pName]) {
        diagnostics.push({
          severity: "error",
          code: "invalid_workflow",
          stepId: step.id,
          field: "when",
          expected: "$params.<booleanParam>",
          actual: step.when,
          hint: `Step '${step.id}' 'when' must reference a declared boolean parameter like '$params.flag'.`,
        });
      } else if (paramDefs[pName].type !== "boolean") {
        diagnostics.push({
          severity: "error",
          code: "invalid_workflow",
          stepId: step.id,
          field: "when",
          expected: "boolean",
          actual: paramDefs[pName].type,
          hint: `Parameter '${pName}' used in 'when' must have type: boolean.`,
        });
      }
    }

    const cap = ctx.capabilities.get(step.uses);
    if (!cap) {
      diagnostics.push({
        severity: "error",
        code: "unknown_capability",
        stepId: step.id,
        field: "uses",
        actual: step.uses,
        hint: `Capability '${step.uses}' is not registered. Run 'dabang adapters list' to inspect available capabilities.`,
      });
    } else {
      stepCapMap.set(step.id, cap);
      for (const engId of cap.requiredEngines ?? []) {
        requiredEnginesSet.add(engId);
      }
    }

    // Parse dependencies from `step.in`.
    const refs: { slot: string | null; raw: string }[] =
      typeof step.in === "string"
        ? [{ slot: null, raw: step.in }]
        : Object.entries(step.in).map(([slot, raw]) => ({ slot, raw }));

    const seenDeps = new Set<string>();
    for (const ref of refs) {
      const parsedRef = parseValueReference(ref.raw, defaultInputSlot);
      if (parsedRef.kind === "invalid") {
        diagnostics.push({
          severity: "error",
          code: "unknown_step_ref",
          stepId: step.id,
          field: ref.slot ? `in.${ref.slot}` : "in",
          actual: ref.raw,
          hint: `Invalid reference '${ref.raw}'. Use '$input.<slot>' or '$steps.<stepId>.output'.`,
        });
      } else if (parsedRef.kind === "input") {
        if (!recipe.inputs[parsedRef.slot]) {
          diagnostics.push({
            severity: "error",
            code: "unknown_step_ref",
            stepId: step.id,
            field: ref.slot ? `in.${ref.slot}` : "in",
            expected: inputSlots.map((s) => `$input.${s}`).join(" | "),
            actual: ref.raw,
            hint: `Input slot '${parsedRef.slot}' is not declared under recipe.inputs.`,
          });
        }
      } else {
        if (!stepById.has(parsedRef.stepId)) {
          diagnostics.push({
            severity: "error",
            code: "unknown_step_ref",
            stepId: step.id,
            field: ref.slot ? `in.${ref.slot}` : "in",
            actual: ref.raw,
            hint: `Referenced step '${parsedRef.stepId}' does not exist in recipe.steps.`,
          });
        } else if (parsedRef.stepId === step.id) {
          diagnostics.push({
            severity: "error",
            code: "dag_cycle",
            stepId: step.id,
            field: ref.slot ? `in.${ref.slot}` : "in",
            hint: `Step '${step.id}' cannot reference its own output.`,
          });
        } else if (!seenDeps.has(parsedRef.stepId)) {
          seenDeps.add(parsedRef.stepId);
          dependents.get(parsedRef.stepId)!.push(step.id);
          inDegree.set(step.id, (inDegree.get(step.id) ?? 0) + 1);
        }
      }
    }
  }

  // 4. Kahn topological sort (detects any cycles in O(V + E)).
  const queue: string[] = [];
  for (const step of recipe.steps) {
    if ((inDegree.get(step.id) ?? 0) === 0 && !queue.includes(step.id)) {
      queue.push(step.id);
    }
  }

  const executionOrder: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    executionOrder.push(current);
    for (const nextId of dependents.get(current) ?? []) {
      const nextDeg = (inDegree.get(nextId) ?? 1) - 1;
      inDegree.set(nextId, nextDeg);
      if (nextDeg === 0) queue.push(nextId);
    }
  }

  if (executionOrder.length < stepById.size) {
    const cyclicIds = Array.from(stepById.keys()).filter(
      (id) => !executionOrder.includes(id),
    );
    diagnostics.push({
      severity: "error",
      code: "dag_cycle",
      stepId: cyclicIds[0],
      actual: cyclicIds.join(" -> "),
      hint: `Circular dependency detected among steps: ${cyclicIds.join(", ")}. Recipes must be acyclic DAGs.`,
    });
  }

  // 5. Type-check Kinds, step options schemas, and engine availability/trust.
  const resolveRefKind = (raw: string): Kind | null => {
    const parsedRef = parseValueReference(raw, defaultInputSlot);
    if (parsedRef.kind === "input") {
      return recipe.inputs[parsedRef.slot]?.kind ?? null;
    }
    if (parsedRef.kind === "step") {
      return stepCapMap.get(parsedRef.stepId)?.output ?? null;
    }
    return null;
  };

  for (const step of recipe.steps) {
    const cap = stepCapMap.get(step.id);
    if (!cap) continue;

    // Input kind validation (single vs named multi-input map).
    if (typeof step.in === "string") {
      const actualKind = resolveRefKind(step.in);
      if (cap.inputs && Object.keys(cap.inputs).length > 1 && !cap.input) {
        diagnostics.push({
          severity: "error",
          code: "kind_mismatch",
          stepId: step.id,
          field: "in",
          expected: `{ ${Object.entries(cap.inputs)
            .map(([k, v]) => `${k}: ${v}`)
            .join(", ")} }`,
          actual: actualKind ?? step.in,
          hint: `Capability '${cap.id}' requires named inputs (${Object.keys(cap.inputs).join(", ")}).`,
        });
      } else if (
        cap.input &&
        actualKind &&
        !isKindCompatible(cap.input, actualKind)
      ) {
        diagnostics.push({
          severity: "error",
          code: "kind_mismatch",
          stepId: step.id,
          field: "in",
          expected: cap.input,
          actual: actualKind,
          hint: `Step '${step.id}' (${cap.id}) expects input kind '${cap.input}', but '${step.in}' produces '${actualKind}'.`,
        });
      }
    } else {
      if (!cap.inputs) {
        diagnostics.push({
          severity: "error",
          code: "kind_mismatch",
          stepId: step.id,
          field: "in",
          expected: cap.input ?? "single-input",
          actual: "named-map",
          hint: `Capability '${cap.id}' expects a single input reference ('${cap.input}'), not a named input map.`,
        });
      } else {
        for (const [slot, expectedKind] of Object.entries(cap.inputs)) {
          const refRaw = step.in[slot];
          if (!refRaw) {
            diagnostics.push({
              severity: "error",
              code: "kind_mismatch",
              stepId: step.id,
              field: `in.${slot}`,
              expected: expectedKind,
              actual: "missing",
              hint: `Capability '${cap.id}' requires named input '${slot}' of kind '${expectedKind}'.`,
            });
            continue;
          }
          const actualKind = resolveRefKind(refRaw);
          if (actualKind && !isKindCompatible(expectedKind, actualKind)) {
            diagnostics.push({
              severity: "error",
              code: "kind_mismatch",
              stepId: step.id,
              field: `in.${slot}`,
              expected: expectedKind,
              actual: actualKind,
              hint: `Input '${slot}' of '${step.id}' expects '${expectedKind}', but '${refRaw}' produces '${actualKind}'.`,
            });
          }
        }
      }
    }

    // Step options schema validation.
    const resolvedOpts = resolveStepOptions(
      step.with,
      resolvedParams,
      (missingParam, fieldPath) => {
        diagnostics.push({
          severity: "error",
          code: "invalid_options",
          stepId: step.id,
          field: fieldPath ? `with.${fieldPath}` : "with",
          actual: `$params.${missingParam}`,
          hint: `Parameter '${missingParam}' is not declared under recipe.params.`,
        });
      },
    );

    if (cap.optionsSchema) {
      const parsedOpts = cap.optionsSchema.safeParse(resolvedOpts);
      if (!parsedOpts.success) {
        for (const issue of parsedOpts.error.issues) {
          diagnostics.push({
            severity: "error",
            code: "invalid_options",
            stepId: step.id,
            field: issue.path.length ? `with.${issue.path.join(".")}` : "with",
            hint: issue.message,
          });
        }
      } else {
        resolvedStepOptions[step.id] =
          parsedOpts.data && typeof parsedOpts.data === "object"
            ? (parsedOpts.data as Record<string, unknown>)
            : resolvedOpts;
      }
    } else {
      resolvedStepOptions[step.id] = resolvedOpts;
    }

    // Engine trust & availability validation (when runtime context is provided).
    if (ctx.engines) {
      for (const engId of cap.requiredEngines ?? []) {
        const status = ctx.engines.get(engId);
        if (!status) {
          diagnostics.push({
            severity: "error",
            code: "engine_missing",
            stepId: step.id,
            field: "uses",
            expected: engId,
            actual: "missing",
            hint: `Required engine '${engId}' is not registered or detected.`,
          });
          continue;
        }
        if (status.trust === "untrusted") {
          sensitiveActions.push({
            kind: "untrusted-adapter",
            engineId: engId,
            stepId: step.id,
          });
          diagnostics.push({
            severity: "error",
            code: "adapter_untrusted",
            stepId: step.id,
            field: "uses",
            actual: engId,
            hint: `Adapter '${engId}' is not trusted yet. Review its permissions and run 'dabang trust ${engId}'.`,
          });
          continue;
        }
        if (status.trust === "hash-mismatch") {
          sensitiveActions.push({
            kind: "hash-mismatch-adapter",
            engineId: engId,
            stepId: step.id,
          });
          diagnostics.push({
            severity: "error",
            code: "adapter_hash_mismatch",
            stepId: step.id,
            field: "uses",
            actual: engId,
            hint: `Adapter '${engId}' changed since it was trusted. Re-inspect and run 'dabang trust ${engId}'.`,
          });
          continue;
        }
        if (!status.available) {
          diagnostics.push({
            severity: "error",
            code: "engine_missing",
            stepId: step.id,
            field: "uses",
            expected: engId,
            actual: "unavailable",
            hint:
              status.installHint ??
              `Required engine '${engId}' is not installed or unreachable. Run 'dabang doctor'.`,
          });
        }
      }
    }
  }

  // 6. Validate recipe outputs & sensitive in-place overwrite gate.
  for (const [idx, output] of recipe.outputs.entries()) {
    const parsedRef = parseValueReference(output.from, defaultInputSlot);
    if (parsedRef.kind === "invalid") {
      diagnostics.push({
        severity: "error",
        code: "unknown_step_ref",
        field: `outputs[${idx}].from`,
        actual: output.from,
        hint: `Output reference '${output.from}' must be '$steps.<stepId>.output' or '$input.<slot>'.`,
      });
    } else if (parsedRef.kind === "step" && !stepById.has(parsedRef.stepId)) {
      diagnostics.push({
        severity: "error",
        code: "unknown_step_ref",
        field: `outputs[${idx}].from`,
        actual: output.from,
        hint: `Output references unknown step '${parsedRef.stepId}'.`,
      });
    } else if (parsedRef.kind === "input" && !recipe.inputs[parsedRef.slot]) {
      diagnostics.push({
        severity: "error",
        code: "unknown_step_ref",
        field: `outputs[${idx}].from`,
        actual: output.from,
        hint: `Output references unknown input slot '${parsedRef.slot}'.`,
      });
    }

    if (output.mode === "in-place") {
      sensitiveActions.push({
        kind: "in-place-overwrite",
        outputFrom: output.from,
      });
      if (!ctx.approveDestructive) {
        diagnostics.push({
          severity: "error",
          code: "approval_required",
          field: `outputs[${idx}].mode`,
          actual: "in-place",
          hint: "In-place file overwrite requires explicit human approval (--approve-destructive).",
        });
      }
    }
  }

  const hasError = diagnostics.some((d) => d.severity === "error");
  return {
    ok: !hasError,
    recipe,
    resolvedParams,
    resolvedStepOptions,
    executionOrder,
    requiredEngines: Array.from(requiredEnginesSet),
    sensitiveActions,
    diagnostics,
  };
}
