import { useMessages } from "@repo/i18n";
import { useRef } from "react";
import { shellMessages } from "../messages";

export interface ImportZoneProps {
  onFiles: (files: FileList | null) => void;
}

export function ImportZone({ onFiles }: ImportZoneProps) {
  const m = useMessages(shellMessages).importZone;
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
        <b>{m.title}</b>
        <span>{m.hint}</span>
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
