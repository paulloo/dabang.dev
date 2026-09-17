import { useRef } from "react";

export interface ImportZoneProps {
  onFiles: (files: FileList | null) => void;
}

export function ImportZone({ onFiles }: ImportZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        className="pdf-dropzone"
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          onFiles(event.dataTransfer.files);
        }}
      >
        <b>拖入或选择 PDF</b>
        <span>支持多选，单份最大 100MB</span>
      </button>
      <input
        ref={inputRef}
        hidden
        type="file"
        accept="application/pdf,.pdf"
        multiple
        onChange={(event) => {
          onFiles(event.target.files);
          event.target.value = "";
        }}
      />
    </>
  );
}
