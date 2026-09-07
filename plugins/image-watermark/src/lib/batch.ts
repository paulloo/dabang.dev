/**
 * @file 批量队列的水印专属类型。
 *
 * 队列骨架（id / file / sourceUrl / status / error）来自 `@repo/image-core` 的
 * `QueueItem`；这里只补一个字段——`WatermarkResult`，同一套渲染参数应用到
 * 多张图时，每一项各自的渲染产物长什么样。
 */
import type { ImageFormat, QueueItem, SizedResult } from "@repo/image-core";

export type WatermarkResult = SizedResult & {
  bytes: Uint8Array;
  url: string;
  filename: string;
  format: ImageFormat;
  /** 原图是否因超出像素预算被缩小，直接透传自 worker 的 RenderResult。 */
  clamped: boolean;
};

export type WatermarkQueueItem = QueueItem<WatermarkResult>;
