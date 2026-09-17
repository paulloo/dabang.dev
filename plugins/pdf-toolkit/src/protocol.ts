import type { WatermarkSettings } from "@repo/watermark-core/render";
import type { PageNumberOptions } from "./lib/page-number-options";

export type ProbePayload = { fileBytes: ArrayBuffer };
export type ProbeResult = { pageCount: number };

export type MergePayload = { files: ArrayBuffer[] };
export type MergeResult = { bytes: Uint8Array };

export type SplitGrouping = "single" | "per-range";
export type SplitPayload = {
  fileBytes: ArrayBuffer;
  groups: number[][];
  grouping: SplitGrouping;
};
export type SplitOutput = { label: string; bytes: Uint8Array };
export type SplitResult = { outputs: SplitOutput[] };

export type ReorderPayload = { fileBytes: ArrayBuffer; order: number[] };
export type ReorderResult = { bytes: Uint8Array };

export type Quarter = 0 | 90 | 180 | 270;

export type OrganizeOp =
  | { kind: "source"; sourcePage: number; rotationDelta: Quarter }
  | { kind: "blank"; sizeFrom: number; rotationDelta: Quarter };

export type OrganizePayload = { fileBytes: ArrayBuffer; ops: OrganizeOp[] };
export type OrganizeResult = { bytes: Uint8Array };

export type WatermarkPayload = {
  fileBytes: ArrayBuffer;
  /** 1-indexed，升序去重 */
  pages: number[];
  settings: WatermarkSettings;
  logo: { bytes: ArrayBuffer; type: string } | null;
};
export type WatermarkResult = { bytes: Uint8Array };

export type PageNumberPayload = {
  fileBytes: ArrayBuffer;
  pages: number[];
  options: PageNumberOptions;
};
export type PageNumberResult = { bytes: Uint8Array };
