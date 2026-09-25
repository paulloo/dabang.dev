// Must be the worker-safe subpath, never the package root: the root barrel
// pulls in React components, and Vite's dev-mode React Refresh preamble
// dereferences `window`, which does not exist here.
import {
  IMAGE_FORMATS,
  decodeToImageData,
  encodeImageDataToBytes,
  resolveBackground,
} from "@repo/image-core/io";
import { gaussianBlur, type Pixels } from "@repo/image-core/pixels";
import type {
  PluginWorkerRequest,
  PluginWorkerResponse,
} from "@repo/plugin-sdk";
import { unsharpMask } from "./lib/sharpen";
import { validateSettings, type AdjustSettings } from "./lib/adjust-options";
import { settingsForProxy } from "./lib/preview";
import {
  WORKER_ERRORS,
  settingsErrorCode,
  type ExportPayload,
  type ExportResult,
  type LoadPayload,
  type LoadResult,
  type PreviewPayload,
  type PreviewResult,
} from "./protocol";

/**
 * @file All pixel work for the adjust tool, off the main thread.
 *
 * The whole pipeline — decode, filter, encode — runs here, so dragging a slider
 * never competes with React for the main thread (spec 004 PERF-001). The decoded
 * proxy is cached between requests because re-decoding a 24-megapixel JPEG on
 * every slider tick would dominate the frame budget by an order of magnitude.
 */

type Session = {
  file: Blob;
  proxy: Pixels;
  ratio: number;
};

let session: Session | null = null;

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : WORKER_ERRORS.failed;
}

function applyFilter(pixels: Pixels, settings: AdjustSettings): Pixels {
  const check = validateSettings(settings);
  if (!check.ok) throw new Error(settingsErrorCode(check.field));

  if (settings.mode === "blur") return gaussianBlur(pixels, settings.radius);
  return unsharpMask(pixels, {
    radius: settings.radius,
    amount: settings.amount,
    threshold: settings.threshold,
  });
}

async function handleLoad(payload: LoadPayload): Promise<LoadResult> {
  const decoded = await decodeToImageData(payload.file, {
    maxSide: payload.maxSide,
  });

  session = {
    file: payload.file,
    proxy: decoded.data,
    ratio: decoded.data.width / decoded.sourceWidth,
  };

  return {
    // Copy: the proxy stays cached here, so its buffer must not be transferred.
    bytes: new Uint8Array(decoded.data.data),
    width: decoded.data.width,
    height: decoded.data.height,
    sourceWidth: decoded.sourceWidth,
    sourceHeight: decoded.sourceHeight,
    ratio: session.ratio,
    clamped: decoded.clamped,
  };
}

function handlePreview(payload: PreviewPayload): PreviewResult {
  if (!session) throw new Error(WORKER_ERRORS.noImage);

  // The radius the user picked is in full-resolution pixels; on the proxy it has
  // to shrink by the same factor the image did, or the preview overstates it.
  const scaled = settingsForProxy(payload.settings, session.ratio);
  const result = applyFilter(session.proxy, scaled);

  return {
    bytes: new Uint8Array(result.data.buffer, 0, result.data.length),
    width: result.width,
    height: result.height,
  };
}

async function handleExport(payload: ExportPayload): Promise<ExportResult> {
  if (!session) throw new Error(WORKER_ERRORS.noImage);

  // Re-decoded rather than cached: holding a full-resolution RGBA bitmap for the
  // whole session can be 120MB, and export happens once.
  const decoded = await decodeToImageData(session.file);
  const result = applyFilter(decoded.data, payload.settings);

  const bytes = await encodeImageDataToBytes(
    new ImageData(result.data, result.width, result.height),
    payload.format,
    {
      quality: payload.quality,
      // Only flatten when the format cannot carry alpha; passing a transparent
      // backdrop for PNG/WebP would cost an extra canvas composite for nothing.
      background: IMAGE_FORMATS[payload.format].supportsAlpha
        ? undefined
        : resolveBackground(payload.format, false),
    },
  );

  return {
    bytes,
    width: result.width,
    height: result.height,
    clamped: decoded.clamped,
  };
}

self.onmessage = async (event: MessageEvent<PluginWorkerRequest<unknown>>) => {
  const { requestId, type, payload } = event.data;

  try {
    if (type === "load") {
      const result = await handleLoad(payload as LoadPayload);
      respond(requestId, result, [result.bytes.buffer]);
      return;
    }
    if (type === "preview") {
      const result = handlePreview(payload as PreviewPayload);
      respond(requestId, result, [result.bytes.buffer]);
      return;
    }
    if (type === "export") {
      const result = await handleExport(payload as ExportPayload);
      respond(requestId, result, [result.bytes.buffer]);
      return;
    }
    if (type === "release") {
      session = null;
      respond(requestId, null);
      return;
    }
    // Never fall through silently: usePluginWorker resolves on a reply, so an
    // unhandled type would leave the caller's promise pending forever.
    throw new Error(`Unsupported request type: ${type}`);
  } catch (error) {
    const response: PluginWorkerResponse<never> = {
      requestId,
      status: "error",
      message: errorMessage(error),
    };
    self.postMessage(response);
  }
};

function respond<T>(requestId: string, result: T, transfer?: Transferable[]) {
  const response: PluginWorkerResponse<T> = {
    requestId,
    status: "done",
    result,
  };
  self.postMessage(response, transfer ? { transfer } : undefined);
}
