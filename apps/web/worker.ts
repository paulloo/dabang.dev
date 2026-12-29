/**
 * Edge router for the marketing site (`dabang.dev`).
 *
 * Static marketing pages (including `/`) are served directly by Cloudflare
 * Workers Assets with full edge caching and `public/_headers`.
 * Dynamic app/API paths (`/api/*`, `/admin*`, `/_app/*`) are routed via
 * service bindings with baseline security headers attached.
 */

import {
  createStructuredLogger,
  redactUrlPath,
  serializeError,
} from "@repo/core";
import { Hono } from "hono";

interface Env {
  ASSETS: Fetcher;
  APP_SERVICE: Fetcher;
  API_SERVICE: Fetcher;
  ENVIRONMENT?: string;
}

const app = new Hono<{ Bindings: Env }>();

const PROXY_SECURITY_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ["Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload"],
  ["X-Content-Type-Options", "nosniff"],
  ["Referrer-Policy", "strict-origin-when-cross-origin"],
  ["Permissions-Policy", "camera=(), microphone=(), geolocation=()"],
  ["X-Frame-Options", "DENY"],
];

async function proxyWithSecurityHeaders(
  fetcher: Fetcher,
  request: Request,
): Promise<Response> {
  const upstream = await fetcher.fetch(request);
  const headers = new Headers(upstream.headers);
  for (const [name, value] of PROXY_SECURITY_HEADERS) {
    if (!headers.has(name)) {
      headers.set(name, value);
    }
  }
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
  });
}

type CloudflareRequest = Request & {
  cf?: { colo?: string; country?: string };
};

app.use(async (c, next) => {
  const start = Date.now();
  await next();
  const cf = (c.req.raw as CloudflareRequest).cf;
  const logger = createStructuredLogger({
    service: "dabang-dev-web",
    env: c.env?.ENVIRONMENT,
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
    service: "dabang-dev-web",
    env: c.env?.ENVIRONMENT,
  });
  logger.error({
    event: "unhandled_exception",
    requestId: c.req.header("cf-ray"),
    method: c.req.method,
    path: redactUrlPath(c.req.url),
    status: 500,
    error: serializeError(err),
  });
  return c.text("Internal Server Error", 500);
});

// API proxy
app.all("/api/*", (c) =>
  proxyWithSecurityHeaders(c.env.API_SERVICE, c.req.raw),
);

// Admin SPA routes
app.all("/_app/*", (c) =>
  proxyWithSecurityHeaders(c.env.APP_SERVICE, c.req.raw),
);
app.all("/admin", (c) =>
  proxyWithSecurityHeaders(c.env.APP_SERVICE, c.req.raw),
);
app.all("/admin/*", (c) =>
  proxyWithSecurityHeaders(c.env.APP_SERVICE, c.req.raw),
);

// Marketing pages
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
