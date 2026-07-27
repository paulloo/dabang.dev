import type { ReactNode } from "react";
import type { QueueItem } from "../queue/types";
import { CloseIcon, DownloadIcon, FilmIcon, RetryIcon, SpinnerIcon } from "./icons";

export type VideoQueueListProps = {
  items: readonly QueueItem[];
  isProcessing: boolean;
  downloadTitle: string;
  renderSubline: (item: QueueItem) => ReactNode;
  onRetry: (id: string) => void;
  onRemove: (id: string) => void;
};

export function VideoQueueList({
  items,
  isProcessing,
  downloadTitle,
  renderSubline,
  onRetry,
  onRemove,
}: VideoQueueListProps) {
  if (items.length === 0) return null;

  return (
    <ul className="queue-list">
      {items.map((item) => (
        <li key={item.id} className={`queue-item status-${item.status}`}>
          <div className="queue-thumb">
            <FilmIcon />
          </div>
          <div className="queue-meta">
            <strong title={item.file.name}>
              {item.result ? item.result.filename : item.file.name}
            </strong>
            <span
              className={`queue-sub${item.status === "error" ? " is-error" : ""}`}
            >
              {renderSubline(item)}
            </span>
            {item.status === "processing" && (
              <div
                className="progress-track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(item.progress * 100)}
              >
                <div
                  className="progress-fill"
                  style={{ width: `${Math.round(item.progress * 100)}%` }}
                />
              </div>
            )}
          </div>
          <div className="queue-actions">
            {item.status === "processing" && (
              <span className="status-chip">
                <SpinnerIcon />
                {Math.round(item.progress * 100)}%
              </span>
            )}
            {item.status === "done" && item.result && (
              <a
                className="icon-button"
                href={item.result.url}
                download={item.result.filename}
                title={downloadTitle}
                aria-label={`下载 ${item.result.filename}`}
              >
                <DownloadIcon />
              </a>
            )}
            {item.status === "error" && (
              <button
                className="icon-button"
                type="button"
                onClick={() => onRetry(item.id)}
                disabled={isProcessing}
                title="重试"
                aria-label="重试"
              >
                <RetryIcon />
              </button>
            )}
            {item.status !== "processing" && (
              <button
                className="icon-button ghost"
                type="button"
                onClick={() => onRemove(item.id)}
                disabled={isProcessing}
                title="移除"
                aria-label="移除"
              >
                <CloseIcon />
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
