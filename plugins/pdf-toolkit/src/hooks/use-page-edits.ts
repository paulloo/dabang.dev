import { useCallback, useMemo, useState } from "react";
import {
  createEditState,
  editReducer,
  type EditAction,
  type EditState,
} from "../lib/page-edits";

type Target = { id: string; pageCount: number };

/** 编辑 state 与文件 id 绑定：当前文件变化时自动回到该文件的初始 state（spec FR-018）。 */
export function usePageEdits(target: Target | null) {
  const [slot, setSlot] = useState<{ fileId: string; state: EditState } | null>(
    null,
  );
  const targetId = target?.id ?? null;
  const pageCount = target?.pageCount ?? 0;

  const initial = useMemo(
    () => (targetId ? createEditState(pageCount) : null),
    [targetId, pageCount],
  );
  const state = targetId && slot?.fileId === targetId ? slot.state : initial;

  const dispatch = useCallback(
    (action: EditAction) => {
      if (!targetId || !initial) return;
      setSlot((previous) => {
        const base = previous?.fileId === targetId ? previous.state : initial;
        const next = editReducer(base, action);
        return next === base && previous?.fileId === targetId
          ? previous
          : { fileId: targetId, state: next };
      });
    },
    [targetId, initial],
  );

  return { state, dispatch };
}
