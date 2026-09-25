import type {
  PluginWorkerRequest,
  PluginWorkerResponse,
} from "@repo/plugin-sdk";
import { stripMetadata } from "./lib/strip";
import {
  STRIP_FAILED,
  type StripRequestPayload,
  type StripResult,
} from "./protocol";

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : STRIP_FAILED;
}

self.onmessage = (
  event: MessageEvent<PluginWorkerRequest<StripRequestPayload>>,
) => {
  const { requestId, type, payload } = event.data;
  if (type !== "strip") return;

  try {
    const input = new Uint8Array(payload.fileBytes);
    const output = stripMetadata(input, payload.mime);
    const bytes = new Uint8Array(output.byteLength);
    bytes.set(output);
    const response: PluginWorkerResponse<StripResult> = {
      requestId,
      status: "done",
      result: { bytes },
    };
    self.postMessage(response, { transfer: [bytes.buffer] });
  } catch (error) {
    const response: PluginWorkerResponse<StripResult> = {
      requestId,
      status: "error",
      message: errorMessage(error),
    };
    self.postMessage(response);
  }
};
