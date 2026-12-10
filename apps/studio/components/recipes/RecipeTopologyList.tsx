import type { LocalAdapterSummary } from "../../lib/runtime-client";

export type EditableRecipeStep = {
  id: string;
  uses: string;
  in: string | Record<string, string>;
  with?: Record<string, unknown>;
  when?: string;
};

type Props = {
  steps: readonly EditableRecipeStep[];
  selectedStepId: string | null;
  adapters: readonly LocalAdapterSummary[];
  onSelect: (stepId: string) => void;
  onMove: (index: number, delta: -1 | 1) => void;
  onRemove: (index: number) => void;
  labels: {
    stepsHeading: string;
    ready: string;
    missing: string;
    moveUp: string;
    moveDown: string;
    remove: string;
    empty: string;
  };
};

function findAdapterForCapability(
  adapters: readonly LocalAdapterSummary[],
  capId: string,
): LocalAdapterSummary | undefined {
  return adapters.find((a) => a.capabilities.some((c) => c.id === capId));
}

export function RecipeTopologyList({
  steps,
  selectedStepId,
  adapters,
  onSelect,
  onMove,
  onRemove,
  labels,
}: Props) {
  return (
    <div style={{ display: "grid", gap: "0.55rem" }}>
      <strong style={{ fontSize: "0.9rem" }}>{labels.stepsHeading}</strong>
      {steps.length === 0 && (
        <p style={{ fontSize: "0.85rem", opacity: 0.75 }}>{labels.empty}</p>
      )}
      {steps.map((step, idx) => {
        const adapter = findAdapterForCapability(adapters, step.uses);
        const isSelected = step.id === selectedStepId;
        const inputDesc =
          typeof step.in === "string"
            ? step.in
            : Object.entries(step.in)
                .map(([k, v]) => `${k}←${v}`)
                .join(", ");
        return (
          <div
            key={step.id}
            style={{
              border: isSelected
                ? "2px solid var(--accent, #15803d)"
                : "1px solid var(--border, #d6d3d1)",
              borderRadius: "10px",
              padding: "0.65rem 0.75rem",
              display: "grid",
              gap: "0.35rem",
              background: isSelected
                ? "color-mix(in srgb, var(--accent, #15803d) 6%, transparent)"
                : "transparent",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "0.4rem",
              }}
            >
              <button
                type="button"
                onClick={() => onSelect(step.id)}
                style={{
                  background: "none",
                  border: "none",
                  padding: 0,
                  cursor: "pointer",
                  textAlign: "left",
                  fontWeight: 600,
                  fontSize: "0.9rem",
                }}
              >
                {idx + 1}. <code>{step.id}</code>
              </button>
              <span
                style={{
                  fontSize: "0.72rem",
                  padding: "0.1rem 0.45rem",
                  borderRadius: "999px",
                  background: adapter?.available ? "#dcfce7" : "#fee2e2",
                  color: adapter?.available ? "#166534" : "#991b1b",
                }}
              >
                {adapter?.available ? labels.ready : labels.missing}
              </span>
            </div>
            <div style={{ fontSize: "0.8rem", opacity: 0.85 }}>
              <code>{step.uses}</code>
            </div>
            <div style={{ fontSize: "0.75rem", opacity: 0.7 }}>
              in: <code>{inputDesc}</code>
              {step.when ? (
                <>
                  {" "}
                  · when: <code>{step.when}</code>
                </>
              ) : null}
            </div>
            <div
              style={{ display: "flex", gap: "0.35rem", marginTop: "0.2rem" }}
            >
              <button
                type="button"
                className="wf-btn-secondary"
                style={{ fontSize: "0.72rem", padding: "0.15rem 0.45rem" }}
                disabled={idx === 0}
                onClick={() => onMove(idx, -1)}
              >
                {labels.moveUp}
              </button>
              <button
                type="button"
                className="wf-btn-secondary"
                style={{ fontSize: "0.72rem", padding: "0.15rem 0.45rem" }}
                disabled={idx === steps.length - 1}
                onClick={() => onMove(idx, 1)}
              >
                {labels.moveDown}
              </button>
              <button
                type="button"
                className="wf-btn-secondary"
                style={{ fontSize: "0.72rem", padding: "0.15rem 0.45rem" }}
                onClick={() => onRemove(idx)}
              >
                {labels.remove}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
