import type { LocalAdapterSummary } from "../../lib/runtime-client";
import type { EditableRecipeStep } from "./RecipeTopologyList";

type JsonSchemaProp = {
  type?: string;
  enum?: (string | number)[];
  default?: unknown;
  description?: string;
  minimum?: number;
  maximum?: number;
};

type Props = {
  step: EditableRecipeStep | null;
  allSteps: readonly EditableRecipeStep[];
  inputSlots: readonly string[];
  adapters: readonly LocalAdapterSummary[];
  onChange: (updated: EditableRecipeStep) => void;
  labels: {
    selectStepHint: string;
    stepId: string;
    capability: string;
    unregisteredCapability: (id: string) => string;
    inputBinding: string;
    whenGuard: string;
    optionsHeading: string;
    noOptions: string;
  };
};

export function StepOptionsForm({
  step,
  allSteps,
  inputSlots,
  adapters,
  onChange,
  labels,
}: Props) {
  if (!step) {
    return (
      <p style={{ fontSize: "0.88rem", opacity: 0.75 }}>
        {labels.selectStepHint}
      </p>
    );
  }

  const allCaps = adapters.flatMap((a) =>
    a.capabilities.map((c) => ({ adapterId: a.id, cap: c })),
  );
  const currentCap = allCaps.find((c) => c.cap.id === step.uses)?.cap;
  const rawSchema = currentCap?.optionsSchema as
    | { properties?: Record<string, JsonSchemaProp> }
    | undefined;
  const properties = rawSchema?.properties ?? {};

  const stepIndex = allSteps.findIndex((s) => s.id === step.id);
  const refChoices = [
    ...inputSlots.map((slot) => `$input.${slot}`),
    ...allSteps
      .slice(0, Math.max(0, stepIndex))
      .map((s) => `$steps.${s.id}.output`),
  ];

  const updateOption = (key: string, value: unknown) => {
    const nextWith = { ...(step.with ?? {}) };
    if (value === "" || value === undefined) {
      delete nextWith[key];
    } else {
      nextWith[key] = value;
    }
    onChange({ ...step, with: nextWith });
  };

  return (
    <div style={{ display: "grid", gap: "0.75rem" }}>
      <label style={{ display: "grid", gap: "0.25rem", fontSize: "0.85rem" }}>
        <span>{labels.stepId}</span>
        <input
          type="text"
          value={step.id}
          onChange={(e) => onChange({ ...step, id: e.target.value })}
        />
      </label>

      <label style={{ display: "grid", gap: "0.25rem", fontSize: "0.85rem" }}>
        <span>{labels.capability}</span>
        <select
          value={step.uses}
          onChange={(e) =>
            onChange({ ...step, uses: e.target.value, with: {} })
          }
        >
          {!currentCap && step.uses && (
            <option value={step.uses}>
              {labels.unregisteredCapability(step.uses)}
            </option>
          )}
          {allCaps.map(({ adapterId, cap }) => (
            <option key={cap.id} value={cap.id}>
              {cap.id} ({adapterId})
            </option>
          ))}
        </select>
      </label>

      {typeof step.in === "string" ? (
        <label style={{ display: "grid", gap: "0.25rem", fontSize: "0.85rem" }}>
          <span>{labels.inputBinding}</span>
          <select
            value={step.in}
            onChange={(e) => onChange({ ...step, in: e.target.value })}
          >
            {!refChoices.includes(step.in) && (
              <option value={step.in}>{step.in}</option>
            )}
            {refChoices.map((ref) => (
              <option key={ref} value={ref}>
                {ref}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <div style={{ display: "grid", gap: "0.45rem" }}>
          <span style={{ fontSize: "0.85rem", fontWeight: 600 }}>
            {labels.inputBinding}
          </span>
          {Object.entries(step.in).map(([slot, binding]) => (
            <label
              key={slot}
              style={{ display: "grid", gap: "0.2rem", fontSize: "0.82rem" }}
            >
              <code>{slot}</code>
              <select
                value={binding}
                onChange={(e) =>
                  onChange({
                    ...step,
                    in: {
                      ...(step.in as Record<string, string>),
                      [slot]: e.target.value,
                    },
                  })
                }
              >
                {!refChoices.includes(binding) && (
                  <option value={binding}>{binding}</option>
                )}
                {refChoices.map((ref) => (
                  <option key={ref} value={ref}>
                    {ref}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}

      <label style={{ display: "grid", gap: "0.25rem", fontSize: "0.85rem" }}>
        <span>{labels.whenGuard}</span>
        <input
          type="text"
          placeholder="$params.flag"
          value={step.when ?? ""}
          onChange={(e) =>
            onChange({
              ...step,
              when: e.target.value.trim() ? e.target.value.trim() : undefined,
            })
          }
        />
      </label>

      <div style={{ display: "grid", gap: "0.5rem" }}>
        <strong style={{ fontSize: "0.85rem" }}>{labels.optionsHeading}</strong>
        {Object.keys(properties).length === 0 && (
          <p style={{ fontSize: "0.8rem", opacity: 0.7 }}>{labels.noOptions}</p>
        )}
        {Object.entries(properties).map(([key, prop]) => {
          const val = step.with?.[key] ?? prop.default ?? "";
          if (prop.type === "boolean" && typeof val !== "string") {
            return (
              <label
                key={key}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.45rem",
                  fontSize: "0.85rem",
                }}
              >
                <input
                  type="checkbox"
                  checked={Boolean(val)}
                  onChange={(e) => updateOption(key, e.target.checked)}
                />
                <span>
                  <code>{key}</code>
                  {prop.description ? ` — ${prop.description}` : ""}
                </span>
              </label>
            );
          }
          if (
            prop.enum &&
            prop.enum.length > 0 &&
            !(typeof val === "string" && val.startsWith("$params."))
          ) {
            return (
              <label
                key={key}
                style={{ display: "grid", gap: "0.2rem", fontSize: "0.83rem" }}
              >
                <span>
                  <code>{key}</code>
                </span>
                <select
                  value={String(val)}
                  onChange={(e) =>
                    updateOption(
                      key,
                      prop.type === "integer" || prop.type === "number"
                        ? Number(e.target.value)
                        : e.target.value,
                    )
                  }
                >
                  {prop.enum.map((opt) => (
                    <option key={String(opt)} value={String(opt)}>
                      {String(opt)}
                    </option>
                  ))}
                </select>
              </label>
            );
          }
          if (
            (prop.type === "integer" || prop.type === "number") &&
            !(typeof val === "string" && val.startsWith("$params."))
          ) {
            return (
              <label
                key={key}
                style={{ display: "grid", gap: "0.2rem", fontSize: "0.83rem" }}
              >
                <span>
                  <code>{key}</code>
                </span>
                <input
                  type="number"
                  min={prop.minimum}
                  max={prop.maximum}
                  value={String(val)}
                  onChange={(e) =>
                    updateOption(
                      key,
                      e.target.value === ""
                        ? undefined
                        : Number(e.target.value),
                    )
                  }
                />
              </label>
            );
          }
          return (
            <label
              key={key}
              style={{ display: "grid", gap: "0.2rem", fontSize: "0.83rem" }}
            >
              <span>
                <code>{key}</code>
                {prop.description ? (
                  <span style={{ opacity: 0.7 }}> — {prop.description}</span>
                ) : null}
              </span>
              <input
                type="text"
                value={String(val)}
                onChange={(e) => updateOption(key, e.target.value)}
              />
            </label>
          );
        })}
      </div>
    </div>
  );
}
