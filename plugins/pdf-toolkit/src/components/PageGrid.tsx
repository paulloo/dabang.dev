import { useMessages } from "@repo/i18n";
import { memo, useCallback, useMemo, useRef } from "react";
import type {
  PageThumbnails,
  ThumbnailState,
} from "../hooks/use-page-thumbnails";
import { selectionMessages } from "../modes/selection-messages";
import { PageThumb } from "./PageThumb";

export interface PageGridProps {
  pageCount: number;
  selected: readonly number[];
  showOrder: boolean;
  onToggle: (page: number) => void;
  thumbnails: PageThumbnails;
}

interface PageCellProps {
  page: number;
  position: number | undefined;
  showOrder: boolean;
  state: ThumbnailState | undefined;
  observe: PageThumbnails["observe"];
  onToggle: (page: number) => void;
}

// 每完成一张缩略图整个网格都会重渲染，单元格必须 memo，否则千页文档会反复 diff 全部按钮。
const PageCell = memo(function PageCell({
  page,
  position,
  showOrder,
  state,
  observe,
  onToggle,
}: PageCellProps) {
  const m = useMessages(selectionMessages).range;
  const selected = position !== undefined;
  return (
    <button
      type="button"
      data-page={page}
      ref={observe}
      className={selected ? "active" : ""}
      aria-label={m.pageAria(page)}
      aria-pressed={selected}
      onClick={() => onToggle(page)}
    >
      <PageThumb state={state} rotation={0} />
      <span className="page-number">{page}</span>
      {showOrder && selected && <small>{position + 1}</small>}
    </button>
  );
});

export function PageGrid({
  pageCount,
  selected,
  showOrder,
  onToggle,
  thumbnails,
}: PageGridProps) {
  const m = useMessages(selectionMessages).range;
  const positions = useMemo(
    () => new Map(selected.map((page, index) => [page, index])),
    [selected],
  );
  // onToggle 每次外壳渲染都是新函数；经 ref 转成稳定引用，PageCell 的 memo 才有效。
  const toggleRef = useRef(onToggle);
  toggleRef.current = onToggle;
  const stableToggle = useCallback(
    (page: number) => toggleRef.current(page),
    [],
  );

  return (
    <div className="page-grid" aria-label={m.gridAria}>
      {Array.from({ length: pageCount }, (_, index) => index + 1).map(
        (page) => (
          <PageCell
            key={page}
            page={page}
            position={positions.get(page)}
            showOrder={showOrder}
            state={thumbnails.thumbnails.get(page)}
            observe={thumbnails.observe}
            onToggle={stableToggle}
          />
        ),
      )}
    </div>
  );
}
