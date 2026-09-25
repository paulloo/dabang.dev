import { useMessages } from "@repo/i18n";
import type { PdfItem } from "../hooks/use-pdf-files";
import {
  describeError,
  errorMessages,
  type ErrorMessages,
} from "../lib/error-messages";
import { shellMessages, type ShellMessages } from "../messages";

export interface FileListProps {
  items: readonly PdfItem[];
  activeId: string | null;
  selectable: boolean;
  onChoose: (item: PdfItem) => void;
  onMove: (index: number, offset: number) => void;
  onRemove: (id: string) => void;
}

function describe(
  item: PdfItem,
  m: ShellMessages["fileList"],
  errors: ErrorMessages,
): string {
  if (item.status === "probing") return m.reading;
  if (item.status === "error") return describeError(item.error, errors);
  return m.info(item.pageCount ?? 0, (item.file.size / 1024 / 1024).toFixed(1));
}

export function FileList({
  items,
  activeId,
  selectable,
  onChoose,
  onMove,
  onRemove,
}: FileListProps) {
  const m = useMessages(shellMessages).fileList;
  const errors = useMessages(errorMessages);
  if (items.length === 0) return null;
  return (
    <ul className="pdf-list">
      {items.map((item, index) => (
        <li
          key={item.id}
          className={
            item.status === "error"
              ? "error"
              : activeId === item.id
                ? "selected"
                : ""
          }
        >
          {selectable && (
            <input
              type="radio"
              aria-label={m.choose(item.file.name)}
              checked={activeId === item.id}
              disabled={item.status !== "ready"}
              onChange={() => onChoose(item)}
            />
          )}
          <div>
            <b>{item.file.name}</b>
            <span>{describe(item, m, errors)}</span>
          </div>
          {!selectable && (
            <>
              <button
                type="button"
                aria-label={m.moveUp}
                disabled={index === 0}
                onClick={() => onMove(index, -1)}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={m.moveDown}
                disabled={index === items.length - 1}
                onClick={() => onMove(index, 1)}
              >
                ↓
              </button>
            </>
          )}
          <button
            type="button"
            aria-label={m.remove(item.file.name)}
            onClick={() => onRemove(item.id)}
          >
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}
