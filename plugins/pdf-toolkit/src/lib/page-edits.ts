import type { OrganizeOp, Quarter } from "../protocol";

export type EditedPage =
  | { id: string; kind: "source"; sourcePage: number; rotationDelta: Quarter }
  | { id: string; kind: "blank"; sizeFrom: number; rotationDelta: Quarter };

export type EditState = {
  pageCount: number;
  pages: readonly EditedPage[];
  past: readonly (readonly EditedPage[])[];
  future: readonly (readonly EditedPage[])[];
};

export type EditAction =
  | { type: "rotate"; id: string; delta: 90 | -90 }
  | { type: "rotateAll"; delta: 90 | -90 }
  | { type: "remove"; id: string }
  | { type: "insertBlankAfter"; id: string; newId: string }
  | { type: "move"; id: string; toIndex: number }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "reset" };

export type EditSummary = {
  total: number;
  original: number;
  rotated: number;
  deleted: number;
};

export const HISTORY_LIMIT = 50;

export function normalizeQuarter(angle: number): Quarter {
  return ((((Math.round(angle / 90) * 90) % 360) + 360) % 360) as Quarter;
}

function initialPages(pageCount: number): EditedPage[] {
  return Array.from({ length: pageCount }, (_, index) => ({
    id: `p${index + 1}`,
    kind: "source" as const,
    sourcePage: index + 1,
    rotationDelta: 0 as const,
  }));
}

export function createEditState(pageCount: number): EditState {
  return { pageCount, pages: initialPages(pageCount), past: [], future: [] };
}

function isPristine(pages: readonly EditedPage[], pageCount: number): boolean {
  return (
    pages.length === pageCount &&
    pages.every(
      (page, index) =>
        page.kind === "source" &&
        page.sourcePage === index + 1 &&
        page.rotationDelta === 0,
    )
  );
}

export function isDirty(state: EditState): boolean {
  return !isPristine(state.pages, state.pageCount);
}

function rotated(page: EditedPage, delta: number): EditedPage {
  return {
    ...page,
    rotationDelta: normalizeQuarter(page.rotationDelta + delta),
  };
}

/** 无效动作返回原数组引用，调用方据此判断是否入撤销栈。 */
function applyEdit(
  state: EditState,
  action: EditAction,
): readonly EditedPage[] {
  const { pages } = state;
  const index =
    "id" in action ? pages.findIndex((page) => page.id === action.id) : -1;

  switch (action.type) {
    case "rotate":
      return index < 0
        ? pages
        : pages.map((page, i) =>
            i === index ? rotated(page, action.delta) : page,
          );
    case "rotateAll":
      return pages.length
        ? pages.map((page) => rotated(page, action.delta))
        : pages;
    case "remove":
      return index < 0 ? pages : pages.filter((_, i) => i !== index);
    case "insertBlankAfter": {
      if (index < 0 || pages.some((page) => page.id === action.newId))
        return pages;
      const target = pages[index];
      const blank: EditedPage = {
        id: action.newId,
        kind: "blank",
        sizeFrom:
          target.kind === "source" ? target.sourcePage : target.sizeFrom,
        rotationDelta: 0,
      };
      return [...pages.slice(0, index + 1), blank, ...pages.slice(index + 1)];
    }
    case "move": {
      if (index < 0) return pages;
      const without = pages.filter((_, i) => i !== index);
      const to = Math.min(
        Math.max(Math.trunc(action.toIndex), 0),
        without.length,
      );
      return to === index
        ? pages
        : [...without.slice(0, to), pages[index], ...without.slice(to)];
    }
    case "reset":
      return isPristine(pages, state.pageCount)
        ? pages
        : initialPages(state.pageCount);
    default:
      return pages;
  }
}

function pushHistory(
  past: EditState["past"],
  pages: readonly EditedPage[],
): readonly (readonly EditedPage[])[] {
  return [...past, pages].slice(-HISTORY_LIMIT);
}

export function editReducer(state: EditState, action: EditAction): EditState {
  if (action.type === "undo") {
    if (state.past.length === 0) return state;
    return {
      ...state,
      pages: state.past[state.past.length - 1],
      past: state.past.slice(0, -1),
      future: [state.pages, ...state.future],
    };
  }
  if (action.type === "redo") {
    if (state.future.length === 0) return state;
    const [next, ...rest] = state.future;
    return {
      ...state,
      pages: next,
      past: pushHistory(state.past, state.pages),
      future: rest,
    };
  }
  const pages = applyEdit(state, action);
  if (pages === state.pages) return state;
  return {
    ...state,
    pages,
    past: pushHistory(state.past, state.pages),
    future: [],
  };
}

export function summarizeEdits(state: EditState): EditSummary {
  const kept = new Set(
    state.pages.flatMap((page) =>
      page.kind === "source" ? [page.sourcePage] : [],
    ),
  );
  return {
    total: state.pages.length,
    original: state.pageCount,
    rotated: state.pages.filter((page) => page.rotationDelta !== 0).length,
    deleted: state.pageCount - kept.size,
  };
}

export function toOrganizeOps(pages: readonly EditedPage[]): OrganizeOp[] {
  return pages.map((page) =>
    page.kind === "source"
      ? {
          kind: "source",
          sourcePage: page.sourcePage,
          rotationDelta: page.rotationDelta,
        }
      : {
          kind: "blank",
          sizeFrom: page.sizeFrom,
          rotationDelta: page.rotationDelta,
        },
  );
}

export function pageLabel(page: EditedPage, index: number): string {
  return page.kind === "source"
    ? `第 ${page.sourcePage} 页`
    : `第 ${index + 1} 位的空白页`;
}
