export type ResizeRequestPayload = {
  fileBytes: ArrayBuffer;
  targetWidth: number;
  quality: number;
};

export type ResizeResult = {
  bytes: Uint8Array;
};
