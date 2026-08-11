import { UploadIcon } from "./icons";
import { useFileDrop, type FileSink } from "./use-file-drop";

export type ImageDropZoneProps = {
  itemCount: number;
  /** `accept` attribute for the hidden file input. */
  accept: string;
  /** Format/size line shown under the headline in the empty state. */
  hint: string;
  /** Empty-state headline. */
  title?: string;
  /** Label on the pill button in the empty state. */
  chooseLabel?: string;
  /** Headline once files are queued. */
  moreTitle?: string;
  /** Set false for single-image tools. */
  multiple?: boolean;
  onFiles: FileSink;
};

/**
 * The image-optimize dropzone, extracted verbatim. Markup and class names are
 * unchanged so the existing `.drop-zone` / `.drop-prompt` CSS keeps applying.
 */
export function ImageDropZone({
  itemCount,
  accept,
  hint,
  title = "拖入图片，可一次多张",
  chooseLabel = "选择图片",
  moreTitle = "继续添加图片",
  multiple = true,
  onFiles,
}: ImageDropZoneProps) {
  const { isDragging, dropZoneProps, inputRef, openPicker, onInputChange } =
    useFileDrop(onFiles);

  return (
    <div
      className={`drop-zone${isDragging ? " is-dragging" : ""}${itemCount > 0 ? " is-compact" : ""}`}
      {...dropZoneProps}
    >
      <button
        className={`drop-prompt${itemCount > 0 ? " compact" : ""}`}
        type="button"
        onClick={openPicker}
      >
        <span className="upload-icon">
          <UploadIcon />
        </span>
        {itemCount > 0 ? (
          <>
            <strong>{moreTitle}</strong>
            <span>
              已选 {itemCount} 张{multiple ? " · 支持一次多选" : ""}
            </span>
          </>
        ) : (
          <>
            <strong>{title}</strong>
            <span>{hint}</span>
            <span className="choose-button">{chooseLabel}</span>
          </>
        )}
      </button>
      <input
        ref={inputRef}
        className="visually-hidden"
        type="file"
        multiple={multiple}
        accept={accept}
        onChange={onInputChange}
      />
    </div>
  );
}
