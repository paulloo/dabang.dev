import { useMessages } from "@repo/i18n";
import { PageGrid } from "../components/PageGrid";
import type { PageThumbnails } from "../hooks/use-page-thumbnails";
import { errorMessages, formatPdfError } from "../lib/error-messages";
import type { PdfError } from "../lib/errors";
import type { SelectionMode } from "../lib/selection";
import type { SplitGrouping } from "../protocol";
import { selectionMessages } from "./selection-messages";

export interface RangeSelectionProps {
  mode: SelectionMode;
  pageCount: number;
  rangeInput: string;
  onRangeInput: (value: string) => void;
  grouping: SplitGrouping;
  onGrouping: (value: SplitGrouping) => void;
  rangeError: PdfError | null;
  selected: readonly number[];
  onToggle: (page: number) => void;
  thumbnails: PageThumbnails;
}

export function RangeSelection(props: RangeSelectionProps) {
  const {
    mode,
    pageCount,
    rangeInput,
    onRangeInput,
    grouping,
    onGrouping,
    rangeError,
    selected,
    onToggle,
    thumbnails,
  } = props;
  const m = useMessages(selectionMessages).range;
  const errors = useMessages(errorMessages);
  return (
    <section className="pdf-selection">
      <label>
        {m.label}
        <input
          value={rangeInput}
          onChange={(event) => onRangeInput(event.target.value)}
          placeholder={m.placeholder}
        />
      </label>
      {mode === "split" && (
        <fieldset>
          <legend>{m.groupingLegend}</legend>
          <label>
            <input
              type="radio"
              checked={grouping === "single"}
              onChange={() => onGrouping("single")}
            />{" "}
            {m.single}
          </label>
          <label>
            <input
              type="radio"
              checked={grouping === "per-range"}
              onChange={() => onGrouping("per-range")}
            />{" "}
            {m.perRange}
          </label>
        </fieldset>
      )}
      {rangeError && (
        <p className="pdf-error" role="alert">
          {formatPdfError(rangeError, errors)}
        </p>
      )}
      {thumbnails.unavailable && (
        <p className="pdf-note">{m.previewUnavailable}</p>
      )}
      <PageGrid
        pageCount={pageCount}
        selected={selected}
        showOrder={mode === "reorder"}
        onToggle={onToggle}
        thumbnails={thumbnails}
      />
      <p className="pdf-note">
        {mode === "image"
          ? m.notes.image
          : mode === "stamp"
            ? m.notes.stamp
            : m.notes.copy}
      </p>
    </section>
  );
}
