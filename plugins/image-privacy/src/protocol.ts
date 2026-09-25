export type StripRequestPayload = {
  fileBytes: ArrayBuffer;
  mime: string;
};

export type StripResult = {
  bytes: Uint8Array;
};

/** Posted when the worker catches something that isn't an Error; translated on the main thread. */
export const STRIP_FAILED = "error:strip-failed";
