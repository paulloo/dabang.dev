import { useMessages } from "@repo/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { OrganizeCard } from "../components/OrganizeCard";
import type { PageThumbnails } from "../hooks/use-page-thumbnails";
import { describeEdit } from "../lib/edit-announcements";
import {
  summarizeEdits,
  type EditAction,
  type EditState,
} from "../lib/page-edits";
import { organizeMessages } from "./organize-messages";

export interface OrganizeModeProps {
  state: EditState;
  dispatch: (action: EditAction) => void;
  thumbnails: PageThumbnails;
}

function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.isContentEditable
  );
}

export function OrganizeMode({
  state,
  dispatch,
  thumbnails,
}: OrganizeModeProps) {
  const m = useMessages(organizeMessages);
  const [announcement, setAnnouncement] = useState("");
  const pagesRef = useRef(state.pages);
  pagesRef.current = state.pages;

  // 稳定引用：卡片是 memo 组件，键盘监听也只注册一次。
  const perform = useCallback(
    (action: EditAction) => {
      setAnnouncement(describeEdit(pagesRef.current, action, m));
      dispatch(action);
    },
    [dispatch, m],
  );
  const blankId = useCallback(() => `blank-${crypto.randomUUID()}`, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z")
        return;
      if (isTextField(event.target)) return;
      event.preventDefault();
      perform({ type: event.shiftKey ? "redo" : "undo" });
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [perform]);

  const summary = summarizeEdits(state);

  return (
    <section className="pdf-organize">
      <div className="organize-toolbar">
        <button
          type="button"
          disabled={state.past.length === 0}
          onClick={() => perform({ type: "undo" })}
        >
          {m.toolbar.undo}
        </button>
        <button
          type="button"
          disabled={state.future.length === 0}
          onClick={() => perform({ type: "redo" })}
        >
          {m.toolbar.redo}
        </button>
        <button
          type="button"
          disabled={state.pages.length === 0}
          onClick={() => perform({ type: "rotateAll", delta: 90 })}
        >
          {m.toolbar.rotateAll}
        </button>
        <button type="button" onClick={() => perform({ type: "reset" })}>
          {m.toolbar.reset}
        </button>
      </div>
      <p className="pdf-note">{m.summary(summary)}</p>
      {thumbnails.unavailable && (
        <p className="pdf-note">{m.previewUnavailable}</p>
      )}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      <ol className="organize-grid">
        {state.pages.map((page, index) => (
          <OrganizeCard
            key={page.id}
            page={page}
            index={index}
            total={state.pages.length}
            thumbnail={
              page.kind === "source"
                ? thumbnails.thumbnails.get(page.sourcePage)
                : undefined
            }
            observe={thumbnails.observe}
            onAction={perform}
            onBlankId={blankId}
          />
        ))}
      </ol>
      <p className="pdf-note">{m.structureNote}</p>
    </section>
  );
}
