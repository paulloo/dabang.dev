/**
 * @file 绘制层抛出的错误文案（英文原文）。
 *
 * 本模块会在 Worker 里运行，Worker 读不到界面语言，所以这里只放英文原文，
 * 并以 key 索引；主线程用 `localizeRenderError`（见 `src/messages.ts`）把收到
 * 的原文按 key 换成当前语言。
 */

export const RENDER_ERRORS = {
  noCanvas:
    "This browser doesn't support OffscreenCanvas, so watermarks can't be added.",
  noLogo: "Upload a logo image first.",
  tileFailed: "Couldn't tile the watermark. Adjust the spacing and try again.",
} as const;

export type RenderErrorKey = keyof typeof RENDER_ERRORS;

// 反查：Worker 回传的只是 message 字符串，靠原文找回 key。
export function renderErrorKey(message: string): RenderErrorKey | null {
  const keys = Object.keys(RENDER_ERRORS) as RenderErrorKey[];
  return keys.find((key) => RENDER_ERRORS[key] === message) ?? null;
}
