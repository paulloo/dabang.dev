import type { ImageFormat } from "@repo/image-core/io";
import type { Region } from "./lib/regions";

/**
 * 预览位图的最长边像素数。
 *
 * 与 `image-watermark` 的约定一致（见其 protocol.ts）：worker 按这个值解码并缓存
 * 代理图，shell 按同一个值把画布尺寸换算回真实坐标。定义在这唯一一处，供 worker
 * 与后续任务的 shell 一起复用，避免两边字面量走漏导致预览错位。
 */
export const PREVIEW_MAX_SIDE = 1600;

/** 解码一次并把下采样的代理图缓存在 worker 内，之后每次改区域都不再重复解码。 */
export type LoadPayload = {
  file: Blob;
  /** 代理图最长边 */
  maxSide: number;
};

export type LoadResult = {
  /** 未经处理的代理图像素，RGBA */
  bytes: Uint8Array;
  width: number;
  height: number;
  sourceWidth: number;
  sourceHeight: number;
  /** 代理 / 原图。用于把强度换算到代理图，见 lib/regions-proxy.ts */
  ratio: number;
  /** 原图超出像素预算，导出尺寸会小于原图 */
  clamped: boolean;
};

/** 对缓存的代理图施加区域。需先 `load`。 */
export type PreviewPayload = { regions: readonly Region[] };

export type PreviewResult = {
  bytes: Uint8Array;
  width: number;
  height: number;
};

/** 按原分辨率重新解码并编码。需先 `load`。 */
export type ExportPayload = {
  regions: readonly Region[];
  format: ImageFormat;
  quality: number;
};

export type ExportResult = {
  bytes: Uint8Array;
  width: number;
  height: number;
  clamped: boolean;
};
