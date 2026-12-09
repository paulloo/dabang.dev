/**
 * @file Shared structured logging & sanitized client error reporting utilities.
 *
 * Designed for Cloudflare Workers Logs (structured JSON output) and privacy-first
 * browser error telemetry (zero IP storage, zero query strings, zero user filenames).
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface SerializedError {
  name: string;
  message: string;
  stack?: string;
}

export interface StructuredLogEntry {
  timestamp: string;
  level: LogLevel;
  service: string;
  env?: string;
  event: string;
  requestId?: string;
  method?: string;
  path?: string;
  status?: number;
  durationMs?: number;
  colo?: string;
  country?: string;
  message?: string;
  error?: SerializedError;
  meta?: Record<string, unknown>;
}

export interface StructuredLoggerOptions {
  service: string;
  env?: string;
  sink?: (level: LogLevel, line: string, entry: StructuredLogEntry) => void;
}

export type LogPayload = Omit<
  StructuredLogEntry,
  "timestamp" | "level" | "service" | "env"
>;

export interface RequestLogInput {
  requestId?: string;
  method: string;
  url: string;
  status: number;
  durationMs: number;
  colo?: string;
  country?: string;
  meta?: Record<string, unknown>;
}

export interface StructuredLogger {
  debug(payload: LogPayload): void;
  info(payload: LogPayload): void;
  warn(payload: LogPayload): void;
  error(payload: LogPayload): void;
  logRequest(input: RequestLogInput): void;
}

export const CLIENT_ERROR_APPS = ["web", "studio", "app"] as const;
export type ClientErrorApp = (typeof CLIENT_ERROR_APPS)[number];

export const CLIENT_ERROR_SOURCES = [
  "window_error",
  "unhandled_rejection",
  "error_boundary",
  "manual",
] as const;
export type ClientErrorSource = (typeof CLIENT_ERROR_SOURCES)[number];

export interface ClientErrorReport {
  app: ClientErrorApp;
  source: ClientErrorSource;
  name: string;
  message: string;
  route: string;
  stack?: string;
  appVersion?: string;
}

export const MAX_CLIENT_LOG_BODY_BYTES = 8 * 1024;
const MAX_NAME_LEN = 80;
const MAX_MESSAGE_LEN = 300;
const MAX_ROUTE_LEN = 160;
const MAX_STACK_LEN = 1200;
const MAX_VERSION_LEN = 48;
const MAX_STACK_FRAMES = 8;

// Asset extensions kept in stack frames so minified bundle paths remain actionable.
const SAFE_BUNDLE_EXTENSIONS = new Set([
  "js",
  "mjs",
  "cjs",
  "ts",
  "tsx",
  "jsx",
  "wasm",
  "css",
]);

const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const QUERY_STRING_PATTERN = /\?[^\s"'<>):]+/g;
const FILE_URI_PATTERN = /file:\/\/\/[^\s"'<>)]+/gi;
const WINDOWS_PATH_PATTERN = /\b[A-Za-z]:\\(?:[^\s"'<>|\\/:*?]+\\)*[^\s"'<>|\\/:*?]+/g;
const POSIX_HOME_PATH_PATTERN = /(?:\/(?:Users|home|var|tmp|mnt|Volumes|private)\/[^\s"'<>)]+)/g;
const USER_FILE_PATTERN =
  /(^|[\s"'`([{:,=])([A-Za-z0-9_\-.()\u4e00-\u9fff]{1,120})\.([A-Za-z0-9]{2,6})(?=$|[\s"'`)\]},;:])/g;

function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 1))}…`;
}

/**
 * Extracts only the pathname from a URL or path, discarding query parameters
 * and fragments so OAuth codes, access tokens, and user params never reach logs.
 */
export function redactUrlPath(rawUrlOrPath: string): string {
  const trimmed = rawUrlOrPath.trim();
  if (!trimmed) return "/";
  try {
    const parsed = trimmed.startsWith("http://") || trimmed.startsWith("https://")
      ? new URL(trimmed)
      : new URL(trimmed, "https://local.invalid");
    return truncate(parsed.pathname || "/", MAX_ROUTE_LEN);
  } catch {
    const withoutQuery = trimmed.split(/[?#]/, 1)[0] || "/";
    return truncate(withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`, MAX_ROUTE_LEN);
  }
}

/**
 * Redacts PII, credentials, query strings, local paths, and non-bundle filenames
 * from arbitrary text before logging.
 */
export function sanitizeLogText(
  value: string,
  options?: { maxLength?: number; redactUserFilenames?: boolean },
): string {
  const maxLength = options?.maxLength ?? MAX_MESSAGE_LEN;
  const redactUserFilenames = options?.redactUserFilenames ?? true;

  let cleaned = value
    .replace(BEARER_PATTERN, "Bearer [redacted]")
    .replace(EMAIL_PATTERN, "[email]")
    .replace(FILE_URI_PATTERN, "[path]")
    .replace(WINDOWS_PATH_PATTERN, "[path]")
    .replace(POSIX_HOME_PATH_PATTERN, "[path]")
    .replace(QUERY_STRING_PATTERN, "");

  if (redactUserFilenames) {
    cleaned = cleaned.replace(
      USER_FILE_PATTERN,
      (match, prefix: string, _stem: string, ext: string) => {
        if (SAFE_BUNDLE_EXTENSIONS.has(ext.toLowerCase())) {
          return match;
        }
        return `${prefix}[file]`;
      },
    );
  }

  return truncate(cleaned.replace(/\s+/g, " ").trim(), maxLength);
}

/**
 * Strips origins, query strings, and local paths from browser stack traces while
 * retaining bundle asset paths and line/column numbers for source-map lookup.
 */
export function sanitizeClientStack(stack: string | undefined): string | undefined {
  if (!stack) return undefined;
  const lines = stack
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, MAX_STACK_FRAMES)
    .map((line) =>
      line
        .replace(/https?:\/\/[^/\s)]+/g, "")
        .replace(QUERY_STRING_PATTERN, "")
        .replace(FILE_URI_PATTERN, "[path]")
        .replace(WINDOWS_PATH_PATTERN, "[path]")
        .replace(POSIX_HOME_PATH_PATTERN, "[path]")
        .replace(EMAIL_PATTERN, "[email]"),
    );

  if (lines.length === 0) return undefined;
  return truncate(lines.join("\n"), MAX_STACK_LEN);
}

/**
 * Converts any thrown value into a bounded, structured error object.
 */
export function serializeError(
  err: unknown,
  options?: { includeStack?: boolean; maxLength?: number; redactUserFilenames?: boolean },
): SerializedError {
  const includeStack = options?.includeStack ?? true;
  const maxLength = options?.maxLength ?? MAX_MESSAGE_LEN;
  const redactUserFilenames = options?.redactUserFilenames ?? true;

  if (err instanceof Error) {
    const base: SerializedError = {
      name: truncate(err.name || "Error", MAX_NAME_LEN),
      message: sanitizeLogText(err.message || "", { maxLength, redactUserFilenames }),
    };
    if (includeStack && err.stack) {
      base.stack = truncate(
        err.stack
          .replace(BEARER_PATTERN, "Bearer [redacted]")
          .replace(EMAIL_PATTERN, "[email]")
          .replace(QUERY_STRING_PATTERN, ""),
        MAX_STACK_LEN,
      );
    }
    return base;
  }

  if (typeof err === "string") {
    return {
      name: "Error",
      message: sanitizeLogText(err, { maxLength, redactUserFilenames }),
    };
  }

  return {
    name: "UnknownError",
    message: sanitizeLogText(String(err), { maxLength, redactUserFilenames }),
  };
}

function defaultSink(level: LogLevel, line: string): void {
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.info(line);
  }
}

export function createStructuredLogger(
  options: StructuredLoggerOptions,
): StructuredLogger {
  const sink = options.sink ?? defaultSink;

  function emit(level: LogLevel, payload: LogPayload): void {
    const entry: StructuredLogEntry = {
      timestamp: new Date().toISOString(),
      level,
      service: options.service,
      ...(options.env ? { env: options.env } : {}),
      ...payload,
    };
    sink(level, JSON.stringify(entry), entry);
  }

  return {
    debug(payload) {
      emit("debug", payload);
    },
    info(payload) {
      emit("info", payload);
    },
    warn(payload) {
      emit("warn", payload);
    },
    error(payload) {
      emit("error", payload);
    },
    logRequest(input) {
      const level: LogLevel =
        input.status >= 500 ? "error" : input.status >= 400 ? "warn" : "info";
      emit(level, {
        event: "http_request",
        requestId: input.requestId,
        method: input.method,
        path: redactUrlPath(input.url),
        status: input.status,
        durationMs: Math.max(0, Math.round(input.durationMs)),
        ...(input.colo ? { colo: input.colo } : {}),
        ...(input.country ? { country: input.country } : {}),
        ...(input.meta ? { meta: input.meta } : {}),
      });
    },
  };
}

function isOneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
): value is T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value);
}

/**
 * Strictly validates and sanitizes an incoming client error report.
 * Returns null if the payload fails allowlist validation.
 */
export function parseClientErrorReport(raw: unknown): ClientErrorReport | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;

  if (!isOneOf(obj.app, CLIENT_ERROR_APPS)) return null;
  if (!isOneOf(obj.source, CLIENT_ERROR_SOURCES)) return null;
  if (typeof obj.name !== "string" || obj.name.trim().length === 0) return null;
  if (typeof obj.message !== "string") return null;
  if (typeof obj.route !== "string") return null;

  const stack =
    typeof obj.stack === "string" && obj.stack.trim().length > 0
      ? sanitizeClientStack(obj.stack)
      : undefined;

  const appVersion =
    typeof obj.appVersion === "string" &&
    /^[A-Za-z0-9._+-]{1,48}$/.test(obj.appVersion.trim())
      ? truncate(obj.appVersion.trim(), MAX_VERSION_LEN)
      : undefined;

  return {
    app: obj.app,
    source: obj.source,
    name: sanitizeLogText(obj.name, { maxLength: MAX_NAME_LEN }) || "Error",
    message: sanitizeLogText(obj.message, {
      maxLength: MAX_MESSAGE_LEN,
      redactUserFilenames: true,
    }),
    route: redactUrlPath(obj.route),
    ...(stack ? { stack } : {}),
    ...(appVersion ? { appVersion } : {}),
  };
}

export interface ClientErrorReporterOptions {
  app: ClientErrorApp;
  endpoint?: string;
  appVersion?: string;
  maxReportsPerSession?: number;
  isEnabled?: () => boolean;
  send?: (endpoint: string, body: string) => void;
}

export interface ClientErrorReporter {
  report(error: unknown, source?: ClientErrorSource): boolean;
  installGlobalHandlers(): () => void;
}

interface GlobalBrowserLike {
  location?: { pathname?: string };
  navigator?: { sendBeacon?: (url: string, data?: Blob | string | null) => boolean };
  fetch?: typeof fetch;
  addEventListener?: (type: string, listener: (event: unknown) => void) => void;
  removeEventListener?: (type: string, listener: (event: unknown) => void) => void;
}

function defaultClientSend(endpoint: string, body: string): void {
  const g = globalThis as unknown as GlobalBrowserLike;
  try {
    if (typeof g.fetch === "function") {
      void g
        .fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          keepalive: true,
        })
        .catch(() => {
          try {
            g.navigator?.sendBeacon?.(
              endpoint,
              new Blob([body], { type: "application/json" }),
            );
          } catch {
            // Silent drop: logging must never impact UX.
          }
        });
      return;
    }
    g.navigator?.sendBeacon?.(
      endpoint,
      new Blob([body], { type: "application/json" }),
    );
  } catch {
    // Silent drop.
  }
}

export function createClientErrorReporter(
  options: ClientErrorReporterOptions,
): ClientErrorReporter {
  const endpoint = options.endpoint ?? "/api/client-logs";
  const maxReports = options.maxReportsPerSession ?? 20;
  const send = options.send ?? defaultClientSend;
  const seen = new Set<string>();
  let sentCount = 0;

  function report(error: unknown, source: ClientErrorSource = "manual"): boolean {
    try {
      if (options.isEnabled && !options.isEnabled()) {
        return false;
      }
      if (sentCount >= maxReports) {
        return false;
      }

      const g = globalThis as unknown as GlobalBrowserLike;
      const route = redactUrlPath(g.location?.pathname ?? "/");
      const serialized = serializeError(error, {
        includeStack: true,
        redactUserFilenames: true,
      });

      const payload = parseClientErrorReport({
        app: options.app,
        source,
        name: serialized.name,
        message: serialized.message,
        route,
        stack: serialized.stack,
        appVersion: options.appVersion,
      });

      if (!payload) return false;

      const fingerprint = `${payload.source}:${payload.name}:${payload.message}:${payload.route}`;
      if (seen.has(fingerprint)) {
        return false;
      }
      seen.add(fingerprint);
      sentCount += 1;

      const body = JSON.stringify(payload);
      if (body.length > MAX_CLIENT_LOG_BODY_BYTES) {
        return false;
      }

      send(endpoint, body);
      return true;
    } catch {
      return false;
    }
  }

  function installGlobalHandlers(): () => void {
    const g = globalThis as unknown as GlobalBrowserLike;
    if (
      typeof g.addEventListener !== "function" ||
      typeof g.removeEventListener !== "function"
    ) {
      return () => {};
    }

    const onError = (event: unknown): void => {
      const errEvent = event as { error?: unknown; message?: string };
      const err =
        errEvent.error ??
        (typeof errEvent.message === "string"
          ? new Error(errEvent.message)
          : new Error("Script error"));
      report(err, "window_error");
    };

    const onUnhandledRejection = (event: unknown): void => {
      const rejEvent = event as { reason?: unknown };
      report(rejEvent.reason ?? new Error("Unhandled rejection"), "unhandled_rejection");
    };

    g.addEventListener("error", onError);
    g.addEventListener("unhandledrejection", onUnhandledRejection);

    return () => {
      g.removeEventListener?.("error", onError);
      g.removeEventListener?.("unhandledrejection", onUnhandledRejection);
    };
  }

  return { report, installGlobalHandlers };
}
