import type { PdfItem } from "../hooks/use-pdf-files";

export interface FileListProps {
  items: readonly PdfItem[];
  activeId: string | null;
  selectable: boolean;
  onChoose: (item: PdfItem) => void;
  onMove: (index: number, offset: number) => void;
  onRemove: (id: string) => void;
}

function describe(item: PdfItem): string {
  if (item.status === "probing") return "读取中…";
  if (item.status === "error") return item.error ?? "";
  return `${item.pageCount} 页 · ${(item.file.size / 1024 / 1024).toFixed(1)} MB`;
}

export function FileList({
  items,
  activeId,
  selectable,
  onChoose,
  onMove,
  onRemove,
}: FileListProps) {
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
              aria-label={`选择 ${item.file.name}`}
              checked={activeId === item.id}
              disabled={item.status !== "ready"}
              onChange={() => onChoose(item)}
            />
          )}
          <div>
            <b>{item.file.name}</b>
            <span>{describe(item)}</span>
          </div>
          {!selectable && (
            <>
              <button
                type="button"
                aria-label="上移"
                disabled={index === 0}
                onClick={() => onMove(index, -1)}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label="下移"
                disabled={index === items.length - 1}
                onClick={() => onMove(index, 1)}
              >
                ↓
              </button>
            </>
          )}
          <button
            type="button"
            aria-label={`移除 ${item.file.name}`}
            onClick={() => onRemove(item.id)}
          >
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}
