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
  if (summary.doneCount === 0 && summary.errorCount === 0) return null;
  const shrank = summary.savings !== null && summary.savings >= 0;

  return (
    <div className="batch-summary" aria-live="polite">
      <div className="summary-metrics">
        <div>
          <span>成功</span>
          <strong>
            {summary.doneCount}/{itemCount}
          </strong>
        </div>
        <div>
          <span>处理前</span>
          <strong>{formatBytes(summary.totalBefore)}</strong>
        </div>
        <div>
          <span>处理后</span>
          <strong>{formatBytes(summary.totalAfter)}</strong>
        </div>
        <div className={shrank ? "positive" : ""}>
          <span>{shrank ? "节省" : "增加"}</span>
          <strong>
            {summary.savings === null
              ? "—"
              : `${Math.abs(summary.savings).toFixed(1)}%`}
          </strong>
        </div>
      </div>
      {summary.errorCount > 0 && (
        <p className="summary-note">
          {summary.errorCount} 个处理失败，可单独重试。
        </p>
      )}
    </div>
  );
}
