// Wire contract between the Studio Worker and the browser for /api/pro/*.
import { z } from "zod";

export const PRO_ERROR_CODES = [
  "invalid_request",
  "invalid_key",
  "activation_limit_reached",
  "license_inactive",
  "wrong_product",
  "checkout_not_completed",
  "no_license_on_checkout",
  "invalid_token",
  "rate_limited",
  "upstream_unavailable",
  "server_misconfigured",
  "not_found",
] as const;
export type ProErrorCode = (typeof PRO_ERROR_CODES)[number];

export function isProErrorCode(value: unknown): value is ProErrorCode {
  return typeof value === "string" && (PRO_ERROR_CODES as readonly string[]).includes(value);
}

export type Outcome<T> = { ok: true; data: T } | { ok: false; code: ProErrorCode };

export type ProEnvelope<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ProErrorCode; message: string } };

export const activationSchema = z.object({
  token: z.string().min(1),
  maskedKey: z.string(),
  instanceName: z.string(),
  activatedAt: z.number(),
});
export type ProActivation = z.infer<typeof activationSchema>;

const instanceName = z.string().trim().min(1).max(100);

export const checkoutRequestSchema = z.object({ locale: z.string().max(10).optional() });
export const claimRequestSchema = z.object({ checkoutId: z.string().min(1).max(200), instanceName });
export const activateRequestSchema = z.object({ key: z.string().trim().min(1).max(200), instanceName });
export const tokenRequestSchema = z.object({ token: z.string().min(1).max(4096) });

export const checkoutResponseSchema = z.object({ checkoutUrl: z.url() });
export const deactivateResponseSchema = z.object({ deactivated: z.literal(true) });
