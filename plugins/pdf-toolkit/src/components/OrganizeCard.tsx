import { memo } from "react";
import type {
  PageThumbnails,
  ThumbnailState,
} from "../hooks/use-page-thumbnails";
import { pageLabel, type EditAction, type EditedPage } from "../lib/page-edits";
import { PageThumb } from "./PageThumb";

export interface OrganizeCardProps {
  page: EditedPage;
  index: number;
  total: number;
  thumbnail: ThumbnailState | undefined;
  observe: PageThumbnails["observe"];
  onAction: (action: EditAction) => void;
  onBlankId: () => string;
}

const DRAG_TYPE = "application/x-dabang-page-id";

export const OrganizeCard = memo(function OrganizeCard(
  props: OrganizeCardProps,
) {
  const { page, index, total, thumbnail, observe, onAction, onBlankId } = props;
  const label = pageLabel(page, index);
  const isSource = page.kind === "source";

  return (
    <li
      className="organize-card"
      data-source={isSource ? page.sourcePage : "blank"}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, page.id);
        event.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes(DRAG_TYPE))
          event.preventDefault();
      }}
      onDrop={(event) => {
        event.preventDefault();
        const id = event.dataTransfer.getData(DRAG_TYPE);
        if (id && id !== page.id)
          onAction({ type: "move", id, toIndex: index });
      }}
    >
      <span
        className="organize-thumb"
        data-page={isSource ? page.sourcePage : undefined}
        ref={isSource ? observe : undefined}
      >
        <PageThumb
          state={thumbnail}
          rotation={page.rotationDelta}
          blank={!isSource}
        />
      </span>
      <span className="organize-meta">
        <b>{index + 1}</b>
        <small>{isSource ? `原 ${page.sourcePage}` : "空白"}</small>
      </span>
      <div className="organize-actions">
        <button
          type="button"
          aria-label={`将${label}左转 90 度`}
          onClick={() => onAction({ type: "rotate", id: page.id, delta: -90 })}
        >
          ↺
        </button>
        <button
          type="button"
          aria-label={`将${label}右转 90 度`}
          onClick={() => onAction({ type: "rotate", id: page.id, delta: 90 })}
        >
          ↻
        </button>
        <button
          type="button"
          aria-label={`删除${label}`}
          onClick={() => onAction({ type: "remove", id: page.id })}
        >
          ✕
        </button>
        <details>
          <summary aria-label={`${label}的更多操作`}>⋯</summary>
          <div className="organize-more">
            <button
              type="button"
              aria-label={`在${label}后插入空白页`}
              onClick={() =>
                onAction({
                  type: "insertBlankAfter",
                  id: page.id,
                  newId: onBlankId(),
                })
              }
            >
              插入空白页
            </button>
            <button
              type="button"
              aria-label={`将${label}前移`}
              disabled={index === 0}
              onClick={() =>
                onAction({ type: "move", id: page.id, toIndex: index - 1 })
              }
            >
              前移
            </button>
            <button
              type="button"
              aria-label={`将${label}后移`}
              disabled={index === total - 1}
              onClick={() =>
                onAction({ type: "move", id: page.id, toIndex: index + 1 })
              }
            >
              后移
            </button>
          </div>
        </details>
      </div>
    </li>
  );
});
