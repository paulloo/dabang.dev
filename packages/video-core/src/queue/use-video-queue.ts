import { useCallback, useEffect, useRef, useState } from "react";
import { describeUndecodable } from "../convert/probe";
import { buildSummary } from "./summary";
import { validateFile } from "./validate";
import type {
  BatchSummary,
  ConversionOutput,
  ConversionResult,
  ConvertCallbacks,
  QueueItem,
  SourceInfo,
} from "./types";

const MAX_LOG_LINES = 500;

export type UseVideoQueueOptions = {
  // The plugin's own conversion. The queue never inspects it, which is how this
  // hook stays free of any "compress" or "resize" domain knowledge.
  convert: (
    file: File,
    callbacks: ConvertCallbacks,
  ) => Promise<ConversionOutput>;
  // Optional: when provided, every enqueued file is probed and files the browser
  // cannot decode are failed immediately instead of at conversion time.
  probe?: (file: File) => Promise<SourceInfo>;
  validate?: (file: File) => string | null;
};

export type VideoQueue = {
  items: QueueItem[];
  error: string | null;
  logs: string[];
  isProcessing: boolean;
  summary: BatchSummary;
  addFiles: (files: FileList | File[] | undefined) => void;
  removeItem: (id: string) => void;
  clearAll: () => void;
  process: () => Promise<void>;
  retry: (id: string) => Promise<void>;
  setError: (message: string | null) => void;
};

function normalizeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "视频处理失败，请更换文件重试。";
}

// Splits incoming files into queue-ready items and human-readable rejection
// reasons, without touching any hook state — keeps addFiles() itself small.
function partitionIncomingFiles(
  files: File[],
  validate: (file: File) => string | null,
  probeEnabled: boolean,
): { accepted: QueueItem[]; rejected: string[] } {
  const accepted: QueueItem[] = [];
  const rejected: string[] = [];

  for (const file of files) {
    const reason = validate(file);
    if (reason) {
      rejected.push(`${file.name}（${reason}）`);
      continue;
    }
    accepted.push({
      id: crypto.randomUUID(),
      file,
      status: probeEnabled ? "probing" : "pending",
      progress: 0,
      source: null,
      result: null,
      error: null,
    });
  }

  return { accepted, rejected };
}

// Builds the QueueItem update for a probe outcome — decodable sources become
// pending, undecodable ones fail immediately with a Chinese explanation.
function applyProbeResult(item: QueueItem, source: SourceInfo): QueueItem {
  return source.canDecode
    ? { ...item, status: "pending", source }
    : { ...item, status: "error", source, error: describeUndecodable(source) };
}

function buildConversionResult(
  output: ConversionOutput,
  startedAt: number,
): ConversionResult {
  const blob = new Blob([output.bytes as Uint8Array<ArrayBuffer>], {
    type: output.mimeType,
  });
  return {
    url: URL.createObjectURL(blob),
    bytes: output.bytes,
    size: blob.size,
    filename: output.filename,
    mimeType: output.mimeType,
    durationMs: performance.now() - startedAt,
  };
}

export function useVideoQueue({
  convert,
  probe,
  validate = validateFile,
}: UseVideoQueueOptions): VideoQueue {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);

  const itemsRef = useRef(items);
  itemsRef.current = items;

  // retry() reads this instead of closing over `isProcessing` directly, so the
  // guard below always sees the latest value without retry needing to be
  // recreated (and re-passed to consumers) on every processing toggle.
  const isProcessingRef = useRef(isProcessing);
  isProcessingRef.current = isProcessing;

  useEffect(() => {
    return () => {
      for (const item of itemsRef.current) {
        if (item.result) URL.revokeObjectURL(item.result.url);
      }
    };
  }, []);

  const runProbe = useCallback(
    async (id: string, file: File) => {
      if (!probe) return;
      try {
        const source = await probe(file);
        setItems((prev) =>
          prev.map((item) => (item.id === id ? applyProbeResult(item, source) : item)),
        );
      } catch (caught) {
        setItems((prev) =>
          prev.map((item) =>
            item.id === id
              ? { ...item, status: "error", error: normalizeError(caught) }
              : item,
          ),
        );
      }
    },
    [probe],
  );

  const addFiles = useCallback(
    (fileList: FileList | File[] | undefined) => {
      const incoming = fileList ? Array.from(fileList) : [];
      if (incoming.length === 0) return;

      const { accepted, rejected } = partitionIncomingFiles(
        incoming,
        validate,
        Boolean(probe),
      );

      if (accepted.length > 0) {
        setItems((prev) => [...prev, ...accepted]);
      }
      setError(
        rejected.length > 0
          ? `已跳过 ${rejected.length} 个文件：${rejected.join("、")}`
          : null,
      );

      for (const item of accepted) {
        void runProbe(item.id, item.file);
      }
    },
    [probe, runProbe, validate],
  );

  const removeItem = useCallback((id: string) => {
    setItems((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target?.result) URL.revokeObjectURL(target.result.url);
      return prev.filter((item) => item.id !== id);
    });
  }, []);

  const clearAll = useCallback(() => {
    setItems((prev) => {
      for (const item of prev) {
        if (item.result) URL.revokeObjectURL(item.result.url);
      }
      return [];
    });
    setError(null);
  }, []);

  const runItem = useCallback(
    async (id: string, file: File) => {
      setItems((prev) =>
        prev.map((item) =>
          item.id === id
            ? { ...item, status: "processing", progress: 0, error: null }
            : item,
        ),
      );
      const startedAt = performance.now();
      try {
        const output = await convert(file, {
          onProgress: (ratio) =>
            setItems((prev) =>
              prev.map((item) =>
                item.id === id ? { ...item, progress: ratio } : item,
              ),
            ),
          onLog: (line) =>
            setLogs((prev) => [...prev, line].slice(-MAX_LOG_LINES)),
        });
        const result = buildConversionResult(output, startedAt);
        setItems((prev) =>
          prev.map((item) => {
            if (item.id !== id) return item;
            if (item.result) URL.revokeObjectURL(item.result.url); // retry: drop old URL
            return { ...item, status: "done", progress: 1, result, error: null };
          }),
        );
      } catch (caught) {
        setItems((prev) =>
          prev.map((item) =>
            item.id === id
              ? { ...item, status: "error", error: normalizeError(caught) }
              : item,
          ),
        );
      }
    },
    [convert],
  );

  const process = useCallback(async () => {
    if (itemsRef.current.length === 0) {
      setError("请先选择视频。");
      return;
    }
    // Mirrors the pre-refactor behaviour: pressing the main button also retries
    // failed items. Files still being probed are skipped.
    const snapshot = itemsRef.current
      .filter((item) => item.status !== "done" && item.status !== "probing")
      .map((item) => ({ id: item.id, file: item.file }));
    if (snapshot.length === 0) return;

    setError(null);
    setLogs([]);
    setIsProcessing(true);
    try {
      for (const { id, file } of snapshot) {
        await runItem(id, file);
      }
    } finally {
      setIsProcessing(false);
    }
  }, [runItem]);

  const retry = useCallback(
    async (id: string) => {
      // Mirrors the pre-refactor guard: retry() is a no-op while a process()
      // batch is already running, so only one conversion is ever in flight.
      if (isProcessingRef.current) return;
      const target = itemsRef.current.find((item) => item.id === id);
      if (!target) return;
      setError(null);
      setLogs([]);
      setIsProcessing(true);
      try {
        await runItem(id, target.file);
      } finally {
        setIsProcessing(false);
      }
    },
    [runItem],
  );

  return {
    items,
    error,
    logs,
    isProcessing,
    summary: buildSummary(items),
    addFiles,
    removeItem,
    clearAll,
    process,
    retry,
    setError,
  };
}
