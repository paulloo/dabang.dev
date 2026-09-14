import type { Backend } from "@repo/model-core";

export type InitPayload = { modelBytes: ArrayBuffer; backend: Backend };
/**
 * `fallbackReason` 携带 WebGPU 会话创建失败的原始错误。回退到 CPU 是重大降级，
 * 不能不告诉用户为什么——静默吞掉这个错误也让首次下载后回退的问题无法诊断。
 */
export type InitResult = { backend: Backend; fallbackReason: string | null };
export type SegmentPayload = {
  rgba: ArrayBuffer;
  width: number;
  height: number;
};
export type SegmentResult = { output: Float32Array; size: number };
