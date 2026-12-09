import type { Workflow } from "../workflow";
import type { WorkflowTemplate } from "./types";

export const REMOVE_BACKGROUND_STEP = {
  capability: "image.remove-background",
  options: {},
} as const;

/** The workflow actually run: the template plus the user's toggles. Never mutates the template. */
export function effectiveWorkflow(
  template: WorkflowTemplate,
  toggles: { removeBackground: boolean },
): Workflow {
  if (!toggles.removeBackground || !template.supportsBackgroundRemoval) {
    return template.workflow;
  }
  const steps = template.workflow.steps.flatMap((step) =>
    step.capability === "image.decode"
      ? [step, REMOVE_BACKGROUND_STEP]
      : [step],
  );
  return { ...template.workflow, steps };
}
