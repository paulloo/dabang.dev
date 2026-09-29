import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ProErrorCode } from "../lib/pro/protocol";

const STATUS: Record<ProErrorCode, ContentfulStatusCode> = {
  invalid_request: 400,
  invalid_key: 404,
  activation_limit_reached: 409,
  license_inactive: 409,
  wrong_product: 409,
  checkout_not_completed: 409,
  no_license_on_checkout: 409,
  invalid_token: 401,
  rate_limited: 429,
  upstream_unavailable: 502,
  server_misconfigured: 500,
  not_found: 404,
};

export function ok<T>(c: Context, data: T) {
  return c.json({ ok: true as const, data });
}

export function fail(c: Context, code: ProErrorCode) {
  // `message` is a stable English hint for logs/devtools; the UI localises by `code`.
  return c.json({ ok: false as const, error: { code, message: code.replaceAll("_", " ") } }, STATUS[code]);
}
