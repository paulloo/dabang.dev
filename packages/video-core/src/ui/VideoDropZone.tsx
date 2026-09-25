import { useMessages } from "@repo/i18n";
import { useRef, useState } from "react";
import { videoCoreMessages } from "../messages";
import { UploadIcon } from "./icons";

export type VideoDropZoneProps = {
  itemCount: number;
  accept: string;
  hint: string;
  onFiles: (files: FileList | File[] | undefined) => void;
};

export function VideoDropZone({
  itemCount,
  accept,
  hint,
  onFiles,
}: VideoDropZoneProps) {
  const m = useMessages(videoCoreMessages).dropZone;
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div
      className={`drop-zone${isDragging ? " is-dragging" : ""}${itemCount > 0 ? " is-compact" : ""}`}
      onDragEnter={(event) => {
        event.preventDefault();
        setIsDragging(true);
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
          setIsDragging(false);
        }
      }}
      onDrop={(event) => {
        event.preventDefault();
        setIsDragging(false);
        onFiles(event.dataTransfer.files);
      }}
    >
      <button
        className={`drop-prompt${itemCount > 0 ? " compact" : ""}`}
        type="button"
        onClick={() => inputRef.current?.click()}
      >
        <span className="upload-icon">
          <UploadIcon />
        </span>
        {itemCount > 0 ? (
          <>
            <strong>{m.addMore}</strong>
            <span>{m.selected(itemCount)}</span>
          </>
        ) : (
          <>
            <strong>{m.dropHere}</strong>
            <span>{hint}</span>
            <span className="choose-button">{m.choose}</span>
          </>
        )}
      </button>
      <input
        ref={inputRef}
        className="visually-hidden"
        type="file"
        multiple
        accept={accept}
        onChange={(event) => {
          onFiles(event.target.files ?? undefined);
          event.target.value = "";
        }}
      />
    </div>
  );
}
