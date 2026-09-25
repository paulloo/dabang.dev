// Must be the worker-safe subpath, never the package root: the root barrel
// pulls in React components, and Vite's dev-mode React Refresh preamble
// dereferences `window`, which does not exist here.
import {
  IMAGE_FORMATS,
  decodeToImageData,
  encodeImageDataToBytes,
  resolveBackground,
} from "@repo/image-core/io";
import type {
  PluginWorkerRequest,
  PluginWorkerResponse,
} from "@repo/plugin-sdk";
import {
  RENDER_ERRORS,
  canvasFromImageData,
  drawWatermark,
  hasLogoBitmap,
  setLogoBitmap,
} from "@repo/watermark-core/render";
import type {
  PreviewPayload,
  PreviewResult,
  RenderPayload,
  RenderResult,
  SetLogoPayload,
} from "./protocol";
import { WORKER_ERRORS, unsupportedRequest } from "./worker-errors";

/**
 * @file 水印批量渲染，运行在主线程之外。
 *
 * 与 image-mosaic（一张图、多次编辑）相反，这里是「一份参数 × N 张图」，所以
 * `render` 是无状态的单张调用：每次都重新解码，互不缓存彼此的结果——那会让
 * 内存占用随批量大小线性增长。真正值得缓存的只有两样：预览图的解码结果
 * （反复调参数不用重新解码同一张图）和 Logo 位图（批量里的每一张图都要用
 * 同一个 Logo，理由与缓存实现见 `@repo/watermark-core` 的 `src/lib/render.ts`）。
 */

type PreviewCache = { file: Blob; maxSide: number; data: ImageData };

let previewCache: PreviewCache | null = null;

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : WORKER_ERRORS.renderFailed;
}

function readImageData(canvas: OffscreenCanvas): ImageData {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(RENDER_ERRORS.noCanvas);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/** 引用相等判断"是不是同一份文件"：连续预览同一张图时调用方会传同一个 Blob。 */
async function decodeForPreview(
  file: Blob,
  maxSide: number,
): Promise<ImageData> {
  if (
    previewCache &&
    previewCache.file === file &&
    previewCache.maxSide === maxSide
  ) {
    return previewCache.data;
  }
  const decoded = await decodeToImageData(file, { maxSide });
  previewCache = { file, maxSide, data: decoded.data };
  return decoded.data;
}

async function handlePreview(payload: PreviewPayload): Promise<PreviewResult> {
  const data = await decodeForPreview(payload.file, payload.maxSide);
  const canvas = canvasFromImageData(data);
  drawWatermark(canvas, payload.settings);

  const merged = readImageData(canvas);
  return {
    bytes: new Uint8Array(
      merged.data.buffer,
      merged.data.byteOffset,
      merged.data.byteLength,
    ),
    width: canvas.width,
    height: canvas.height,
  };
}

async function handleRender(payload: RenderPayload): Promise<RenderResult> {
  if (payload.settings.source.kind === "logo" && !hasLogoBitmap()) {
    throw new Error(RENDER_ERRORS.noLogo);
  }

  // 全分辨率单独解码，不经过预览缓存：批量导出时留住每一张的全尺寸位图会让
  // 内存随批量大小线性增长——一张 4000×3000 的图解码后就接近 50MB。
  const decoded = await decodeToImageData(payload.file);
  const canvas = canvasFromImageData(decoded.data);
  drawWatermark(canvas, payload.settings);

  const merged = readImageData(canvas);
  const bytes = await encodeImageDataToBytes(
    new ImageData(merged.data, merged.width, merged.height),
    payload.format,
    {
      quality: payload.quality,
      // 只在目标格式不能带 alpha 时才铺底色：PNG/WebP 传透明底还要多一次画布
      // 合成，白白浪费。
      background: IMAGE_FORMATS[payload.format].supportsAlpha
        ? undefined
        : resolveBackground(payload.format, false),
    },
  );

  return {
    bytes,
    width: canvas.width,
    height: canvas.height,
    clamped: decoded.clamped,
  };
}

async function handleSetLogo(payload: SetLogoPayload): Promise<null> {
  if (!payload.blob) {
    setLogoBitmap(null);
    return null;
  }
  setLogoBitmap(await createImageBitmap(payload.blob));
  return null;
}

self.onmessage = async (event: MessageEvent<PluginWorkerRequest<unknown>>) => {
  const { requestId, type, payload } = event.data;

  try {
    if (type === "setLogo") {
      const result = await handleSetLogo(payload as SetLogoPayload);
      respond(requestId, result);
      return;
    }
    if (type === "preview") {
      const result = await handlePreview(payload as PreviewPayload);
      respond(requestId, result, [result.bytes.buffer]);
      return;
    }
    if (type === "render") {
      const result = await handleRender(payload as RenderPayload);
      respond(requestId, result, [result.bytes.buffer]);
      return;
    }
    if (type === "release") {
      previewCache = null;
      setLogoBitmap(null);
      respond(requestId, null);
      return;
    }
    // Never fall through silently: usePluginWorker only resolves on a reply, so
    // an unhandled type would leave the caller's promise pending forever.
    throw new Error(unsupportedRequest(type));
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
