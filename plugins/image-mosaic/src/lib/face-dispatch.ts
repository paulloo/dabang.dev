/**
 * @file `face.worker.ts` 里可以脱离真实 `onnxruntime-web` 单测的纯逻辑。
 *
 * `face.worker.ts` 本身依赖 `onnxruntime-web` 与真实 `InferenceSession`，
 * happy-dom/vitest 下无法有意义地断言（同 `worker.ts` 依赖 `OffscreenCanvas`
 * 的道理）——但请求类型校验与错误文案转换这两条规则不依赖它们，值得单独
 * 抽出来验证。命名故意跟 `worker-dispatch.ts` 的同名函数区分开（`Face` 前缀 /
 * 后缀），避免两个 worker 的请求类型集合被弄混。
 */

export type FaceRequestType = "detect";

const FACE_REQUEST_TYPES: readonly FaceRequestType[] = ["detect"];

const GENERIC_FACE_ERROR = "人脸识别失败，请重试或手动框选。";

/** 有中文字符，说明已经是我们自己（或 model-core 的 fetchModel）写的友好文案。 */
const CHINESE_CHAR_PATTERN = /[一-鿿]/;

/**
 * `onnxruntime-web` 抛出的原始英文引擎报错，逐条映射成用户能看懂的中文提示。
 * 复审指出：`no available backend found. ERR: [wasm] ...` 这类文案原样透传给
 * 用户，违反「提供用户友好的错误信息」——WebAssembly 后端选择失败、显存/内存
 * 不足，都是能预见的真实故障，值得单独给出可操作的提示，而不是让用户面对
 * 一段引擎内部堆栈。
 */
const KNOWN_ENGINE_ERROR_PATTERNS: ReadonlyArray<{ pattern: RegExp; message: string }> = [
  {
    pattern: /no available backend/i,
    message: "当前浏览器不支持本地人脸识别引擎，请手动框选。",
  },
  {
    pattern: /out of memory|oom\b/i,
    message: "内存不足，无法完成人脸识别，请关闭其他标签页后重试，或手动框选。",
  },
];

/**
 * 把任意错误值转成用户可读的中文提示。
 *
 * - 已经是中文的 `Error.message`（我们自己抛的，或 `fetchModel` 的下载失败
 *   文案）原样透传，不重复包装。
 * - 已知的原始引擎英文报错按 `KNOWN_ENGINE_ERROR_PATTERNS` 映射成中文。
 * - 其余未知的英文/非常规错误一律落到通用中文兜底——**绝不**把原始英文
 *   堆栈/引擎细节原样丢给用户；原始 `error` 由调用方（`face.worker.ts`）在
 *   映射之前用 `console.error` 记一份，供开发者在浏览器 DevTools 里排查，
 *   这个函数本身保持纯函数，不做任何日志副作用。
 */
export function faceErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    if (CHINESE_CHAR_PATTERN.test(error.message)) return error.message;
    const known = KNOWN_ENGINE_ERROR_PATTERNS.find(({ pattern }) => pattern.test(error.message));
    return known ? known.message : GENERIC_FACE_ERROR;
  }
  return typeof error === "string" ? error : GENERIC_FACE_ERROR;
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
    throw new Error(`不支持的请求类型：${type}`);
  }
}
