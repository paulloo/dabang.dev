/**
 * @file Shared Hono middleware for both production and development entrypoints.
 */

import {
  createStructuredLogger,
  redactUrlPath,
  serializeError,
} from "@repo/core";
import type { Context, ErrorHandler, MiddlewareHandler, NotFoundHandler } from "hono";
import { HTTPException } from "hono/http-exception";

type CloudflareRequest = Request & {
  cf?: { colo?: string; country?: string };
};

function getCfMetadata(req: Request): { colo?: string; country?: string } {
  const cf = (req as CloudflareRequest).cf;
  return {
    ...(typeof cf?.colo === "string" ? { colo: cf.colo } : {}),
    ...(typeof cf?.country === "string" ? { country: cf.country } : {}),
  };
}

function getEnvName(c: Context): string | undefined {
  const env = c.env as { ENVIRONMENT?: unknown } | undefined;
  return typeof env?.ENVIRONMENT === "string" ? env.ENVIRONMENT : undefined;
}

/**
 * Structured JSON request logger for Cloudflare Workers Logs.
 * Logs pathname only (never query strings, auth headers, or client IP).
 */
export function structuredRequestLogger(service: string): MiddlewareHandler {
  return async (c, next) => {
    const start = Date.now();
    await next();
    const logger = createStructuredLogger({ service, env: getEnvName(c) });
    const cf = getCfMetadata(c.req.raw);
    logger.logRequest({
      requestId: c.get("requestId") ?? c.req.header("cf-ray"),
      method: c.req.method,
      url: c.req.url,
      status: c.res.status,
      durationMs: Date.now() - start,
      ...cf,
    });
  };
}

/**
 * Global error handler for top-level Hono apps.
 *
 * Handles HTTPException specially (returns its response),
 * logs unexpected errors as structured JSON and returns a generic 500.
 */
export const errorHandler: ErrorHandler = (err, c) => {
  if (err instanceof HTTPException) {
    // getResponse() is not context-aware; merge headers from middleware
    const res = err.getResponse();
    const headers = new Headers(res.headers);
    c.res.headers.forEach((v, k) => headers.set(k, v));
    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers,
    });
  }

  const logger = createStructuredLogger({
    service: "dabang-dev-api",
    env: getEnvName(c),
  });
  logger.error({
    event: "unhandled_exception",
    requestId: c.get("requestId") ?? c.req.header("cf-ray"),
    method: c.req.method,
    path: redactUrlPath(c.req.url),
    status: 500,
    ...getCfMetadata(c.req.raw),
    error: serializeError(err),
  });

  return c.json({ error: "Internal Server Error" }, 500);
};

/**
 * 404 handler for unmatched routes.
 *
 * Must be registered on top-level app (notFound on mounted sub-apps is ignored).
 */
export const notFoundHandler: NotFoundHandler = (c) => {
  return c.json({ error: "Not Found", path: c.req.path }, 404);
};

/**
 * Request ID generator using Cloudflare Ray ID when available.
 */
export function requestIdGenerator(c: Context): string {
  return c.req.header("cf-ray") ?? crypto.randomUUID();
}
