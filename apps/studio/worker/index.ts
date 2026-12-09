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
import {
  eventToDataPoint,
  rejectedDataPoint,
} from "../lib/analytics-datapoint";
import type { WorkerEnv } from "./config";
import { createProRoutes } from "./pro-routes";
import { fail } from "./respond";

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

app.route("/api/pro", createProRoutes());
app.all("/api/*", (c) => fail(c, "not_found"));
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
