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

/** 把任意错误值转成用户可读的中文提示。 */
export function faceErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "人脸识别失败，请重试或手动框选。";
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
