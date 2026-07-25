export type StripRequestPayload = {
  fileBytes: ArrayBuffer;
  mime: string;
};

export type StripResult = {
  bytes: Uint8Array;
};
