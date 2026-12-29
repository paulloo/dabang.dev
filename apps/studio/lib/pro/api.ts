import type { ZodType } from "zod";
import {
  activationSchema,
  checkoutResponseSchema,
  deactivateResponseSchema,
  isProErrorCode,
  type Outcome,
  type ProActivation,
} from "./protocol";

type Fetch = typeof fetch;
const UNAVAILABLE = { ok: false, code: "upstream_unavailable" } as const;

async function callPro<T>(
  route: string,
  body: unknown,
  schema: ZodType<T>,
  fetchImpl: Fetch,
): Promise<Outcome<T>> {
  try {
    const response = await fetchImpl(`/api/pro/${route}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = (await response.json()) as {
      ok?: unknown;
      data?: unknown;
      error?: { code?: unknown };
    };
    if (json.ok === true) {
      const parsed = schema.safeParse(json.data);
      return parsed.success ? { ok: true, data: parsed.data } : UNAVAILABLE;
    }
    return isProErrorCode(json.error?.code)
      ? { ok: false, code: json.error.code }
      : UNAVAILABLE;
  } catch {
    return UNAVAILABLE;
  }
}

const defaultFetch: Fetch = (input, init) => fetch(input, init);

export const requestCheckout = (
  locale: string,
  fetchImpl = defaultFetch,
  product?: string,
) =>
  callPro(
    "checkout",
    product ? { locale, product } : { locale },
    checkoutResponseSchema,
    fetchImpl,
  );

export const claimCheckout = (
  checkoutId: string,
  instanceName: string,
  fetchImpl = defaultFetch,
): Promise<Outcome<ProActivation>> =>
  callPro("claim", { checkoutId, instanceName }, activationSchema, fetchImpl);

export const activateKey = (
  key: string,
  instanceName: string,
  fetchImpl = defaultFetch,
): Promise<Outcome<ProActivation>> =>
  callPro("activate", { key, instanceName }, activationSchema, fetchImpl);

export const validateToken = (
  token: string,
  fetchImpl = defaultFetch,
): Promise<Outcome<ProActivation>> =>
  callPro("validate", { token }, activationSchema, fetchImpl);

export const deactivateToken = (token: string, fetchImpl = defaultFetch) =>
  callPro("deactivate", { token }, deactivateResponseSchema, fetchImpl);
