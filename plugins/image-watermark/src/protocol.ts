import type { ImageFormat } from "@repo/image-core/io";
import type { WatermarkSettings } from "@repo/watermark-core/render";

/**
 * 预览位图的最长边像素数。
 *
 * 批量导出前的即时预览不需要全分辨率——4000×3000 的原图每次调参数都重新解码、
 * 重绘、编码，会让拖动滑杆时明显卡顿。固定在这里而不是各处写字面量，因为
 * shell（Task 8/9）与 worker 必须用同一个数字：worker 按它解码并缓存代理图，
 * shell 按它把画布尺寸换算回真实坐标，两边数字不一致会导致预览错位。
 */
export const PREVIEW_MAX_SIDE = 1600;

/**
 * 设置 / 清除水印 Logo。
 *
 * 与 image-mosaic 不同，这里是「一份参数 × N 张图」：同一个 Logo 位图会被
 * 用在批量里的每一张图上，值得在 worker 里单独缓存、只解码一次。
 * `blob: null` 表示清除已缓存的 Logo（用户切换回文字水印，或移除已选 Logo）。
 */
export type SetLogoPayload = { blob: Blob | null };

/**
 * 用当前参数渲染一张预览图。
 *
 * `file` 而非会话 ID：worker 按 `file` 是否与上次相同来决定是否复用已解码的
 * 代理图，调用方不需要先发一次单独的「加载」消息。
 */
export type PreviewPayload = {
  file: Blob;
  settings: WatermarkSettings;
  maxSide: number;
};

/** 预览位图的原始 RGBA 像素，交给调用方直接 `new ImageData(...)` 展示，不经编码。 */
export type PreviewResult = {
  bytes: Uint8Array;
  width: number;
  height: number;
};

/**
 * 按原始分辨率渲染并编码导出一张图。
 *
 * 无状态单张调用：批量导出时会对队列里的每张图各发一次，互不缓存彼此的解码
 * 结果（那会让内存占用随批量大小线性增长）。
 */
export type RenderPayload = {
  file: Blob;
  settings: WatermarkSettings;
  format: ImageFormat;
  quality: number;
};

/** `clamped` 标记原图是否因超出像素预算被缩小，供 UI 提示用户导出尺寸变化。 */
export type RenderResult = {
  bytes: Uint8Array;
  width: number;
  height: number;
  clamped: boolean;
};
