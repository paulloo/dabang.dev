import { useMessages } from "@repo/i18n";
import type { ReactNode } from "react";
import { videoCoreMessages } from "../messages";
import type { QueueItem } from "../queue/types";
import {
  CloseIcon,
  DownloadIcon,
  FilmIcon,
  RetryIcon,
  SpinnerIcon,
} from "./icons";

export type VideoQueueListProps = {
  items: readonly QueueItem[];
  isProcessing: boolean;
  downloadTitle: string;
  renderSubline: (item: QueueItem) => ReactNode;
  onRetry: (id: string) => void;
  onRemove: (id: string) => void;
  // Both optional and unused by video-compress today: with neither passed,
  // rows render with no selection affordance at all (no class, no wrapping
  // button, no handlers) — identical to before this pair of props existed.
  selectedId?: string | null;
  onSelect?: (id: string) => void;
};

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
  const m = useMessages(videoCoreMessages).queueList;
  if (items.length === 0) return null;

  return (
    <ul className="queue-list">
      {items.map((item) => {
        const isSelected = onSelect ? item.id === selectedId : false;
        const className = `queue-item status-${item.status}${isSelected ? " is-selected" : ""}`;
        const filename = item.result ? item.result.filename : item.file.name;

        return (
          // `role="button"` on this <li> used to prune every descendant
          // control (download link, retry/remove buttons) from the a11y
          // tree — ARIA's `button` role only permits presentational
          // children, so Chrome/Firefox collapse them into plain text. The
          // <li> itself now carries no role/tabIndex/keydown; it's a plain
          // pointer-only convenience (clicking anywhere in the row selects
          // it), and the actual selectable, focusable control is the
          // filename <button> below.
          <li
            key={item.id}
            className={className}
            onClick={onSelect ? () => onSelect(item.id) : undefined}
          >
            <div className="queue-thumb">
              <FilmIcon />
            </div>
            <div className="queue-meta">
              {onSelect ? (
                <button
                  type="button"
                  className="queue-name"
                  aria-pressed={isSelected}
                  title={item.file.name}
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelect(item.id);
                  }}
                >
                  {filename}
                </button>
              ) : (
                <strong title={item.file.name}>{filename}</strong>
              )}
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
                  aria-label={m.download(item.result.filename)}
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
                  title={m.retry}
                  aria-label={m.retry}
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
                  title={m.remove}
                  aria-label={m.remove}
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
