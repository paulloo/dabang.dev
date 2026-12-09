import type { Backend } from "@repo/model-core";
import type {
  PluginWorkerRequest,
  PluginWorkerResponse,
} from "@repo/plugin-sdk";
import { codeOf } from "@repo/workflow-core";
import {
  createBrowserCodecs,
  createCanvasRaster,
} from "@repo/workflow-core/browser";
import {
  createWorkflowHandler,
  type PreparePayload,
  type RunPayload,
} from "./workflow-handler";

const handler = createWorkflowHandler({
  createBase: () => ({
    raster: createCanvasRaster(),
    codecs: createBrowserCodecs(),
  }),
  // ONNX Runtime is multiple MBs of Wasm; only workflows that remove backgrounds load it.
  async loadSegmenter(bytes: ArrayBuffer, backend: Backend) {
    const { createSegmentSession, cutout } = await import("@repo/segment-core");
    const session = await createSegmentSession(bytes, backend);
    return {
      segmenter: { cutout: (pixels) => cutout(session, pixels) },
      backend: session.backend,
      fallbackReason: session.fallbackReason,
    };
  },
});

function reply(
  response: PluginWorkerResponse<unknown>,
  transfer: Transferable[] = [],
): void {
  self.postMessage(response, { transfer });
}

self.onmessage = async (event: MessageEvent<PluginWorkerRequest>) => {
  const { requestId, type, payload } = event.data;
  try {
    if (type === "cancel") {
      handler.cancel();
      reply({ requestId, status: "done", result: null });
    } else if (type === "prepare") {
      reply({
        requestId,
        status: "done",
        result: await handler.prepare(payload as PreparePayload),
      });
    } else if (type === "run") {
      const result = await handler.run(payload as RunPayload, (index, count) =>
        reply({
          requestId,
          status: "progress",
          progress: (index + 1) / count,
          message: String(index),
        }),
      );
      const bytes =
        result.bytes.byteOffset === 0 &&
        result.bytes.byteLength === result.bytes.buffer.byteLength
          ? result.bytes
          : result.bytes.slice();
      reply({ requestId, status: "done", result: { ...result, bytes } }, [
        bytes.buffer,
      ]);
    } else {
      reply({ requestId, status: "error", message: "wf:invalid_workflow" });
    }
  } catch (error) {
    reply({
      requestId,
      status: "error",
      message: `wf:${codeOf(error)}`,
    });
  }
};
