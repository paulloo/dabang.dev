import type { KeyboardEvent, ReactNode } from "react";
import type { QueueItem } from "../queue/types";
import { CloseIcon, DownloadIcon, FilmIcon, RetryIcon, SpinnerIcon } from "./icons";

export type VideoQueueListProps = {
  items: readonly QueueItem[];
  isProcessing: boolean;
  downloadTitle: string;
  renderSubline: (item: QueueItem) => ReactNode;
  onRetry: (id: string) => void;
  onRemove: (id: string) => void;
  // Both optional and unused by video-compress today: with neither passed,
  // rows render with no selection affordance at all (no class, no role, no
  // aria-pressed, no tabIndex, no handlers) — identical to before this pair
  // of props existed.
  selectedId?: string | null;
  onSelect?: (id: string) => void;
};

// Enter/Space activates a row the same way a click does, mirroring native
// button semantics for a focusable, non-native-interactive element.
function handleRowKeyDown(
  event: KeyboardEvent<HTMLLIElement>,
  id: string,
  onSelect: (id: string) => void,
) {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  onSelect(id);
}

export function VideoQueueList({
  items,
  isProcessing,
  downloadTitle,
  renderSubline,
  onRetry,
  onRemove,
  selectedId,
  onSelect,
}: VideoQueueListProps) {
  if (items.length === 0) return null;

  return (
    <ul className="queue-list">
      {items.map((item) => {
        const isSelected = onSelect ? item.id === selectedId : false;
        const className = `queue-item status-${item.status}${isSelected ? " is-selected" : ""}`;

        return (
          <li
            key={item.id}
            className={className}
            role={onSelect ? "button" : undefined}
            aria-pressed={onSelect ? isSelected : undefined}
            onClick={onSelect ? () => onSelect(item.id) : undefined}
            tabIndex={onSelect ? 0 : undefined}
            onKeyDown={
              onSelect
                ? (event) => handleRowKeyDown(event, item.id, onSelect)
                : undefined
            }
          >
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
                  onClick={(event) => event.stopPropagation()}
                  onKeyDown={(event) => event.stopPropagation()}
                >
                  <DownloadIcon />
                </a>
              )}
              {item.status === "error" && (
                <button
                  className="icon-button"
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onRetry(item.id);
                  }}
                  onKeyDown={(event) => event.stopPropagation()}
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
                  onClick={(event) => {
                    event.stopPropagation();
                    onRemove(item.id);
                  }}
                  onKeyDown={(event) => event.stopPropagation()}
                  disabled={isProcessing}
                  title="移除"
                  aria-label="移除"
                >
                  <CloseIcon />
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
