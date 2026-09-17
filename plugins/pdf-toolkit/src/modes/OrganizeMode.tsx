import { useCallback, useEffect, useRef, useState } from "react";
import { OrganizeCard } from "../components/OrganizeCard";
import type { PageThumbnails } from "../hooks/use-page-thumbnails";
import { describeEdit } from "../lib/edit-announcements";
import {
  summarizeEdits,
  type EditAction,
  type EditState,
} from "../lib/page-edits";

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
  const [announcement, setAnnouncement] = useState("");
  const pagesRef = useRef(state.pages);
  pagesRef.current = state.pages;

  // 稳定引用：卡片是 memo 组件，键盘监听也只注册一次。
  const perform = useCallback(
    (action: EditAction) => {
      setAnnouncement(describeEdit(pagesRef.current, action));
      dispatch(action);
    },
    [dispatch],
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
          撤销
        </button>
        <button
          type="button"
          disabled={state.future.length === 0}
          onClick={() => perform({ type: "redo" })}
        >
          重做
        </button>
        <button
          type="button"
          disabled={state.pages.length === 0}
          onClick={() => perform({ type: "rotateAll", delta: 90 })}
        >
          全部右转 90°
        </button>
        <button type="button" onClick={() => perform({ type: "reset" })}>
          重置
        </button>
      </div>
      <p className="pdf-note">
        共 {summary.total} 页（原 {summary.original} 页）· 已旋转{" "}
        {summary.rotated} 页 · 已删除 {summary.deleted} 页
      </p>
      {thumbnails.unavailable && (
        <p className="pdf-note">无法生成预览，仍可按页码操作。</p>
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
      <p className="pdf-note">
        复制页面时，书签、大纲等文档级结构可能不会保留。
      </p>
    </section>
  );
}
