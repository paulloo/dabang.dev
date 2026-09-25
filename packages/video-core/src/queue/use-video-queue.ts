import { useCallback, useEffect, useRef, useState } from "react";
import { formatList, getMessages } from "@repo/i18n";
import { describeUndecodable } from "../convert/probe";
import { videoCoreMessages } from "../messages";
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
  return typeof error === "string"
    ? error
    : getMessages(videoCoreMessages).queue.genericError;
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
      rejected.push(
        getMessages(videoCoreMessages).queue.rejectedEntry(file.name, reason),
      );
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

type ProbeOutcome = Pick<QueueItem, "status" | "source" | "error">;

// The fields a probe result changes on a QueueItem — decodable sources become
// pending, undecodable ones fail immediately with a localized explanation.
// Split from the full item merge so process() can also apply this same
// outcome directly against a possibly-stale snapshot (see probeOutcomesRef).
function probeOutcome(source: SourceInfo): ProbeOutcome {
  return source.canDecode
    ? { status: "pending", source, error: null }
    : { status: "error", source, error: describeUndecodable(source) };
}

// Corrects items that still read "probing" against outcomes that have
// already settled but haven't made it into a render yet (see
// probeOutcomesRef in the hook below). `outcomes` is a private ref's
// bookkeeping Map — draining it here is the same mutable-ref idiom already
// used for pendingProbesRef elsewhere in this file, not domain state.
function mergeProbeOutcomes(
  items: QueueItem[],
  outcomes: Map<string, ProbeOutcome>,
): QueueItem[] {
  if (outcomes.size === 0) return items;
  const merged = items.map((item) => {
    const outcome = outcomes.get(item.id);
    return outcome && item.status === "probing"
      ? { ...item, ...outcome }
      : item;
  });
  outcomes.clear();
  return merged;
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

  // process() awaits these before snapshotting, so a click landing while
  // files are still probing still processes everything the user dropped
  // instead of silently excluding whatever hadn't resolved yet. Keyed by
  // item id so a settled probe removes only itself. A ref, not module state,
  // so it's scoped to this hook instance and never leaks between mounts.
  const pendingProbesRef = useRef<Map<string, Promise<void>>>(new Map());

  // The instant a probe settles, its result is recorded here — synchronously,
  // plain JS, independent of React's render/commit timing. process() needs
  // this: it awaits pendingProbesRef above and then immediately reads
  // itemsRef.current, but `itemsRef.current = items` only updates on this
  // hook's next render, which is not guaranteed to have happened yet by the
  // time the awaited probe promises settle. Consulting this ref lets
  // process() correct a still-stale "probing" status without waiting on a
  // render that may not have landed. Cleared once consumed (see process()).
  const probeOutcomesRef = useRef<Map<string, ProbeOutcome>>(new Map());

  useEffect(() => {
    return () => {
      for (const item of itemsRef.current) {
        if (item.result) URL.revokeObjectURL(item.result.url);
      }
      pendingProbesRef.current.clear();
      probeOutcomesRef.current.clear();
    };
  }, []);

  const runProbe = useCallback(
    async (id: string, file: File) => {
      if (!probe) return;
      try {
        const source = await probe(file);
        const outcome = probeOutcome(source);
        probeOutcomesRef.current.set(id, outcome);
        setItems((prev) =>
          prev.map((item) => (item.id === id ? { ...item, ...outcome } : item)),
        );
      } catch (caught) {
        const outcome: ProbeOutcome = {
          status: "error",
          source: null,
          error: normalizeError(caught),
        };
        probeOutcomesRef.current.set(id, outcome);
        setItems((prev) =>
          prev.map((item) => (item.id === id ? { ...item, ...outcome } : item)),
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
          ? getMessages(videoCoreMessages).queue.skipped(
              rejected.length,
              formatList(rejected),
            )
          : null,
      );

      for (const item of accepted) {
        if (!probe) continue; // no probe configured: runProbe() is a no-op
        const probing = runProbe(item.id, item.file);
        pendingProbesRef.current.set(item.id, probing);
        void probing.finally(() => {
          pendingProbesRef.current.delete(item.id);
        });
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
            return {
              ...item,
              status: "done",
              progress: 1,
              result,
              error: null,
            };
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
      setError(getMessages(videoCoreMessages).queue.noVideos);
      return;
    }

    // isProcessing flips on before the probe wait below, not after, so a
    // click that lands mid-probe shows busy feedback immediately instead of
    // looking inert while it waits.
    setIsProcessing(true);
    try {
      // Wait for every in-flight probe to settle before snapshotting, so the
      // batch this click processes is everything the user actually dropped —
      // matching the pre-refactor behaviour, where every file went straight
      // to `pending` and was always included. allSettled (never `all`): a
      // rejected probe must not hang this — and it can't anyway, because
      // runProbe() already catches probe failures and resolves them into an
      // `error` status, so every tracked promise settles one way or another.
      if (pendingProbesRef.current.size > 0) {
        await Promise.allSettled(Array.from(pendingProbesRef.current.values()));
      }

      // itemsRef.current can still read "probing" here even though every
      // awaited probe above has settled — this hook's next render isn't
      // guaranteed to have landed yet. mergeProbeOutcomes corrects that from
      // probeOutcomesRef before filtering. What's left as "probing" after
      // this is a genuine safety net (e.g. a file dropped after this
      // snapshot began), not the primary mechanism — mirrors the
      // pre-refactor behaviour otherwise: pressing the main button also
      // retries failed items.
      const freshItems = mergeProbeOutcomes(
        itemsRef.current,
        probeOutcomesRef.current,
      );
      const snapshot = freshItems
        .filter((item) => item.status !== "done" && item.status !== "probing")
        .map((item) => ({ id: item.id, file: item.file }));
      if (snapshot.length === 0) return;

      setError(null);
      setLogs([]);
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
