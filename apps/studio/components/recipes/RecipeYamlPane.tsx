import type { RecipeValidationPayload } from "../../lib/runtime-client";

type Props = {
  yaml: string;
  validation: RecipeValidationPayload | null;
  validating: boolean;
  onChangeYaml: (next: string) => void;
  onValidate: () => void;
  labels: {
    heading: string;
    validate: string;
    validating: string;
    validBadge: string;
    invalidBadge: string;
  };
};

export function RecipeYamlPane({
  yaml,
  validation,
  validating,
  onChangeYaml,
  onValidate,
  labels,
}: Props) {
  return (
    <div style={{ display: "grid", gap: "0.65rem" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.5rem",
        }}
      >
        <strong style={{ fontSize: "0.9rem" }}>{labels.heading}</strong>
        <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
          {validation && (
            <span
              style={{
                fontSize: "0.75rem",
                padding: "0.15rem 0.5rem",
                borderRadius: "999px",
                background: validation.ok ? "#dcfce7" : "#fee2e2",
                color: validation.ok ? "#166534" : "#991b1b",
              }}
            >
              {validation.ok ? labels.validBadge : labels.invalidBadge}
            </span>
          )}
          <button
            type="button"
            className="wf-btn-secondary"
            style={{ fontSize: "0.78rem", padding: "0.25rem 0.6rem" }}
            disabled={validating}
            onClick={onValidate}
          >
            {validating ? labels.validating : labels.validate}
          </button>
        </div>
      </div>

      <textarea
        value={yaml}
        onChange={(e) => onChangeYaml(e.target.value)}
        spellCheck={false}
        rows={18}
        aria-label={labels.heading}
        style={{
          width: "100%",
          fontFamily:
            "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
          fontSize: "0.8rem",
          lineHeight: 1.45,
          padding: "0.65rem",
          borderRadius: "8px",
          border: "1px solid var(--border, #d6d3d1)",
          background: "#0f172a",
          color: "#e2e8f0",
        }}
      />

      {validation && validation.diagnostics.length > 0 && (
        <ul
          style={{
            margin: 0,
            padding: "0.6rem 0.85rem",
            borderRadius: "8px",
            background: "#fef2f2",
            color: "#991b1b",
            fontSize: "0.8rem",
            display: "grid",
            gap: "0.35rem",
            listStyle: "none",
          }}
        >
          {validation.diagnostics.map((d) => (
            <li
              key={`${d.code}-${d.stepId ?? "root"}-${d.field ?? ""}-${d.hint}`}
            >
              <strong>[{d.code}]</strong>
              {d.stepId ? (
                <>
                  {" "}
                  @ <code>{d.stepId}</code>
                </>
              ) : null}
              {d.field ? (
                <>
                  {" "}
                  (<code>{d.field}</code>)
                </>
              ) : null}
              : {d.hint}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
