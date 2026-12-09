/**
 * Edge router for the marketing site.
 *
 * Routes "/" based on auth-hint cookie presence:
 * - Cookie present: proxy to app (session validated there)
 * - No cookie: serve marketing site
 *
 * See docs/adr/001-auth-hint-cookie.md
 */

import {
  createStructuredLogger,
  redactUrlPath,
  serializeError,
} from "@repo/core";
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import {
  buildDemoCookie,
  demoCookieName,
  matchGatedSlug,
  signSlug,
  timingSafeEqual,
  unauthorizedResponse,
} from "./lib/demo-gate";

interface Env {
  ASSETS: Fetcher;
  APP_SERVICE: Fetcher;
  API_SERVICE: Fetcher;
  // Shared secret used to derive/verify per-client demo access tokens.
  DEMO_ACCESS_SECRET: string;
  ENVIRONMENT?: string;
}

const app = new Hono<{ Bindings: Env }>();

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

// Token-gated client demo bundles served at /<slug>/demos.
// Requires a valid signed cookie or ?token=; otherwise 401. Only effective because
// these paths are listed in assets.run_worker_first (see wrangler.jsonc).
app.on(["GET", "HEAD"], ["/:slug/demos", "/:slug/demos/*"], async (c) => {
  const url = new URL(c.req.url);
  const slug = matchGatedSlug(url.pathname);

  // Not an allow-listed demo slug — fall through to normal asset serving.
  if (!slug) return c.env.ASSETS.fetch(c.req.raw);

  const secret = c.env.DEMO_ACCESS_SECRET;
  if (!secret) return unauthorizedResponse(); // fail closed if misconfigured

  const expected = await signSlug(secret, slug);

  const cookie = getCookie(c, demoCookieName(slug));
  if (cookie && timingSafeEqual(cookie, expected)) {
    return c.env.ASSETS.fetch(c.req.raw);
  }

  const token = url.searchParams.get("token");
  if (token && timingSafeEqual(token, expected)) {
    // Strip the token from the URL (keeps it out of history/referrer) and persist
    // access in a path-scoped HttpOnly cookie.
    url.searchParams.delete("token");
    const headers = new Headers({
      Location: url.pathname + url.search,
      "Cache-Control": "private, no-store",
    });
    headers.append("Set-Cookie", buildDemoCookie(slug, expected));
    return new Response(null, { status: 302, headers });
  }

  return unauthorizedResponse();
});

// API proxy
app.all("/api/*", (c) => c.env.API_SERVICE.fetch(c.req.raw));
// OAuth callback is dynamic and must never be served as a static marketing page.
app.all("/tiktok/callback", (c) => c.env.API_SERVICE.fetch(c.req.raw));

// App routes
app.all("/_app/*", (c) => c.env.APP_SERVICE.fetch(c.req.raw));
app.all("/admin", (c) => c.env.APP_SERVICE.fetch(c.req.raw));
app.all("/admin/*", (c) => c.env.APP_SERVICE.fetch(c.req.raw));

// Home page: route based on auth-hint cookie presence
// __Host-auth (HTTPS) or auth (HTTP dev) — see docs/adr/001-auth-hint-cookie.md
app.on(["GET", "HEAD"], "/", async (c) => {
  const hasAuthHint =
    getCookie(c, "__Host-auth") === "1" || getCookie(c, "auth") === "1";

  const upstream = await (hasAuthHint ? c.env.APP_SERVICE : c.env.ASSETS).fetch(
    c.req.raw,
  );

  // Prevent caching — response varies by auth state
  const headers = new Headers(upstream.headers);
  headers.set("Cache-Control", "private, no-store");
  headers.set("Vary", "Cookie");

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
  });
});

// Marketing pages
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
