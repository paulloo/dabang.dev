import { z } from "zod";
import type { AnyCapability } from "./capability";
import type { Kind } from "./kinds";

export const workflowSchema = z.object({
  id: z.string().min(1).max(80),
  version: z.literal(1),
  name: z.string().min(1).max(80),
  steps: z
    .array(z.object({ capability: z.string().min(1), options: z.unknown() }))
    .min(1)
    .max(20),
});

export type Workflow = z.infer<typeof workflowSchema>;
export type WorkflowStep = Workflow["steps"][number];

export type Registry = ReadonlyMap<string, AnyCapability>;
export type ResolvedStep = { capability: AnyCapability; options: unknown };
export type ValidationResult =
  | { ok: true; steps: ResolvedStep[] }
  | {
      ok: false;
      code: "invalid_workflow" | "unknown_capability";
      stepIndex: number | null;
    };

const invalid = (stepIndex: number | null): ValidationResult => ({
  ok: false,
  code: "invalid_workflow",
  stepIndex,
});

/** Parses the workflow and checks that every step's input kind matches the previous output. */
export function validateWorkflow(
  input: unknown,
  registry: Registry,
): ValidationResult {
  const parsed = workflowSchema.safeParse(input);
  if (!parsed.success) return invalid(null);

  const steps: ResolvedStep[] = [];
  let expected: Kind = "bytes";
  for (const [index, step] of parsed.data.steps.entries()) {
    const capability = registry.get(step.capability);
    if (!capability) {
      return { ok: false, code: "unknown_capability", stepIndex: index };
    }
    if (capability.input !== expected) return invalid(index);
    const options = capability.optionsSchema.safeParse(step.options);
    if (!options.success) return invalid(index);
    steps.push({ capability, options: options.data });
    expected = capability.output;
  }
  return expected === "bytes" ? { ok: true, steps } : invalid(steps.length - 1);
}
