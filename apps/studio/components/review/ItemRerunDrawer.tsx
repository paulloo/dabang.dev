import { useState } from "react";
import type { JobReviewManifest } from "../../lib/runtime-client";

export function ItemRerunDrawer({
  manifest,
  busy,
  onRerun,
  labels,
}: {
  manifest: JobReviewManifest;
  busy: boolean;
  onRerun: (overrideOptions: Record<string, unknown>) => Promise<void>;
  labels: {
    title: string;
    submit: string;
    running: string;
  };
}) {
  const paramDefs = manifest.recipeSnapshot?.params ?? {};
  const entries = Object.entries(paramDefs);
  const [values, setValues] = useState<Record<string, unknown>>(() => {
    const initial: Record<string, unknown> = {};
    for (const [k, def] of entries) {
      initial[k] = manifest.params?.[k] ?? def.default ?? "";
    }
    return initial;
  });

  if (entries.length === 0) {
    return (
      <button
        type="button"
        className="wf-btn-secondary"
        disabled={busy}
        onClick={() => void onRerun({})}
      >
        {busy ? labels.running : labels.submit}
      </button>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void onRerun(values);
      }}
      style={{
        display: "grid",
        gap: "0.65rem",
        padding: "0.85rem",
        borderRadius: "8px",
        border: "1px solid var(--studio-border, rgba(128,128,128,0.25))",
      }}
    >
      <strong style={{ fontSize: "0.9rem" }}>{labels.title}</strong>
      <div style={{ display: "grid", gap: "0.5rem" }}>
        {entries.map(([key, def]) => (
          <label
            key={key}
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "0.75rem",
              fontSize: "0.85rem",
            }}
          >
            <span>{key}</span>
            {def.type === "boolean" ? (
              <input
                type="checkbox"
                checked={Boolean(values[key])}
                onChange={(e) =>
                  setValues((prev) => ({ ...prev, [key]: e.target.checked }))
                }
              />
            ) : def.enum && def.enum.length > 0 ? (
              <select
                value={String(values[key] ?? "")}
                onChange={(e) =>
                  setValues((prev) => ({ ...prev, [key]: e.target.value }))
                }
              >
                {def.enum.map((opt) => (
                  <option key={String(opt)} value={String(opt)}>
                    {String(opt)}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type={def.type === "number" ? "number" : "text"}
                value={String(values[key] ?? "")}
                onChange={(e) =>
                  setValues((prev) => ({
                    ...prev,
                    [key]:
                      def.type === "number"
                        ? Number(e.target.value)
                        : e.target.value,
                  }))
                }
              />
            )}
          </label>
        ))}
      </div>
      <div>
        <button type="submit" className="wf-btn-secondary" disabled={busy}>
          {busy ? labels.running : labels.submit}
        </button>
      </div>
    </form>
  );
}
