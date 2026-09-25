/**
 * @file `face.worker.ts` 里可以脱离真实 `onnxruntime-web` 单测的纯逻辑。
 *
 * `face.worker.ts` 本身依赖 `onnxruntime-web` 与真实 `InferenceSession`，
 * happy-dom/vitest 下无法有意义地断言（同 `worker.ts` 依赖 `OffscreenCanvas`
 * 的道理）——但请求类型校验与错误文案转换这两条规则不依赖它们，值得单独
 * 抽出来验证。命名故意跟 `worker-dispatch.ts` 的同名函数区分开（`Face` 前缀 /
 * 后缀），避免两个 worker 的请求类型集合被弄混。
 */

import { isModelDownloadFailure } from "@repo/model-core";
import { unsupportedRequestMessage } from "./worker-dispatch";

export type FaceRequestType = "detect";

const FACE_REQUEST_TYPES: readonly FaceRequestType[] = ["detect"];

/**
 * 人脸 worker 回传的错误原文。Worker 读不到界面语言，只能回传英文；主线程用
 * `localizeError`（见 `messages.ts`）按原文换成当前语言。
 */
export const FACE_ERRORS = {
  failed: "Face detection failed. Try again, or select faces manually.",
  noBackend:
    "This browser can't run the local face detector. Select faces manually.",
  outOfMemory:
    "Not enough memory to detect faces. Close other tabs and try again, or select faces manually.",
} as const;

export type FaceErrorKey = keyof typeof FACE_ERRORS;

/**
 * `onnxruntime-web` 抛出的原始英文引擎报错，逐条映射成用户能看懂的提示。
 * 复审指出：`no available backend found. ERR: [wasm] ...` 这类文案原样透传给
 * 用户，违反「提供用户友好的错误信息」——WebAssembly 后端选择失败、显存/内存
 * 不足，都是能预见的真实故障，值得单独给出可操作的提示，而不是让用户面对
 * 一段引擎内部堆栈。
 */
const KNOWN_ENGINE_ERROR_PATTERNS: ReadonlyArray<{
  pattern: RegExp;
  message: string;
}> = [
  { pattern: /no available backend/i, message: FACE_ERRORS.noBackend },
  { pattern: /out of memory|oom\b/i, message: FACE_ERRORS.outOfMemory },
];

/**
 * 把任意错误值转成用户可读的提示（英文原文，主线程再按界面语言翻译）。
 *
 * - `fetchModel` 的下载失败文案原样透传，不重复包装。
 * - 已知的原始引擎报错按 `KNOWN_ENGINE_ERROR_PATTERNS` 映射成 `FACE_ERRORS`。
 * - 其余未知的错误一律落到 `FACE_ERRORS.failed` 兜底——**绝不**把原始英文
 *   堆栈/引擎细节原样丢给用户；原始 `error` 由调用方（`face.worker.ts`）在
 *   映射之前用 `console.error` 记一份，供开发者在浏览器 DevTools 里排查，
 *   这个函数本身保持纯函数，不做任何日志副作用。
 */
export function faceErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    // model-core 的下载失败文案本身就是面向用户的，主线程用 localizeModelError 翻译。
    if (isModelDownloadFailure(error)) return error.message;
    const known = KNOWN_ENGINE_ERROR_PATTERNS.find(({ pattern }) =>
      pattern.test(error.message),
    );
    return known ? known.message : FACE_ERRORS.failed;
  }
  return typeof error === "string" ? error : FACE_ERRORS.failed;
}

/**
 * 校验请求类型是这个 worker 支持的唯一一种，否则抛错。
 *
 * 跟 `assertKnownRequestType` 同样的理由：`usePluginWorker` 只在收到回复时
 * resolve 调用方的 promise，静默落空的未知类型会让 promise 永远挂着。
 */
export function assertKnownFaceRequestType(
  type: string,
): asserts type is FaceRequestType {
  if (!FACE_REQUEST_TYPES.includes(type as FaceRequestType)) {
    throw new Error(unsupportedRequestMessage(type));
  }
}
