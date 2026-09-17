import { PageGrid } from "../components/PageGrid";
import type { PageThumbnails } from "../hooks/use-page-thumbnails";
import type { SelectionMode } from "../lib/selection";
import type { SplitGrouping } from "../protocol";

export interface RangeSelectionProps {
  mode: SelectionMode;
  pageCount: number;
  rangeInput: string;
  onRangeInput: (value: string) => void;
  grouping: SplitGrouping;
  onGrouping: (value: SplitGrouping) => void;
  rangeError: string | null;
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
  return (
    <section className="pdf-selection">
      <label>
        页码范围
        <input
          value={rangeInput}
          onChange={(event) => onRangeInput(event.target.value)}
          placeholder="例如：1,5-12,30-"
        />
      </label>
      {mode === "split" && (
        <fieldset>
          <legend>导出方式</legend>
          <label>
            <input
              type="radio"
              checked={grouping === "single"}
              onChange={() => onGrouping("single")}
            />{" "}
            合并为一份
          </label>
          <label>
            <input
              type="radio"
              checked={grouping === "per-range"}
              onChange={() => onGrouping("per-range")}
            />{" "}
            每个范围一份
          </label>
        </fieldset>
      )}
      {rangeError && (
        <p className="pdf-error" role="alert">
          {rangeError}
        </p>
      )}
      {thumbnails.unavailable && (
        <p className="pdf-note">无法生成预览，仍可按页码操作。</p>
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
          ? "导出为图片会丢失文字层，结果无法再检索或复制文本。"
          : mode === "stamp"
            ? "水印与页码会叠加在所选页面的最上层。"
            : "复制页面时，书签、大纲等文档级结构可能不会保留。"}
      </p>
    </section>
  );
}
