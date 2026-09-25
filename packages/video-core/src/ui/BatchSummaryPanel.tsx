import { useMessages } from "@repo/i18n";
import { videoCoreMessages } from "../messages";
import { formatBytes } from "../queue/format";
import type { BatchSummary } from "../queue/types";

export type BatchSummaryPanelProps = {
  summary: BatchSummary;
  itemCount: number;
};

export function BatchSummaryPanel({
  summary,
  itemCount,
}: BatchSummaryPanelProps) {
  const m = useMessages(videoCoreMessages).summary;
  if (summary.doneCount === 0 && summary.errorCount === 0) return null;
  const shrank = summary.savings !== null && summary.savings >= 0;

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
      {summary.errorCount > 0 && (
        <p className="summary-note">{m.failedNote(summary.errorCount)}</p>
      )}
    </div>
  );
}
