import {
  useCallback,
  useRef,
  useState,
  type DOMAttributes,
  type DragEvent,
  type RefObject,
} from "react";

export type FileSink = (files: FileList | File[] | undefined) => void;

export type FileDrop = {
  isDragging: boolean;
  /** Spread onto the drop target element. */
  dropZoneProps: Pick<
    DOMAttributes<HTMLElement>,
    "onDragEnter" | "onDragOver" | "onDragLeave" | "onDrop"
  >;
  /** Attach to the hidden `<input type="file">`. */
  inputRef: RefObject<HTMLInputElement | null>;
  /** Opens the OS file picker. */
  openPicker: () => void;
  /** Attach to the hidden input's `onChange`. */
  onInputChange: (event: { target: HTMLInputElement }) => void;
};

/**
 * The drag-and-drop state machine every plugin had copied verbatim.
 *
 * Headless on purpose: the plugins each have their own dropzone markup and CSS,
 * and unifying the *appearance* of shipped tools is a product change, not a
 * refactor. This shares the part that was genuinely identical — and genuinely
 * easy to get wrong.
 */
export function useFileDrop(onFiles: FileSink): FileDrop {
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const openPicker = useCallback(() => {
    inputRef.current?.click();
  }, []);

  const onInputChange = useCallback(
    (event: { target: HTMLInputElement }) => {
      onFiles(event.target.files ?? undefined);
      // Cleared so picking the same file twice in a row still fires a change.
      event.target.value = "";
    },
    [onFiles],
  );

  const dropZoneProps = {
    onDragEnter: (event: DragEvent) => {
      event.preventDefault();
      setIsDragging(true);
    },
    onDragOver: (event: DragEvent) => event.preventDefault(),
    onDragLeave: (event: DragEvent) => {
      // Dragging over a child fires dragleave on the parent; only a departure
      // that lands outside the zone entirely should clear the highlight.
      if (!event.currentTarget.contains(event.relatedTarget as Node)) {
        setIsDragging(false);
      }
    },
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      setIsDragging(false);
      onFiles(event.dataTransfer.files);
    },
  };

  return { isDragging, dropZoneProps, inputRef, openPicker, onInputChange };
}
