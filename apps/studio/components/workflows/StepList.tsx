import { useLocale, useMessages } from "@repo/i18n";
import type { WorkflowStep } from "@repo/workflow-core";
import { describeStep } from "../../lib/workflows/describe-step";
import { workflowMessages } from "../../lib/workflows/messages";

/** Displays the read-only ordered steps and key parameters of a workflow. */
export function StepList({ steps }: { steps: readonly WorkflowStep[] }) {
  const locale = useLocale();
  const m = useMessages(workflowMessages);

  const seen = new Map<string, number>();
  const entries = steps.map((step, order) => {
    const occurrence = (seen.get(step.capability) ?? 0) + 1;
    seen.set(step.capability, occurrence);
    return { step, order, key: `${step.capability}:${occurrence}` };
  });

  return (
    <section className="wf-panel" aria-labelledby="wf-steps-title">
      <h2 id="wf-steps-title" className="wf-panel-title">
        {m.steps}
      </h2>
      <ol className="wf-step-list">
        {entries.map(({ step, order, key }) => {
          const { name, detail } = describeStep(step, locale);
          const isCutout = step.capability === "image.remove-background";
          return (
            <li
              key={key}
              className={`wf-step-item${isCutout ? " is-highlight" : ""}`}
            >
              <span className="wf-step-num">
                {String(order + 1).padStart(2, "0")}
              </span>
              <div className="wf-step-body">
                <strong>{name}</strong>
                {detail && <span>{detail}</span>}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
