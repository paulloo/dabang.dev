import type { Pixels } from "@repo/image-core/pixels";

export type Kind = "bytes" | "image";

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

export type AnyValue = BytesValue | ImageValue;
export type KindValue<K extends Kind> = K extends "bytes"
  ? BytesValue
  : ImageValue;
