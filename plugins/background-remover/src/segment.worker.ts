import type {
  PluginWorkerRequest,
  PluginWorkerResponse,
} from "@repo/plugin-sdk";
import {
  BG_ERRORS,
  createSegmentSession,
  type SegmentSession,
} from "@repo/segment-core";
import type {
  InitPayload,
  InitResult,
  SegmentPayload,
  SegmentResult,
} from "./protocol";

let session: SegmentSession | null = null;

async function initialize(payload: InitPayload): Promise<InitResult> {
  if (session && session.backend === payload.backend) {
    return { backend: session.backend, fallbackReason: session.fallbackReason };
  }
  await session?.release();
  session = null;
  session = await createSegmentSession(payload.modelBytes, payload.backend);
  return { backend: session.backend, fallbackReason: session.fallbackReason };
}

async function segment(payload: SegmentPayload): Promise<SegmentResult> {
  if (!session) throw new Error(BG_ERRORS.notLoaded);
  return session.infer(
    new Uint8ClampedArray(payload.rgba),
    payload.width,
    payload.height,
  );
}

// Returns a code (translated on the main thread) or the raw engine message.
function errorMessage(error: unknown): string {
  const value = error instanceof Error ? error.message : String(error);
  if (/out of memory|oom|allocation/i.test(value)) {
    return BG_ERRORS.outOfMemory;
  }
  return value || BG_ERRORS.inferenceFailed;
}

self.onmessage = async (event: MessageEvent<PluginWorkerRequest>) => {
  const { requestId, type, payload } = event.data;
  try {
    const result =
      type === "init"
        ? await initialize(payload as InitPayload)
        : type === "segment"
          ? await segment(payload as SegmentPayload)
          : null;
    if (!result) return;
    const response: PluginWorkerResponse<typeof result> = {
      requestId,
      status: "done",
      result,
    };
    const transfer = "output" in result ? [result.output.buffer] : [];
    self.postMessage(response, { transfer });
  } catch (error) {
    const response: PluginWorkerResponse<never> = {
      requestId,
      status: "error",
      message: errorMessage(error),
    };
    self.postMessage(response);
  }
};
