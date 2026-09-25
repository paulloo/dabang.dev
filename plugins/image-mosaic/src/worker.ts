// 必须是 worker 安全的子路径，绝不能用包根 barrel：根 barrel 会拉进 React 组件，
// 而 Vite 开发模式的 React Refresh preamble 会解引用 `window`——worker 里没有它。
import {
  IMAGE_FORMATS,
  decodeToImageData,
  encodeImageDataToBytes,
  resolveBackground,
} from "@repo/image-core/io";
import type { Pixels } from "@repo/image-core/pixels";
import type {
  PluginWorkerRequest,
  PluginWorkerResponse,
} from "@repo/plugin-sdk";
import { applyRegions } from "./lib/composite";
import { regionsForProxy } from "./lib/regions-proxy";
import {
  assertKnownRequestType,
  errorMessage,
  WORKER_ERRORS,
} from "./lib/worker-dispatch";
import type {
  ExportPayload,
  ExportResult,
  LoadPayload,
  LoadResult,
  PreviewPayload,
  PreviewResult,
} from "./protocol";

/**
 * @file 打码工具的全部像素运算，跑在主线程之外。
 *
 * **本文件不得引入 onnxruntime。** 人脸识别在独立的 `face.worker.ts` 里按需创建，
 * 这是 manifest 敢声明 `optional-model-download` 的实现基础：没点过人脸识别的会话
 * 不加载任何模型、不发任何请求。
 *
 * 解码后的代理图缓存在这里：每改一次区域就重新解码一张 24 megapixel 的 JPEG，
 * 会把帧预算吃光一个数量级。
 */

type Session = {
  file: Blob;
  proxy: Pixels;
  ratio: number;
};

let session: Session | null = null;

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
    // 复制一份：代理图要留在这里缓存，它的 buffer 不能被转移走。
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

  // 用户设定的强度是全分辨率像素；在代理图上必须按同一比例缩小，否则预览会夸大效果。
  const scaled = regionsForProxy(payload.regions, session.ratio);
  const result = applyRegions(session.proxy, scaled);

  return {
    // applyRegions 内部只克隆了一次源图，result.data 是这里新分配的 buffer，
    // 与缓存的 session.proxy 不共享——转移它不会破坏缓存。
    bytes: new Uint8Array(result.data.buffer, 0, result.data.length),
    width: result.width,
    height: result.height,
  };
}

async function handleExport(payload: ExportPayload): Promise<ExportResult> {
  if (!session) throw new Error(WORKER_ERRORS.noImage);

  // 重新解码而不是缓存：整个会话都攥着一张全分辨率 RGBA 位图可能有 120MB，
  // 而导出只发生一次。
  const decoded = await decodeToImageData(session.file);

  // 不传 maxSide 并不等于「拿到原分辨率」：decodeToImageData 无条件先过一遍像素预算
  // （MAX_IMAGE_PIXELS / MAX_IMAGE_SIDE），超预算的图导出尺寸也小于原图。此时强度同样
  // 要按实际解码尺寸换算，否则导出的马赛克会比预览更粗——与 handlePreview 同一个理由。
  // 未超预算时 ratio === 1，regionsForProxy 原样返回入参，这条路径没有额外开销。
  const exportRatio = decoded.data.width / decoded.sourceWidth;
  const result = applyRegions(
    decoded.data,
    regionsForProxy(payload.regions, exportRatio),
  );

  const bytes = await encodeImageDataToBytes(
    new ImageData(result.data, result.width, result.height),
    payload.format,
    {
      quality: payload.quality,
      background: IMAGE_FORMATS[payload.format].supportsAlpha
        ? undefined
        : resolveBackground(payload.format, false),
    },
  );

  // encodeImageDataToBytes 从全新编码出的 Blob 读出这份 bytes，不与任何缓存共享。
  return {
    bytes,
    width: result.width,
    height: result.height,
    clamped: decoded.clamped,
  };
}

function respond<T>(requestId: string, result: T, transfer?: Transferable[]) {
  const response: PluginWorkerResponse<T> = {
    requestId,
    status: "done",
    result,
  };
  self.postMessage(response, transfer ? { transfer } : undefined);
}

self.onmessage = async (event: MessageEvent<PluginWorkerRequest<unknown>>) => {
  const { requestId, type, payload } = event.data;

  try {
    // 绝不能静默落空：usePluginWorker 只在收到回复时 resolve，
    // 未处理的类型会让调用方的 promise 永远挂着。
    assertKnownRequestType(type);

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
    // type === "release"
    session = null;
    respond(requestId, null);
  } catch (error) {
    const response: PluginWorkerResponse<never> = {
      requestId,
      status: "error",
      message: errorMessage(error),
    };
    self.postMessage(response);
  }
};
