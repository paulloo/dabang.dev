/**
 * Worker 安全入口：纯像素运算，模块图里没有 React、没有 `document`。
 * 理由同 `io.ts` —— 根 barrel 会导出 `.tsx`，Vite 的 React Refresh preamble
 * 在 Worker 里解引用 `window` 会直接杀死 worker。
 */
export type { Pixels } from "./src/pixels/pixels";
export { assertPixels, clonePixels } from "./src/pixels/pixels";
export { boxSizesForGauss, gaussianBlur } from "./src/pixels/blur";
