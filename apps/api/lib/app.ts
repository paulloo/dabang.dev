/**
 * @file Hono app construction and tRPC router initialization.
 *
 * Combines authentication, tRPC, and health check endpoints into a single HTTP router.
 */

import {
  createStructuredLogger,
  MAX_CLIENT_LOG_BODY_BYTES,
  parseClientErrorReport,
  serializeError,
} from "@repo/core";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { Hono } from "hono";
import type { AppContext } from "./context.js";
import { router } from "./trpc.js";
import { landingAdminRouter } from "../routers/landing-admin.js";
import { landingRouter } from "../routers/landing.js";
import { organizationRouter } from "../routers/organization.js";
import { userRouter } from "../routers/user.js";
import { shopMessagesRouter } from "../routers/shop-messages.js";
import { shopAssistantRouter } from "../routers/shop-assistant.js";

// tRPC API router
const appRouter = router({
  user: userRouter,
  organization: organizationRouter,
});

// HTTP router
const app = new Hono<AppContext>();

app.route("/", shopMessagesRouter);
app.route("/", shopAssistantRouter);

app.get("/", (c) => c.redirect("/api"));

// Root endpoint with API information
app.get("/api", (c) => {
  return c.json({
    name: "@repo/api",
    version: "0.0.0",
    endpoints: {
      trpc: "/api/trpc",
      auth: "/api/auth",
      health: "/health",
    },
    documentation: {
      trpc: "https://trpc.io",
      auth: "https://www.better-auth.com",
    },
  });
});

// Health check endpoint
app.get("/health", (c) => {
  return c.json({ status: "healthy", timestamp: new Date().toISOString() });
});

// Privacy-preserving frontend error ingestion endpoint.
// Validates strict allowlist fields, strips PII/filenames, writes to Workers Logs,
// and always responds 204 without leaking validation details or logging client IP.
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
      service: `dabang-dev-${parsed.app}`,
      env: c.env?.ENVIRONMENT,
    });
    logger.error({
      event: "client_error",
      requestId: c.get("requestId") ?? c.req.header("cf-ray"),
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
    // Silent 204: malformed client logs must never fail noisily.
  }
  return c.body(null, 204);
});

// Authentication routes
app.on(["GET", "POST"], "/api/auth/*", (c) => {
  const auth = c.get("auth");
  if (!auth) {
    return c.json({ error: "Authentication service not initialized" }, 503);
  }
  return auth.handler(c.req.raw);
});

// Landing page routes (public + admin). Mounted under /api so they share the
// same prefix as /api/auth and /api/trpc — this is what lets the edge worker
// route ALL API traffic with one `/api/*` rule, and frees the `/admin/*`
// namespace for the app SPA (which is served at basepath `/admin`). The routers'
// internal paths (`/public/...`, `/admin/...`) become `/api/public/...` and
// `/api/admin/...`; the `requireSuperAdmin` guard moves with them.
app.route("/api", landingRouter);
app.route("/api", landingAdminRouter);

// tRPC API routes
app.use("/api/trpc/*", (c) => {
  return fetchRequestHandler({
    req: c.req.raw,
    router: appRouter,
    endpoint: "/api/trpc",
    async createContext({ req, resHeaders, info }) {
      const db = c.get("db");
      const dbDirect = c.get("dbDirect");
      const auth = c.get("auth");

      if (!db) {
        throw new Error("Database not available in context");
      }

      if (!dbDirect) {
        throw new Error("Direct database not available in context");
      }

      if (!auth) {
        throw new Error("Authentication service not available in context");
      }

      const sessionData = await auth.api.getSession({
        headers: req.headers,
      });

      return {
        req,
        res: c.res,
        resHeaders,
        info,
        env: c.env,
        db,
        dbDirect,
        session: sessionData?.session ?? null,
        user: sessionData?.user ?? null,
        cache: new Map(),
      };
    },
    batching: {
      enabled: true,
    },
    onError({ error, path }) {
      const logger = createStructuredLogger({
        service: "dabang-dev-api",
        env: c.env?.ENVIRONMENT,
      });
      logger.error({
        event: "trpc_error",
        requestId: c.get("requestId") ?? c.req.header("cf-ray"),
        path: path ? `/api/trpc/${path}` : "/api/trpc",
        error: serializeError(error),
        meta: { code: error.code },
      });
    },
  });
});

export { appRouter };
export type AppRouter = typeof appRouter;
export default app;
