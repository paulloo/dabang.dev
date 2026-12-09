import { useEffect, useRef } from "react";
import { useMessages } from "@repo/i18n";
import {
  CloseIcon,
  DownloadIcon,
  ImageIcon,
  RetryIcon,
  SparkIcon,
  SpinnerIcon,
  formatBytes,
} from "@repo/image-core";
import {
  workflowMessages,
  type WorkflowMessages,
} from "../../lib/workflows/messages";
import type { RunItem } from "../../lib/workflows/use-workflow-run";

type WorkflowQueueProps = {
  items: readonly RunItem[];
  running: boolean;
  canStart: boolean;
  canRetry: boolean;
  doneCount: number;
  onStart: () => void;
  onCancel: () => void;
  onDownloadAll: () => void;
  onDownloadOne: (id: string) => void;
  onRetry: (id: string) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
};

function ItemThumb({ item }: { item: RunItem }) {
  const imgRef = useRef<HTMLImageElement>(null);
  const canCreateObjectUrl = typeof URL.createObjectURL === "function";

  useEffect(() => {
    if (!canCreateObjectUrl) return;
    const img = imgRef.current;
    if (!img) return;
    const source = item.result
      ? new Blob([item.result.bytes as Uint8Array<ArrayBuffer>], {
          type: item.result.mime,
        })
      : item.file;
    const url = URL.createObjectURL(source);
    img.hidden = false;
    img.src = url;
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [canCreateObjectUrl, item.file, item.result]);

  if (!canCreateObjectUrl) {
    return (
      <div className="queue-thumb">
        <ImageIcon />
      </div>
    );
  }

  return (
    <div className="queue-thumb">
      <img
        ref={imgRef}
        alt=""
        onError={(event) => {
          event.currentTarget.hidden = true;
        }}
      />
    </div>
  );
}

function ItemMeta({ item, m }: { item: RunItem; m: WorkflowMessages }) {
  const displayName = item.result ? item.result.filename : item.file.name;

  return (
    <div className="queue-meta">
      <strong title={item.file.name}>{displayName}</strong>
      <div className="wf-item-detail">
        <span className={`wf-item-status is-${item.status}`}>
          {m.status[item.status]}
        </span>
        {item.status === "pending" && (
          <span className="queue-sub">{formatBytes(item.file.size)}</span>
        )}
        {item.status === "running" && item.stepCount > 0 && (
          <span className="queue-sub">
            {m.stepProgress(
              Math.min((item.step ?? 0) + 1, item.stepCount),
              item.stepCount,
            )}
          </span>
        )}
        {item.status === "done" && item.result && (
          <span className="queue-sub">
            {`${item.result.width}×${item.result.height} · ${formatBytes(item.result.bytes.byteLength)}`}
          </span>
        )}
        {item.status === "failed" && item.error && (
          <span className="queue-sub is-error">{m.errors[item.error]}</span>
        )}
      </div>
      {item.status === "done" && item.result?.upscaleSkipped && (
        <span className="wf-item-note">{m.notUpscaled}</span>
      )}
    </div>
  );
}

/**
 * Renders the batch item queue with per-item progress, result dimensions,
 * individual download/retry/remove actions, and batch action controls.
 */
export function WorkflowQueue({
  items,
  running,
  canStart,
  canRetry,
  doneCount,
  onStart,
  onCancel,
  onDownloadAll,
  onDownloadOne,
  onRetry,
  onRemove,
  onClear,
}: WorkflowQueueProps) {
  const m = useMessages(workflowMessages);

  return (
    <>
      {items.length > 0 && (
        <ul className="queue-list">
          {items.map((item) => (
            <li
              key={item.id}
              className={`queue-item ${item.status === "failed" ? "status-error" : `status-${item.status}`}`}
            >
              <ItemThumb item={item} />
              <ItemMeta item={item} m={m} />
              <div className="queue-actions">
                {item.status === "running" && (
                  <span className="status-chip">
                    <SpinnerIcon />
                    {m.status.running}
                  </span>
                )}
                {item.status === "done" && item.result && (
                  <button
                    type="button"
                    className="wf-row-btn"
                    onClick={() => onDownloadOne(item.id)}
                    aria-label={`${m.download} ${item.result.filename}`}
                  >
                    <DownloadIcon />
                    <span>{m.download}</span>
                  </button>
                )}
                {(item.status === "failed" || item.status === "cancelled") && (
                  <button
                    type="button"
                    className="wf-row-btn"
                    disabled={!canRetry}
                    onClick={() => onRetry(item.id)}
                  >
                    <RetryIcon />
                    <span>{m.retry}</span>
                  </button>
                )}
                {!running && (
                  <button
                    type="button"
                    className="icon-button ghost"
                    onClick={() => onRemove(item.id)}
                    title={m.remove}
                    aria-label={`${m.remove} ${item.file.name}`}
                  >
                    <CloseIcon />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="wf-actions-bar">
        <button
          type="button"
          className="wf-btn-primary"
          disabled={!canStart}
          onClick={onStart}
        >
          <SparkIcon />
          <span>{m.start}</span>
        </button>

        {running && (
          <button type="button" className="wf-btn-secondary" onClick={onCancel}>
            {m.cancel}
          </button>
        )}

        <button
          type="button"
          className="wf-btn-secondary"
          disabled={doneCount === 0}
          onClick={onDownloadAll}
        >
          <DownloadIcon />
          <span>{m.downloadAll}</span>
        </button>

        {!running && items.length > 0 && (
          <button type="button" className="wf-btn-text" onClick={onClear}>
            {m.clear}
          </button>
        )}
      </div>
    </>
  );
}
