import type {
  PluginWorkerRequest,
  PluginWorkerResponse,
} from "@repo/plugin-sdk";
import { mergePdfs } from "./lib/merge";
import { organizePdf } from "./lib/organize";
import {
  assertOffscreenCanvas,
  createOverlayRasterizer,
  prepareLogo,
  rasterizePageNumberText,
} from "./lib/raster";
import { stampPageNumbers } from "./lib/stamp-page-numbers";
import { stampWatermark } from "./lib/stamp-watermark";
import { loadPdf } from "./lib/pdf-load";
import { pdfError } from "./lib/errors";
import { reorderPdf } from "./lib/reorder";
import { splitPdf } from "./lib/split";
import type {
  MergePayload,
  MergeResult,
  OrganizePayload,
  OrganizeResult,
  PageNumberPayload,
  PageNumberResult,
  ProbePayload,
  ProbeResult,
  ReorderPayload,
  ReorderResult,
  SplitPayload,
  SplitResult,
  WatermarkPayload,
  WatermarkResult,
} from "./protocol";

// Workers can't see the UI locale: coded errors cross as their encoded message and
// are translated on the main thread (see lib/error-messages.ts).
function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return pdfError({ code: "failed" }).message;
}

self.onmessage = async (event: MessageEvent<PluginWorkerRequest>) => {
  const { requestId, type, payload } = event.data;
  try {
    let result:
      | ProbeResult
      | MergeResult
      | SplitResult
      | ReorderResult
      | OrganizeResult
      | WatermarkResult
      | PageNumberResult;
    if (type === "probe") {
      const document = await loadPdf(
        new Uint8Array((payload as ProbePayload).fileBytes),
      );
      result = { pageCount: document.getPageCount() };
    } else if (type === "merge") {
      result = {
        bytes: await mergePdfs(
          (payload as MergePayload).files.map((file) => new Uint8Array(file)),
        ),
      };
    } else if (type === "split") {
      const input = payload as SplitPayload;
      result = {
        outputs: await splitPdf(
          new Uint8Array(input.fileBytes),
          input.groups,
          input.grouping,
        ),
      };
    } else if (type === "reorder") {
      const input = payload as ReorderPayload;
      result = {
        bytes: await reorderPdf(new Uint8Array(input.fileBytes), input.order),
      };
    } else if (type === "organize") {
      const input = payload as OrganizePayload;
      result = {
        bytes: await organizePdf(new Uint8Array(input.fileBytes), input.ops),
      };
    } else if (type === "watermark") {
      const input = payload as WatermarkPayload;
      assertOffscreenCanvas();
      await prepareLogo(input.logo);
      result = {
        bytes: await stampWatermark(
          new Uint8Array(input.fileBytes),
          input.pages,
          createOverlayRasterizer(input.settings),
        ),
      };
    } else if (type === "page-numbers") {
      const input = payload as PageNumberPayload;
      result = {
        bytes: await stampPageNumbers(
          new Uint8Array(input.fileBytes),
          input.pages,
          input.options,
          async (text, fontSize, color) => {
            assertOffscreenCanvas();
            return rasterizePageNumberText(text, fontSize, color);
          },
        ),
      };
    } else {
      return;
    }
    const response: PluginWorkerResponse<typeof result> = {
      requestId,
      status: "done",
      result,
    };
    const transfer =
      "bytes" in result
        ? [result.bytes.buffer]
        : "outputs" in result
          ? result.outputs.map((output) => output.bytes.buffer)
          : [];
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
