import { useMessages } from "@repo/i18n";
import { imageCoreMessages } from "../messages";
import { UploadIcon } from "./icons";
import { useFileDrop, type FileSink } from "./use-file-drop";

export type ImageDropZoneProps = {
  itemCount: number;
  /** `accept` attribute for the hidden file input. */
  accept: string;
  /** Format/size line shown under the headline in the empty state. */
  hint: string;
  /** Empty-state headline. Defaults to localized copy. */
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
  title,
  chooseLabel,
  moreTitle,
  multiple = true,
  onFiles,
}: ImageDropZoneProps) {
  const m = useMessages(imageCoreMessages).dropZone;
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
            <strong>{moreTitle ?? m.moreTitle}</strong>
            <span>{m.selected(itemCount, multiple)}</span>
          </>
        ) : (
          <>
            <strong>{title ?? m.title}</strong>
            <span>{hint}</span>
            <span className="choose-button">{chooseLabel ?? m.choose}</span>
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
