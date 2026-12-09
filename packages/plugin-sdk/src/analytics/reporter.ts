import {
  MAX_ANALYTICS_BODY_BYTES,
  type AnalyticsEvent,
} from "./events";

export interface AnalyticsReporterOptions {
  endpoint: string;
  maxBatchSize?: number;
  flushIntervalMs?: number;
  isEnabled: () => boolean;
  send?: (endpoint: string, body: string) => void;
}

export interface AnalyticsReporter {
  enqueue(event: AnalyticsEvent): void;
  flush(): void;
  clear(): void;
  dispose(): void;
  getDroppedCount(): number;
}

function defaultSend(
  endpoint: string,
  body: string,
  onDrop: () => void,
): void {
  try {
    if (typeof fetch === "function") {
      void fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      }).catch(() => {
        try {
          const ok = navigator?.sendBeacon?.(
            endpoint,
            new Blob([body], { type: "application/json" }),
          );
          if (!ok) onDrop();
        } catch {
          onDrop();
        }
      });
      return;
    }
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const ok = navigator.sendBeacon(
        endpoint,
        new Blob([body], { type: "application/json" }),
      );
      if (!ok) onDrop();
      return;
    }
    onDrop();
  } catch {
    onDrop();
  }
}

export function createAnalyticsReporter(
  options: AnalyticsReporterOptions,
): AnalyticsReporter {
  const maxBatchSize = options.maxBatchSize ?? 20;
  const flushIntervalMs = options.flushIntervalMs ?? 10_000;
  let queue: readonly AnalyticsEvent[] = [];
  let droppedCount = 0;
  let disposed = false;

  const markDropped = (count = 1): void => {
    droppedCount += count;
  };

  function dispatch(batch: readonly AnalyticsEvent[]): void {
    if (batch.length === 0) return;
    if (!options.isEnabled()) {
      return;
    }
    try {
      const body = JSON.stringify({ events: batch });
      if (body.length > MAX_ANALYTICS_BODY_BYTES) {
        markDropped(batch.length);
        return;
      }
      if (options.send) {
        options.send(options.endpoint, body);
      } else {
        defaultSend(options.endpoint, body, () => markDropped(batch.length));
      }
    } catch {
      markDropped(batch.length);
    }
  }

  function flush(): void {
    if (queue.length === 0) return;
    if (!options.isEnabled()) {
      queue = [];
      return;
    }
    const batch = queue;
    queue = [];
    dispatch(batch);
  }

  function clear(): void {
    queue = [];
  }

  function enqueue(event: AnalyticsEvent): void {
    if (disposed || !options.isEnabled()) {
      return;
    }
    queue = [...queue, event];
    if (queue.length >= maxBatchSize) {
      flush();
    }
  }

  const timer =
    flushIntervalMs > 0
      ? setInterval(() => {
          flush();
        }, flushIntervalMs)
      : null;

  const handleVisibilityChange = (): void => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      flush();
    }
  };

  const handlePageHide = (): void => {
    flush();
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", handlePageHide);
  }

  function dispose(): void {
    disposed = true;
    if (timer !== null) {
      clearInterval(timer);
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("pagehide", handlePageHide);
    }
    queue = [];
  }

  return {
    enqueue,
    flush,
    clear,
    dispose,
    getDroppedCount: () => droppedCount,
  };
}
