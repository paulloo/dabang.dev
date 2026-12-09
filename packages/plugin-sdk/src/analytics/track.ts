import {
  getOrCreateAnonId,
  isAnalyticsEnabled,
  subscribeAnalyticsConsent,
} from "./consent";
import {
  bucketFileSize,
  classifyErrorCode,
  detectCapabilities,
  normalizeIdentifier,
  parseBrowser,
  type AnalyticsEvent,
  type ErrorCode,
  type SizeBucket,
} from "./events";
import {
  createAnalyticsReporter,
  type AnalyticsReporter,
} from "./reporter";

export interface InitAnalyticsOptions {
  appVersion: string;
  endpoint?: string;
  flushIntervalMs?: number;
  maxBatchSize?: number;
  send?: (endpoint: string, body: string) => void;
}

export interface TrackJobBaseInput {
  pluginId: string;
  jobType: string;
  sizeBytes?: number;
  sizeBucket?: SizeBucket;
  batchSize?: number;
}

export type TrackJobInput =
  | (TrackJobBaseInput & {
      outcome: "done";
      durationMs: number;
    })
  | (TrackJobBaseInput & {
      outcome: "error";
      durationMs: number;
      error?: unknown;
      errorCode?: ErrorCode;
    });

interface AnalyticsRuntime {
  reporter: AnalyticsReporter;
  sessionStartedAt: number;
  unsubscribeConsent: () => void;
}

let runtime: AnalyticsRuntime | null = null;
let internalDropped = 0;

function sanitizeAppVersion(raw: string): string {
  const cleaned = raw.trim().replace(/[^A-Za-z0-9._+-]/g, "").slice(0, 48);
  return cleaned || "0.0.0";
}

function resolveSizeBucket(
  sizeBucket: SizeBucket | undefined,
  sizeBytes: number | undefined,
): SizeBucket | undefined {
  if (sizeBucket) return sizeBucket;
  if (typeof sizeBytes === "number" && Number.isFinite(sizeBytes) && sizeBytes >= 0) {
    return bucketFileSize(sizeBytes);
  }
  return undefined;
}

function resolveBatchSize(batchSize: number | undefined): number | undefined {
  if (typeof batchSize !== "number" || !Number.isFinite(batchSize)) return undefined;
  const rounded = Math.round(batchSize);
  if (rounded < 1 || rounded > 10_000) return undefined;
  return rounded;
}

function safeEnqueue(event: AnalyticsEvent): void {
  if (!runtime) return;
  runtime.reporter.enqueue(event);
}

export function initAnalytics(options: InitAnalyticsOptions): () => void {
  try {
    if (runtime) {
      runtime.unsubscribeConsent();
      runtime.reporter.dispose();
      runtime = null;
    }

    const sessionStartedAt = Date.now();
    const reporter = createAnalyticsReporter({
      endpoint: options.endpoint ?? "/e",
      flushIntervalMs: options.flushIntervalMs,
      maxBatchSize: options.maxBatchSize,
      isEnabled: isAnalyticsEnabled,
      send: options.send,
    });

    const unsubscribeConsent = subscribeAnalyticsConsent((enabled) => {
      if (!enabled) {
        reporter.clear();
      }
    });

    runtime = { reporter, sessionStartedAt, unsubscribeConsent };

    const anonId = getOrCreateAnonId();
    if (anonId) {
      const caps = detectCapabilities();
      const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
      safeEnqueue({
        event: "session_start",
        anon_id: anonId,
        browser: parseBrowser(ua),
        app_version: sanitizeAppVersion(options.appVersion),
        has_simd: caps.has_simd,
        has_webgpu: caps.has_webgpu,
        has_opfs: caps.has_opfs,
      });
    }

    return () => {
      try {
        if (runtime?.reporter === reporter) {
          runtime.unsubscribeConsent();
          runtime.reporter.dispose();
          runtime = null;
        }
      } catch {
        internalDropped += 1;
      }
    };
  } catch {
    internalDropped += 1;
    return () => {};
  }
}

export function trackJobStart(input: TrackJobBaseInput): number {
  const startedAt = Date.now();
  try {
    if (!runtime) return startedAt;
    const anonId = getOrCreateAnonId();
    if (!anonId) return startedAt;

    const sizeBucket = resolveSizeBucket(input.sizeBucket, input.sizeBytes);
    const batchSize = resolveBatchSize(input.batchSize);

    safeEnqueue({
      event: "job_start",
      anon_id: anonId,
      plugin_id: normalizeIdentifier(input.pluginId),
      job_type: normalizeIdentifier(input.jobType),
      ...(sizeBucket ? { size_bucket: sizeBucket } : {}),
      ...(batchSize ? { batch_size: batchSize } : {}),
    });
  } catch {
    internalDropped += 1;
  }
  return startedAt;
}

export function trackJobEnd(input: TrackJobInput): void {
  try {
    if (!runtime) return;
    const anonId = getOrCreateAnonId();
    if (!anonId) return;

    const pluginId = normalizeIdentifier(input.pluginId);
    const jobType = normalizeIdentifier(input.jobType);
    const sizeBucket = resolveSizeBucket(input.sizeBucket, input.sizeBytes);
    const batchSize = resolveBatchSize(input.batchSize);
    const durationMs = Math.max(0, Math.round(input.durationMs));

    if (input.outcome === "done") {
      const msSinceSessionStart = Math.max(
        0,
        Date.now() - runtime.sessionStartedAt,
      );
      safeEnqueue({
        event: "job_done",
        anon_id: anonId,
        plugin_id: pluginId,
        job_type: jobType,
        ...(sizeBucket ? { size_bucket: sizeBucket } : {}),
        ...(batchSize ? { batch_size: batchSize } : {}),
        duration_ms: durationMs,
        ms_since_session_start: msSinceSessionStart,
      });
      return;
    }

    safeEnqueue({
      event: "job_error",
      anon_id: anonId,
      plugin_id: pluginId,
      job_type: jobType,
      ...(sizeBucket ? { size_bucket: sizeBucket } : {}),
      ...(batchSize ? { batch_size: batchSize } : {}),
      duration_ms: durationMs,
      error_code: input.errorCode ?? classifyErrorCode(input.error),
    });
  } catch {
    internalDropped += 1;
  }
}

/**
 * Convenience helper for non-worker plugins (video-resize, video-compress, ai-chat)
 * that records a completed or failed job (emitting both job_start and job_done/job_error).
 */
export function trackJob(input: TrackJobInput): void {
  trackJobStart(input);
  trackJobEnd(input);
}

export function flushAnalytics(): void {
  try {
    runtime?.reporter.flush();
  } catch {
    internalDropped += 1;
  }
}

export function getAnalyticsDroppedCount(): number {
  return internalDropped + (runtime?.reporter.getDroppedCount() ?? 0);
}

export function resetAnalyticsForTests(): void {
  if (runtime) {
    runtime.unsubscribeConsent();
    runtime.reporter.dispose();
    runtime = null;
  }
  internalDropped = 0;
}
