/**
 * @file `worker.ts` 里可以脱离 `OffscreenCanvas` 单测的纯逻辑。
 *
 * worker.ts 本身依赖 `OffscreenCanvas` 解码/编码，happy-dom 下无法有意义地断言
 * （同 image-adjust / image-watermark 的 worker 任务），但错误文案转换与请求类型
 * 校验这两条规则不依赖画布，值得单独抽出来验证。
 */

export type RequestType = "load" | "preview" | "export" | "release";

const REQUEST_TYPES: readonly RequestType[] = [
  "load",
  "preview",
  "export",
  "release",
];

/**
 * Worker 读不到界面语言，这里只放英文原文；主线程用 `localizeError`
 * （见 `messages.ts`）按原文换成当前语言。
 */
export const WORKER_ERRORS = {
  processFailed: "Couldn't process this image. Try a different one.",
  noImage: "Choose an image first.",
} as const;

export type WorkerErrorKey = keyof typeof WORKER_ERRORS;

/** 把任意错误值转成可显示的提示（英文原文，主线程再翻译）。 */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : WORKER_ERRORS.processFailed;
}

export function unsupportedRequestMessage(type: string): string {
  return `Unsupported request type: ${type}`;
}

/**
 * 校验请求类型是 worker 支持的四种之一，否则抛错。
 *
 * `usePluginWorker` 只在收到回复时 resolve 调用方的 promise；一个静默落空的
 * 未知类型会让那个 promise 永远挂着，所以这里必须抛错而不是返回布尔值。
 */
export function assertKnownRequestType(
  type: string,
): asserts type is RequestType {
  if (!REQUEST_TYPES.includes(type as RequestType)) {
    throw new Error(unsupportedRequestMessage(type));
  }
}
