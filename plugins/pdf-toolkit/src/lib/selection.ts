import type { PdfError } from "./errors";
import {
  formatPageRange,
  parsePageRange,
  toReorderSequence,
  toSplitSelection,
  type PageRangeParse,
} from "./page-range";

/** `stamp`：水印 / 页码，选择语义与拆分相同（升序去重）。 */
export type SelectionMode = "split" | "reorder" | "image" | "stamp";

export type SelectionState = {
  parsed: PageRangeParse;
  /** split / image 为升序去重；reorder 为书写顺序。出错时为空数组。 */
  selected: number[];
  rangeError: PdfError | null;
};

export function resolveSelection(
  mode: SelectionMode,
  rangeInput: string,
  pageCount: number,
): SelectionState {
  const parsed = parsePageRange(rangeInput, pageCount);
  if (!parsed.ok) return { parsed, selected: [], rangeError: parsed.error };
  if (mode === "reorder") {
    const sequence = toReorderSequence(parsed);
    return sequence.ok
      ? { parsed, selected: sequence.order, rangeError: null }
      : { parsed, selected: [], rangeError: sequence.error };
  }
  return {
    parsed,
    selected: toSplitSelection(parsed).merged,
    rangeError: null,
  };
}

export function toggleRangeInput(
  mode: SelectionMode,
  selected: readonly number[],
  page: number,
  hasError: boolean,
): string {
  if (hasError) return String(page);
  if (selected.includes(page)) {
    return formatPageRange(selected.filter((n) => n !== page));
  }
  return formatPageRange(
    mode === "reorder"
      ? [...selected, page]
      : [...selected, page].sort((a, b) => a - b),
  );
}
