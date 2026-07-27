import { useRef, useState } from "react";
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
            <strong>继续添加视频</strong>
            <span>已选 {itemCount} 个 · 支持一次多选</span>
          </>
        ) : (
          <>
            <strong>拖入视频，可一次多个</strong>
            <span>{hint}</span>
            <span className="choose-button">选择视频</span>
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
