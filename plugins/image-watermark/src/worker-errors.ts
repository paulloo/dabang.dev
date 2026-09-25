/**
 * @file Worker 自身抛出的错误文案（英文原文）。
 *
 * Worker 读不到界面语言，只能回传英文；主线程用 `localizeError`（见
 * `messages.ts`）按原文换成当前语言。不能 import `@repo/i18n`——那会把 React
 * 带进 Worker。
 */
export const WORKER_ERRORS = {
  renderFailed: "Couldn't render the watermark. Please try again.",
} as const;

export type WorkerErrorKey = keyof typeof WORKER_ERRORS;

export function unsupportedRequest(type: string): string {
  return `Unsupported request type: ${type}`;
}
