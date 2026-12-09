import type { Pixels } from "@repo/image-core/pixels";

export type Kind = "bytes" | "image" | "file-ref" | "subtitles" | "text";

export type BytesValue = {
  kind: "bytes";
  name: string;
  mime: string;
  data: Uint8Array<ArrayBuffer>;
};

export type ImageValue = {
  kind: "image";
  name: string;
  pixels: Pixels;
  /** True once a resize kept a source smaller than the target (never upscaled). */
  upscaleSkipped: boolean;
};

/** Reference to a file inside an allowlisted local workspace root (never holds raw media bytes in JS memory). */
export type FileRefValue = {
  kind: "file-ref";
  rootId: string;
  /** POSIX-style path relative to the workspace root (never absolute or containing ..). */
  relPath: string;
  name: string;
  mime: string;
  size: number;
};

export type SubtitlesValue = {
  kind: "subtitles";
  name: string;
  format: "srt" | "vtt";
  content: string;
  language?: string;
};

export type TextValue = {
  kind: "text";
  name: string;
  mime: "text/plain" | "text/markdown";
  content: string;
};

export type AnyValue =
  | BytesValue
  | ImageValue
  | FileRefValue
  | SubtitlesValue
  | TextValue;

export type KindValue<K extends Kind> = K extends "bytes"
  ? BytesValue
  : K extends "image"
    ? ImageValue
    : K extends "file-ref"
      ? FileRefValue
      : K extends "subtitles"
        ? SubtitlesValue
        : TextValue;
