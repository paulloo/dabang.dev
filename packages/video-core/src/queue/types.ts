// Framework-free queue types. No codec or DOM imports, so everything that
// consumes them stays trivially unit-testable.

export type QueueStatus =
  | "probing"
  | "pending"
  | "processing"
  | "done"
  | "error";

export type SourceInfo = {
  width: number;
  height: number;
  codec: string | null;
  canDecode: boolean;
};

// What a plugin's convert() hands back. Carries its own mimeType so the queue
// never needs to know whether this plugin emits WebM, MP4, or anything else.
export type ConversionOutput = {
  bytes: Uint8Array;
  filename: string;
  mimeType: string;
};

export type ConversionResult = {
  url: string;
  bytes: Uint8Array;
  size: number;
  filename: string;
  mimeType: string;
  durationMs: number;
};

export type QueueItem = {
  id: string;
  file: File;
  status: QueueStatus;
  progress: number; // 0–1, only meaningful while `processing`
  source: SourceInfo | null;
  result: ConversionResult | null;
  error: string | null;
};

export type BatchSummary = {
  doneCount: number;
  errorCount: number;
  totalBefore: number;
  totalAfter: number;
  savings: number | null;
};

export type ConvertCallbacks = {
  onProgress?: (ratio: number) => void;
  onLog?: (line: string) => void;
};
