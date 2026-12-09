import { useMessages } from "@repo/i18n";
import { workflowMessages } from "../../lib/workflows/messages";
import type { useWorkflowModel } from "../../lib/workflows/use-workflow-model";

export type WorkflowModelState = ReturnType<typeof useWorkflowModel>;

function downloadPercentage(
  progress: WorkflowModelState["progress"],
): number | null {
  if (!progress?.total) return null;
  return Math.min(
    100,
    Math.max(0, Math.round((progress.received / progress.total) * 100)),
  );
}

/**
 * Controls the optional background-removal step, including device backend
 * check, explicit download consent, download progress, and error states.
 */
export function BackgroundToggle({
  model,
  disabled = false,
}: {
  model: WorkflowModelState;
  disabled?: boolean;
}) {
  const m = useMessages(workflowMessages);
  const checked =
    model.enabled && model.status !== "unsupported" && model.status !== "error";
  const pct = downloadPercentage(model.progress);

  return (
    <section className="wf-panel wf-bg-toggle">
      <label className="wf-switch-row" htmlFor="wf-bg-toggle">
        <span className="wf-switch-copy">
          <strong>{m.removeBackground}</strong>
          <small>{m.removeBackgroundHint}</small>
        </span>
        <input
          id="wf-bg-toggle"
          type="checkbox"
          role="switch"
          checked={checked}
          disabled={disabled}
          onChange={(event) => void model.setEnabled(event.target.checked)}
        />
      </label>

      {model.status === "checking" && (
        <p className="wf-model-note">{m.modelChecking}</p>
      )}

      {model.status === "needs-consent" && (
        <div className="wf-model-consent">
          <p>{m.modelConsent(model.sizeMb)}</p>
          <button
            type="button"
            className="wf-btn-primary"
            disabled={disabled}
            onClick={() => void model.download()}
          >
            {m.downloadModel}
          </button>
        </div>
      )}

      {model.status === "downloading" && (
        <div className="wf-model-progress">
          <div
            className="wf-progress-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct ?? undefined}
          >
            <span style={{ width: `${pct ?? 100}%` }} />
          </div>
          <div className="wf-progress-meta">
            <span>{m.modelDownloading(pct)}</span>
            <button
              type="button"
              className="wf-btn-ghost"
              onClick={() => model.cancel()}
            >
              {m.cancelDownload}
            </button>
          </div>
        </div>
      )}

      {model.status === "ready" && checked && (
        <p className="wf-model-ready">{m.modelReady}</p>
      )}

      {model.status === "unsupported" && (
        <p className="wf-model-alert" role="alert">
          {m.modelUnsupported}
        </p>
      )}

      {model.status === "error" && (
        <p className="wf-model-alert" role="alert">
          {m.modelError}
        </p>
      )}
    </section>
  );
}
