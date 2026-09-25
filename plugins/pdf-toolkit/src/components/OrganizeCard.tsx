import { useMessages } from "@repo/i18n";
import { memo } from "react";
import type {
  PageThumbnails,
  ThumbnailState,
} from "../hooks/use-page-thumbnails";
import { pageLabel } from "../lib/edit-announcements";
import type { EditAction, EditedPage } from "../lib/page-edits";
import { organizeMessages } from "../modes/organize-messages";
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
  const messages = useMessages(organizeMessages);
  const m = messages.card;
  const label = pageLabel(page, index, messages);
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
        <small>{isSource ? m.original(page.sourcePage) : m.blank}</small>
      </span>
      <div className="organize-actions">
        <button
          type="button"
          aria-label={m.rotateLeft(label)}
          onClick={() => onAction({ type: "rotate", id: page.id, delta: -90 })}
        >
          ↺
        </button>
        <button
          type="button"
          aria-label={m.rotateRight(label)}
          onClick={() => onAction({ type: "rotate", id: page.id, delta: 90 })}
        >
          ↻
        </button>
        <button
          type="button"
          aria-label={m.remove(label)}
          onClick={() => onAction({ type: "remove", id: page.id })}
        >
          ✕
        </button>
        <details>
          <summary aria-label={m.more(label)}>⋯</summary>
          <div className="organize-more">
            <button
              type="button"
              aria-label={m.insertAfter(label)}
              onClick={() =>
                onAction({
                  type: "insertBlankAfter",
                  id: page.id,
                  newId: onBlankId(),
                })
              }
            >
              {m.insertBlank}
            </button>
            <button
              type="button"
              aria-label={m.moveEarlierAria(label)}
              disabled={index === 0}
              onClick={() =>
                onAction({ type: "move", id: page.id, toIndex: index - 1 })
              }
            >
              {m.moveEarlier}
            </button>
            <button
              type="button"
              aria-label={m.moveLaterAria(label)}
              disabled={index === total - 1}
              onClick={() =>
                onAction({ type: "move", id: page.id, toIndex: index + 1 })
              }
            >
              {m.moveLater}
            </button>
          </div>
        </details>
      </div>
    </li>
  );
});
