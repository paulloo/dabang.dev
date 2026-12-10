import { z } from "zod";
import { ALL_KINDS, type Kind } from "./kinds";
import type { Workflow } from "./workflow";

export const kindSchema = z.enum(ALL_KINDS);

export const identifierSchema = z
  .string()
  .regex(
    /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/,
    "Identifier must start with a letter and contain only letters, digits, '_' or '-'.",
  );

export const recipeInputDefSchema = z.object({
  kind: kindSchema,
  accept: z.array(z.string().min(1)).optional(),
  batch: z.enum(["per-file", "all"]).default("per-file"),
  description: z.string().optional(),
});

export const recipeParamDefSchema = z.object({
  type: z.enum(["string", "number", "boolean"]),
  enum: z.array(z.union([z.string(), z.number()])).optional(),
  default: z.union([z.string(), z.number(), z.boolean()]).optional(),
  description: z.string().optional(),
});

export const recipeStepSchema = z.object({
  id: identifierSchema,
  uses: z.string().min(1),
  in: z.union([
    z.string().min(1),
    z.record(z.string().min(1), z.string().min(1)),
  ]),
  with: z.record(z.string(), z.unknown()).optional(),
  when: z.string().min(1).optional(),
});

export const recipeOutputDefSchema = z.object({
  from: z.string().min(1),
  role: z.enum(["review-primary", "artifact"]).optional(),
  optional: z.boolean().optional(),
  mode: z.enum(["isolated-dir", "in-place"]).default("isolated-dir"),
});

export const recipeV2Schema = z.object({
  version: z.literal(2),
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(120),
  description: z.string().max(500).optional(),
  inputs: z
    .record(identifierSchema, recipeInputDefSchema)
    .refine((obj) => Object.keys(obj).length > 0, {
      message: "Recipe must declare at least one input.",
    }),
  params: z.record(identifierSchema, recipeParamDefSchema).optional(),
  steps: z.array(recipeStepSchema).min(1).max(100),
  outputs: z.array(recipeOutputDefSchema).min(1).max(32),
});

export type RecipeInputDef = z.infer<typeof recipeInputDefSchema>;
export type RecipeParamDef = z.infer<typeof recipeParamDefSchema>;
export type RecipeStep = z.infer<typeof recipeStepSchema>;
export type RecipeOutputDef = z.infer<typeof recipeOutputDefSchema>;
export type RecipeV2 = z.infer<typeof recipeV2Schema>;

export type ParsedReference =
  | { kind: "input"; slot: string }
  | { kind: "step"; stepId: string }
  | { kind: "invalid"; raw: string };

const INPUT_REF_RE = /^\$input(?:\.([a-zA-Z][a-zA-Z0-9_-]{0,63}))?$/;
const STEP_REF_RE = /^\$steps\.([a-zA-Z][a-zA-Z0-9_-]{0,63})\.output$/;
const PARAM_REF_RE = /^\$params\.([a-zA-Z][a-zA-Z0-9_-]{0,63})$/;

export function parseValueReference(
  raw: string,
  defaultInputSlot?: string,
): ParsedReference {
  const inputMatch = INPUT_REF_RE.exec(raw);
  if (inputMatch) {
    const slot = inputMatch[1] ?? defaultInputSlot;
    if (slot) return { kind: "input", slot };
    return { kind: "invalid", raw };
  }
  const stepMatch = STEP_REF_RE.exec(raw);
  if (stepMatch?.[1]) {
    return { kind: "step", stepId: stepMatch[1] };
  }
  return { kind: "invalid", raw };
}

export function parseParamReference(raw: string): string | null {
  const match = PARAM_REF_RE.exec(raw);
  return match?.[1] ?? null;
}

/** Converts a v1 linear Workflow losslessly into an equivalent v2 DAG Recipe. */
export function normalizeWorkflowToRecipe(
  workflow: Workflow,
  options?: {
    inputKind?: Kind;
    accept?: readonly string[];
    description?: string;
  },
): RecipeV2 {
  const inputKind: Kind = options?.inputKind ?? "bytes";
  const steps: RecipeStep[] = workflow.steps.map((step, index) => {
    const stepId = `step_${index + 1}`;
    const prevRef =
      index === 0 ? "$input.source" : `$steps.step_${index}.output`;
    const withObj =
      step.options &&
      typeof step.options === "object" &&
      !Array.isArray(step.options)
        ? (step.options as Record<string, unknown>)
        : {};
    return {
      id: stepId,
      uses: step.capability,
      in: prevRef,
      with: withObj,
    };
  });

  const lastStepId = steps[steps.length - 1]!.id;
  return {
    version: 2,
    id: workflow.id,
    name: workflow.name,
    description: options?.description,
    inputs: {
      source: {
        kind: inputKind,
        ...(options?.accept ? { accept: [...options.accept] } : {}),
        batch: "per-file",
      },
    },
    steps,
    outputs: [
      {
        from: `$steps.${lastStepId}.output`,
        role: "review-primary",
        mode: "isolated-dir",
      },
    ],
  };
}

/** Substitutes `$params.<key>` placeholders inside step options recursively. */
export function resolveStepOptions(
  rawOptions: Record<string, unknown> | undefined,
  params: Readonly<Record<string, string | number | boolean>>,
  onMissingParam?: (paramName: string, fieldPath: string) => void,
): Record<string, unknown> {
  if (!rawOptions) return {};
  const walk = (value: unknown, pathPrefix: string): unknown => {
    if (typeof value === "string") {
      const paramName = parseParamReference(value);
      if (paramName !== null) {
        if (Object.prototype.hasOwnProperty.call(params, paramName)) {
          return params[paramName];
        }
        onMissingParam?.(paramName, pathPrefix);
        return undefined;
      }
      return value;
    }
    if (Array.isArray(value)) {
      return value.map((item, idx) => walk(item, `${pathPrefix}[${idx}]`));
    }
    if (value && typeof value === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) {
        out[k] = walk(v, pathPrefix ? `${pathPrefix}.${k}` : k);
      }
      return out;
    }
    return value;
  };
  return walk(rawOptions, "") as Record<string, unknown>;
}
