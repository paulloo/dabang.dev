import type { ReactNode } from "react";
import { useMessages } from "@repo/i18n";
import { imageCoreMessages, type BatchNoun } from "../messages";
import { formatBytes } from "../queue/format";
import type { BatchSummary } from "../queue/types";

export type BatchSummaryPanelProps = {
  summary: BatchSummary;
  itemCount: number;
  /** What the failure note counts. Defaults to images. */
  noun?: BatchNoun;
  /**
   * @deprecated Use `noun`. Kept for older callers: "个" maps to `"file"`,
   * anything else to `"image"`.
   */
  unit?: string;
  /** Slot for the download-all button, which each plugin names differently. */
  actions?: ReactNode;
};

/**
 * The before/after metric strip, extracted verbatim from image-optimize so the
 * existing `.batch-summary` / `.summary-metrics` CSS keeps applying.
 */
export function BatchSummaryPanel({
  summary,
  itemCount,
  noun,
  unit,
  actions,
}: BatchSummaryPanelProps) {
  const m = useMessages(imageCoreMessages).summary;
  if (summary.doneCount === 0 && summary.errorCount === 0) return null;
  const shrank = summary.savings !== null && summary.savings >= 0;
  const failedNoun = noun ?? (unit === "个" ? "file" : "image");

  return (
    <div className="batch-summary" aria-live="polite">
      <div className="summary-metrics">
        <div>
          <span>{m.succeeded}</span>
          <strong>
            {summary.doneCount}/{itemCount}
          </strong>
        </div>
        <div>
          <span>{m.before}</span>
          <strong>{formatBytes(summary.totalBefore)}</strong>
        </div>
        <div>
          <span>{m.after}</span>
          <strong>{formatBytes(summary.totalAfter)}</strong>
        </div>
        <div className={shrank ? "positive" : ""}>
          <span>{shrank ? m.saved : m.grew}</span>
          <strong>
            {summary.savings === null
              ? "—"
              : `${Math.abs(summary.savings).toFixed(1)}%`}
          </strong>
        </div>
      </div>
      {actions}
      {summary.errorCount > 0 && (
        <p className="summary-note">
          {m.failedNote(summary.errorCount, failedNoun)}
        </p>
      )}
    </div>
  );
}
