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

async function readCappedText(
  request: Request,
  maxBytes: number,
): Promise<{ ok: true; text: string } | { ok: false; reason: "too_large" }> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredBytes = Number(contentLengthHeader);
    if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
      return { ok: false, reason: "too_large" };
    }
  }

  if (request.body) {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return { ok: false, reason: "too_large" };
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { ok: true, text: new TextDecoder().decode(merged) };
  }

  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    return { ok: false, reason: "too_large" };
  }
  return { ok: true, text };
}

function isSameOriginBrowserRequest(request: Request): boolean {
  const secFetchSite = request.headers.get("sec-fetch-site");
  if (secFetchSite && secFetchSite.toLowerCase() === "cross-site") {
    return false;
  }
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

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
  if (!isSameOriginBrowserRequest(c.req.raw)) {
    return c.body(null, 204);
  }

  const limiter = c.env?.PRO_RATE_LIMITER;
  if (limiter) {
    const ip = c.req.header("cf-connecting-ip") ?? "unknown";
    const { success } = await limiter.limit({ key: `e:${ip}` });
    if (!success) {
      return c.body(null, 204);
    }
  }

  const ae = c.env?.STUDIO_EVENTS;
  const recordRejected = (): void => {
    try {
      ae?.writeDataPoint(rejectedDataPoint());
    } catch {
      // Never leak errors to client.
    }
  };

  try {
    const body = await readCappedText(c.req.raw, MAX_ANALYTICS_BODY_BYTES);
    if (!body.ok || !body.text) {
      recordRejected();
      return c.body(null, 204);
    }

    const batchParsed = analyticsBatchSchema.safeParse(
      JSON.parse(body.text) as unknown,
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
  if (!isSameOriginBrowserRequest(c.req.raw)) {
    return c.body(null, 204);
  }

  const limiter = c.env?.PRO_RATE_LIMITER;
  if (limiter) {
    const ip = c.req.header("cf-connecting-ip") ?? "unknown";
    const { success } = await limiter.limit({ key: `logs:${ip}` });
    if (!success) {
      return c.body(null, 204);
    }
  }

  try {
    const body = await readCappedText(c.req.raw, MAX_CLIENT_LOG_BODY_BYTES);
    if (!body.ok || !body.text) {
      return c.body(null, 204);
    }
    const parsed = parseClientErrorReport(JSON.parse(body.text) as unknown);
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
  if (!isSameOriginBrowserRequest(c.req.raw)) {
    return c.json({ error: "forbidden_origin" }, 403);
  }

  const limiter = c.env?.PRO_RATE_LIMITER;
  if (limiter) {
    const ip = c.req.header("cf-connecting-ip") ?? "unknown";
    const { success } = await limiter.limit({
      key: `feedback:${ip}`,
    });
    if (!success) {
      return c.json({ error: "rate_limited" }, 429);
    }
  }

  const body = await readCappedText(c.req.raw, MAX_FEEDBACK_BODY_BYTES);
  if (!body.ok) {
    return c.json({ error: "payload_too_large" }, 413);
  }
  const raw = body.text;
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
