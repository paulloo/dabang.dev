/**
 * Worker 安全入口：纯几何，模块图里没有 React、没有 `document`。理由同 `io.ts`。
 */
export type { NormPoint, NormRect, PixelRect, Size } from "./src/geometry/rect";
export {
  clampRect,
  clipToCanvas,
  normalizeRect,
  rectFromDrag,
  toNormRect,
  toPixelRect,
} from "./src/geometry/rect";

export type { Handle } from "./src/geometry/hit-test";
export { HANDLES, hitTestHandle, hitTestRects } from "./src/geometry/hit-test";

export { moveRect, resizeRect } from "./src/geometry/resize";

export type { CoverageMask } from "./src/geometry/mask";
export { rectMask, strokeMask } from "./src/geometry/mask";
