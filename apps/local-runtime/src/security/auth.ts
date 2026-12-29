import { randomBytes, timingSafeEqual } from "node:crypto";
import type { MiddlewareHandler } from "hono";

export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function tokensMatch(
  expected: string,
  actual: string | undefined,
): boolean {
  if (!actual) return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(actual, "utf8");
  if (a.byteLength !== b.byteLength) return false;
  return timingSafeEqual(a, b);
}

export type SecurityPolicy = {
  token: string;
  allowedHosts: ReadonlySet<string>;
};

export function createAllowedHosts(host: string, port: number): Set<string> {
  const hosts = new Set<string>();
  const add = (h: string) => {
    hosts.add(h.toLowerCase());
    if (port > 0) hosts.add(`${h.toLowerCase()}:${port}`);
  };
  add("127.0.0.1");
  add("localhost");
  add("[::1]");
  if (host && host !== "0.0.0.0") add(host);
  return hosts;
}

export function isHostAllowed(
  hostHeader: string | undefined,
  allowedHosts: ReadonlySet<string>,
  allowAnyNonLoopback = false,
): boolean {
  if (!hostHeader) return false;
  const normalized = hostHeader.trim().toLowerCase();
  if (allowedHosts.has(normalized)) return true;
  if (allowAnyNonLoopback) return true;
  // Also allow loopback on ephemeral port (port === 0 in tests).
  const hostname = normalized.replace(/:\d+$/, "");
  return (
    hostname === "127.0.0.1" || hostname === "localhost" || hostname === "[::1]"
  );
}

export function isOriginAllowed(
  originHeader: string | undefined,
  allowedHosts: ReadonlySet<string>,
  allowAnyNonLoopback = false,
  requestHost?: string,
): boolean {
  if (!originHeader) return true; // Non-browser clients (CLI/MCP/curl) omit Origin.
  let parsed: URL;
  try {
    parsed = new URL(originHeader);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  const originHost = parsed.host.toLowerCase();
  // Same-origin browser requests (Studio served by this runtime) are always fine.
  if (requestHost && originHost === requestHost.trim().toLowerCase()) {
    return true;
  }
  // Otherwise require an exact host[:port] match — another app on a different
  // localhost port must not be able to call the API.
  if (allowedHosts.has(originHost)) return true;
  return allowAnyNonLoopback;
}

export function extractBearerToken(
  authHeader: string | undefined,
  queryToken?: string,
): string | undefined {
  if (authHeader) {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (match) return match[1]!.trim();
  }
  return queryToken?.trim() || undefined;
}

export function createSecurityMiddleware(
  policy: SecurityPolicy,
  options: {
    allowAnyHost?: boolean;
    allowQueryTokenForGetSse?: boolean;
    /** When set, `?token=` is accepted only for GET requests whose path matches. */
    queryTokenPathPattern?: RegExp;
  } = {},
): MiddlewareHandler {
  return async (c, next) => {
    const hostHeader = c.req.header("host");
    if (!isHostAllowed(hostHeader, policy.allowedHosts, options.allowAnyHost)) {
      return c.json({ error: "host_not_allowed" }, 403);
    }

    // Origin checks stay strict even when non-loopback hosts are allowed:
    // a browser on another site must never drive the runtime API.
    const originHeader = c.req.header("origin");
    if (
      !isOriginAllowed(originHeader, policy.allowedHosts, false, hostHeader)
    ) {
      return c.json({ error: "forbidden_origin" }, 403);
    }

    const queryTokenAllowed =
      options.allowQueryTokenForGetSse &&
      c.req.method === "GET" &&
      (!options.queryTokenPathPattern ||
        options.queryTokenPathPattern.test(c.req.path));
    const queryToken = queryTokenAllowed ? c.req.query("token") : undefined;
    const supplied = extractBearerToken(
      c.req.header("authorization"),
      queryToken,
    );
    if (!tokensMatch(policy.token, supplied)) {
      return c.json({ error: "unauthorized" }, 401);
    }

    await next();
  };
}
