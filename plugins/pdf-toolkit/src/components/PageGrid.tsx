import { useMemo } from "react";

export interface PageGridProps {
  pageCount: number;
  selected: readonly number[];
  showOrder: boolean;
  onToggle: (page: number) => void;
}

export function PageGrid({
  pageCount,
  selected,
  showOrder,
  onToggle,
}: PageGridProps) {
  // 大文档下每格 indexOf 是 O(n²)，预先建表。
  const positions = useMemo(
    () => new Map(selected.map((page, index) => [page, index])),
    [selected],
  );
  return (
    <div className="page-grid" aria-label="页码选择">
      {Array.from({ length: pageCount }, (_, index) => index + 1).map(
        (page) => {
          const position = positions.get(page);
          return (
            <button
              type="button"
              key={page}
              className={position !== undefined ? "active" : ""}
              onClick={() => onToggle(page)}
            >
              {page}
              {showOrder && position !== undefined && (
                <small>{position + 1}</small>
              )}
            </button>
          );
        },
      )}
    </div>
  );
}
