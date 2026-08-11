import type { WebpEncodeSettings } from "./lib/encode-settings";

export type ResizeRequestPayload = {
  fileBytes: ArrayBuffer;
  targetWidth: number;
  encode: WebpEncodeSettings;
};

export type ResizeResult = {
  bytes: Uint8Array;
  // Reported by the Wasm core, which already knows the post-orientation size.
  // Saves the UI a full decode of the result just to label it.
  width: number;
  height: number;
};
