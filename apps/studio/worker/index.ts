// Only /api/* and /e reach this script (assets.run_worker_first); everything else
// is served straight from static assets with SPA fallback.
import {
  createStructuredLogger,
  MAX_CLIENT_LOG_BODY_BYTES,
  parseClientErrorReport,
  redactUrlPath,
  serializeError,
} from "@repo/core";
import {
  analyticsBatchSchema,
  analyticsEventSchema,
  MAX_ANALYTICS_BODY_BYTES,
} from "@repo/plugin-sdk";
import { Hono } from "hono";
import { z } from "zod";
import {
  eventToDataPoint,
  rejectedDataPoint,
} from "../lib/analytics-datapoint";
import type { WorkerEnv } from "./config";
import { createProRoutes } from "./pro-routes";
import { fail } from "./respond";

const MAX_FEEDBACK_BODY_BYTES = 4096;

const feedbackPageSchema = z
  .string()
  .trim()
  .refine((value) => value.startsWith("/"), {
    message: "page must start with /",
  })
  .transform((value) => value.split(/[?#]/, 1)[0] ?? "/")
  .pipe(z.string().min(1).max(120));

const feedbackSchema = z.object({
  category: z.enum(["template_request", "bug", "idea"]),
  message: z.string().trim().min(5).max(500),
  page: feedbackPageSchema,
  locale: z.enum(["en", "zh"]),
  contact: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
});

type CloudflareRequest = Request & {
  cf?: { colo?: string; country?: string };
};

const app = new Hono<{ Bindings: WorkerEnv }>();

app.use(async (c, next) => {
  const start = Date.now();
  await next();
  const cf = (c.req.raw as CloudflareRequest).cf;
  const logger = createStructuredLogger({
    service: "dabang-dev-studio",
    env: c.env?.ENVIRONMENT ?? c.env?.PRO_MODE,
  });
  logger.logRequest({
    requestId: c.req.header("cf-ray"),
    method: c.req.method,
    url: c.req.url,
    status: c.res.status,
    durationMs: Date.now() - start,
    ...(typeof cf?.colo === "string" ? { colo: cf.colo } : {}),
    ...(typeof cf?.country === "string" ? { country: cf.country } : {}),
  });
});

app.onError((err, c) => {
  const logger = createStructuredLogger({
    service: "dabang-dev-studio",
    env: c.env?.ENVIRONMENT ?? c.env?.PRO_MODE,
  });
  logger.error({
    event: "unhandled_exception",
    requestId: c.req.header("cf-ray"),
    method: c.req.method,
    path: redactUrlPath(c.req.url),
    status: 500,
    error: serializeError(err),
  });
  return c.json({ ok: false, error: { code: "internal_error" } }, 500);
});

// Privacy-first Studio analytics ingestion endpoint (specs/010-analytics/spec.md).
// Always returns 204; strictly allowlisted; never stores client IP.
app.post("/e", async (c) => {
  const ae = c.env?.STUDIO_EVENTS;
  const recordRejected = (): void => {
    try {
      ae?.writeDataPoint(rejectedDataPoint());
    } catch {
      // Never leak errors to client.
    }
  };

  try {
    const raw = await c.req.text();
    if (!raw || raw.length > MAX_ANALYTICS_BODY_BYTES) {
      recordRejected();
      return c.body(null, 204);
    }

    const batchParsed = analyticsBatchSchema.safeParse(
      JSON.parse(raw) as unknown,
    );
    if (!batchParsed.success) {
      recordRejected();
      return c.body(null, 204);
    }

    for (const item of batchParsed.data.events) {
      const parsed = analyticsEventSchema.safeParse(item);
      if (parsed.success) {
        ae?.writeDataPoint(eventToDataPoint(parsed.data));
      } else {
        recordRejected();
      }
    }
  } catch (err) {
    recordRejected();
    const logger = createStructuredLogger({
      service: "dabang-dev-studio",
      env: c.env?.ENVIRONMENT ?? c.env?.PRO_MODE,
    });
    logger.warn({
      event: "analytics_ingest_error",
      requestId: c.req.header("cf-ray"),
      path: "/e",
      error: serializeError(err, { includeStack: false }),
    });
  }

  return c.body(null, 204);
});

// Privacy-preserving client runtime error log ingestion (Workers Logs).
// Always returns 204; never stores IP or user filenames.
app.post("/api/client-logs", async (c) => {
  try {
    const raw = await c.req.text();
    if (!raw || raw.length > MAX_CLIENT_LOG_BODY_BYTES) {
      return c.body(null, 204);
    }
    const parsed = parseClientErrorReport(JSON.parse(raw) as unknown);
    if (!parsed) {
      return c.body(null, 204);
    }
    const logger = createStructuredLogger({
      service: "dabang-dev-studio",
      env: c.env?.ENVIRONMENT ?? c.env?.PRO_MODE,
    });
    logger.error({
      event: "client_error",
      requestId: c.req.header("cf-ray"),
      path: parsed.route,
      message: parsed.message,
      error: {
        name: parsed.name,
        message: parsed.message,
        ...(parsed.stack ? { stack: parsed.stack } : {}),
      },
      meta: {
        source: parsed.source,
        ...(parsed.appVersion ? { appVersion: parsed.appVersion } : {}),
      },
    });
  } catch {
    // Silent 204.
  }
  return c.body(null, 204);
});

// Zero-account user feedback & template request endpoint.
// Persists structured JSON to Workers Observability Logs and anonymous counts to Analytics Engine.
app.post("/api/feedback", async (c) => {
  const limiter = c.env?.PRO_RATE_LIMITER;
  if (limiter) {
    const { success } = await limiter.limit({
      key: c.req.header("cf-connecting-ip") ?? "unknown",
    });
    if (!success) {
      return c.json({ error: "rate_limited" }, 429);
    }
  }

  const contentLengthHeader = c.req.header("content-length");
  if (contentLengthHeader) {
    const declaredBytes = Number(contentLengthHeader);
    if (
      Number.isFinite(declaredBytes) &&
      declaredBytes > MAX_FEEDBACK_BODY_BYTES
    ) {
      return c.json({ error: "payload_too_large" }, 413);
    }
  }

  const raw = await c.req.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_FEEDBACK_BODY_BYTES) {
    return c.json({ error: "payload_too_large" }, 413);
  }
  if (!raw.trim()) {
    return c.json({ error: "invalid_request" }, 400);
  }

  let json: unknown;
  try {
    json = JSON.parse(raw) as unknown;
  } catch {
    return c.json({ error: "invalid_request" }, 400);
  }

  const parsed = feedbackSchema.safeParse(json);
  if (!parsed.success) {
    return c.json({ error: "invalid_request" }, 400);
  }

  const { category, message, page, locale, contact } = parsed.data;
  const logger = createStructuredLogger({
    service: "dabang-dev-studio",
    env: c.env?.ENVIRONMENT ?? c.env?.PRO_MODE,
  });
  logger.info({
    event: "user_feedback",
    requestId: c.req.header("cf-ray"),
    path: page,
    message,
    meta: {
      category,
      locale,
      ...(contact ? { contact } : {}),
    },
  });

  try {
    c.env?.STUDIO_EVENTS?.writeDataPoint({
      blobs: ["feedback", category, page, locale],
      doubles: [1],
    });
  } catch {
    // Never fail feedback submission if Analytics Engine throws.
  }

  return c.json({ ok: true }, 201);
});

app.route("/api/pro", createProRoutes());
app.all("/api/*", (c) => fail(c, "not_found"));
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
