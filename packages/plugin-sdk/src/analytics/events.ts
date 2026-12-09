import { z } from "zod";

export const SIZE_BUCKETS = [
  "lt_1mb",
  "1_10mb",
  "10_100mb",
  "gt_100mb",
] as const;
export type SizeBucket = (typeof SIZE_BUCKETS)[number];

export const ERROR_CODES = [
  "user_cancelled",
  "worker_terminated",
  "unsupported_format",
  "decode_failed",
  "encode_failed",
  "oom",
  "model_download_failed",
  "gpu_unavailable",
  "unknown",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const MAX_ANALYTICS_BATCH_SIZE = 50;
export const MAX_ANALYTICS_BODY_BYTES = 16 * 1024;
export const WORKER_TERMINATED_MESSAGE =
  "Worker terminated before request completed";

const IDENTIFIER_REGEX = /^[a-z0-9_-]{1,48}$/;
const BROWSER_REGEX = /^([a-z]{2,16}_[0-9]{1,4}|unknown)$/;
const APP_VERSION_REGEX = /^[A-Za-z0-9._+-]{1,48}$/;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const identifierSchema = z.string().regex(IDENTIFIER_REGEX);
const anonIdSchema = z.string().regex(UUID_REGEX);
const sizeBucketSchema = z.enum(SIZE_BUCKETS);
const errorCodeSchema = z.enum(ERROR_CODES);
const batchSizeSchema = z.number().int().min(1).max(10_000);
const durationMsSchema = z.number().finite().min(0).max(86_400_000);

export const sessionStartEventSchema = z
  .object({
    event: z.literal("session_start"),
    anon_id: anonIdSchema,
    browser: z.string().regex(BROWSER_REGEX),
    app_version: z.string().regex(APP_VERSION_REGEX),
    has_simd: z.boolean(),
    has_webgpu: z.boolean(),
    has_opfs: z.boolean(),
  })
  .strict();

export const jobStartEventSchema = z
  .object({
    event: z.literal("job_start"),
    anon_id: anonIdSchema,
    plugin_id: identifierSchema,
    job_type: identifierSchema,
    size_bucket: sizeBucketSchema.optional(),
    batch_size: batchSizeSchema.optional(),
  })
  .strict();

export const jobDoneEventSchema = z
  .object({
    event: z.literal("job_done"),
    anon_id: anonIdSchema,
    plugin_id: identifierSchema,
    job_type: identifierSchema,
    size_bucket: sizeBucketSchema.optional(),
    batch_size: batchSizeSchema.optional(),
    duration_ms: durationMsSchema,
    ms_since_session_start: durationMsSchema,
  })
  .strict();

export const jobErrorEventSchema = z
  .object({
    event: z.literal("job_error"),
    anon_id: anonIdSchema,
    plugin_id: identifierSchema,
    job_type: identifierSchema,
    size_bucket: sizeBucketSchema.optional(),
    batch_size: batchSizeSchema.optional(),
    duration_ms: durationMsSchema,
    error_code: errorCodeSchema,
  })
  .strict();

export const analyticsEventSchema = z.discriminatedUnion("event", [
  sessionStartEventSchema,
  jobStartEventSchema,
  jobDoneEventSchema,
  jobErrorEventSchema,
]);

export type SessionStartEvent = z.infer<typeof sessionStartEventSchema>;
export type JobStartEvent = z.infer<typeof jobStartEventSchema>;
export type JobDoneEvent = z.infer<typeof jobDoneEventSchema>;
export type JobErrorEvent = z.infer<typeof jobErrorEventSchema>;
export type AnalyticsEvent = z.infer<typeof analyticsEventSchema>;

export const analyticsBatchSchema = z
  .object({
    events: z.array(z.unknown()).min(1).max(MAX_ANALYTICS_BATCH_SIZE),
  })
  .strict();

const ONE_MIB = 1024 * 1024;
const TEN_MIB = 10 * ONE_MIB;
const HUNDRED_MIB = 100 * ONE_MIB;

export function bucketFileSize(bytes: number): SizeBucket {
  if (!Number.isFinite(bytes) || bytes < ONE_MIB) return "lt_1mb";
  if (bytes < TEN_MIB) return "1_10mb";
  if (bytes < HUNDRED_MIB) return "10_100mb";
  return "gt_100mb";
}

/**
 * Normalizes an internal job type string to the strict identifier allowlist
 * (`^[a-z0-9_-]{1,48}$`). Anything that cannot be safely normalized maps to `"job"`.
 */
export function normalizeIdentifier(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  return IDENTIFIER_REGEX.test(cleaned) ? cleaned : "job";
}

/**
 * Maps arbitrary thrown errors into a fixed, privacy-safe ErrorCode enum.
 * Raw error messages NEVER leave the device.
 */
export function classifyErrorCode(error: unknown): ErrorCode {
  if (error && typeof error === "object" && "name" in error) {
    const name = String((error as { name?: unknown }).name ?? "").toLowerCase();
    if (name === "aborterror") return "user_cancelled";
  }

  const raw =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === "string"
        ? error
        : "";
  const msg = raw.toLowerCase();

  if (!msg) return "unknown";

  if (
    msg.includes("worker terminated") ||
    msg.includes("terminated before request completed")
  ) {
    return "worker_terminated";
  }
  if (
    msg.includes("cancel") ||
    msg.includes("aborted") ||
    msg.includes("abort")
  ) {
    return "user_cancelled";
  }
  if (
    msg.includes("out of memory") ||
    msg.includes("oom") ||
    msg.includes("allocation failed") ||
    msg.includes("rangeerror") ||
    msg.includes("memory access out of bounds")
  ) {
    return "oom";
  }
  if (
    msg.includes("webgpu") ||
    msg.includes("adapter") ||
    msg.includes("gpu unavailable") ||
    msg.includes("no gpu")
  ) {
    return "gpu_unavailable";
  }
  if (
    msg.includes("model") &&
    (msg.includes("download") ||
      msg.includes("fetch") ||
      msg.includes("network") ||
      msg.includes("cache"))
  ) {
    return "model_download_failed";
  }
  if (
    msg.includes("unsupported") ||
    msg.includes("not supported") ||
    msg.includes("invalid format") ||
    msg.includes("mime")
  ) {
    return "unsupported_format";
  }
  if (msg.includes("decode") || msg.includes("corrupt") || msg.includes("parse")) {
    return "decode_failed";
  }
  if (msg.includes("encode") || msg.includes("mux") || msg.includes("export")) {
    return "encode_failed";
  }

  return "unknown";
}

/**
 * Parses User-Agent into a low-cardinality `<family>_<major>` string.
 */
export function parseBrowser(userAgent: string): string {
  const ua = userAgent || "";
  const matchers: readonly [string, RegExp][] = [
    ["edge", /Edg(?:A|iOS)?\/(\d{1,4})/],
    ["opera", /OPR\/(\d{1,4})/],
    ["firefox", /(?:Firefox|FxiOS)\/(\d{1,4})/],
    ["chrome", /(?:Chrome|CriOS)\/(\d{1,4})/],
    ["safari", /Version\/(\d{1,4})\..*Safari/],
  ];

  for (const [family, regex] of matchers) {
    const match = ua.match(regex);
    if (match?.[1]) {
      const candidate = `${family}_${match[1]}`;
      if (BROWSER_REGEX.test(candidate)) return candidate;
    }
  }
  return "unknown";
}

export interface BrowserCapabilities {
  has_simd: boolean;
  has_webgpu: boolean;
  has_opfs: boolean;
}

// Minimal 16-byte WebAssembly module containing a v128 SIMD instruction.
const WASM_SIMD_PROBE = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8,
  0, 65, 0, 253, 15, 253, 98, 11,
]);

function probeFlag(fn: () => boolean): boolean {
  try {
    return fn();
  } catch {
    return false;
  }
}

export function detectCapabilities(): BrowserCapabilities {
  const hasSimd = probeFlag(
    () =>
      typeof WebAssembly !== "undefined" &&
      typeof WebAssembly.validate === "function" &&
      WebAssembly.validate(WASM_SIMD_PROBE),
  );

  const hasWebGpu = probeFlag(
    () =>
      typeof navigator !== "undefined" &&
      "gpu" in navigator &&
      Boolean((navigator as { gpu?: unknown }).gpu),
  );

  const hasOpfs = probeFlag(
    () =>
      typeof navigator !== "undefined" &&
      typeof navigator.storage?.getDirectory === "function",
  );

  return {
    has_simd: hasSimd,
    has_webgpu: hasWebGpu,
    has_opfs: hasOpfs,
  };
}
