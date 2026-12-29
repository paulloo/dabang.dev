// Hand-rolled client for the five Creem calls we need; every response is
// zod-validated because it is external data.
import { z, type ZodType } from "zod";

const licenseSchema = z.object({
  id: z.string(),
  product_id: z.string(),
  status: z.enum(["inactive", "active", "expired", "disabled"]),
  key: z.string(),
  activation: z.number(),
  activation_limit: z.number().nullish(),
  expires_at: z.string().nullish(),
  instance: z
    .object({
      id: z.string(),
      name: z.string(),
      status: z.enum(["active", "deactivated"]),
    })
    .nullish(),
});
export type CreemLicense = z.infer<typeof licenseSchema>;

const checkoutSchema = z.object({
  id: z.string(),
  status: z.enum(["pending", "processing", "completed", "expired"]),
  product: z.union([z.string(), z.object({ id: z.string() })]),
  license_keys: z.array(licenseSchema).nullish(),
});
export type CreemCheckout = z.infer<typeof checkoutSchema>;

const safeCheckoutUrlSchema = z.url().refine((raw) => {
  try {
    const u = new URL(raw);
    return (
      u.protocol === "https:" ||
      (u.protocol === "http:" &&
        (u.hostname === "localhost" || u.hostname === "127.0.0.1"))
    );
  } catch {
    return false;
  }
}, "checkout_url must be https");

const createdCheckoutSchema = z.object({ checkout_url: safeCheckoutUrlSchema });

export type CreemFailure = {
  ok: false;
  status: number;
  message: string;
  traceId: string | null;
};
export type CreemResult<T> = { ok: true; data: T } | CreemFailure;

export type CreemClient = {
  createCheckout(input: {
    productId: string;
    successUrl: string;
    requestId: string;
  }): Promise<CreemResult<{ checkoutUrl: string }>>;
  getCheckout(checkoutId: string): Promise<CreemResult<CreemCheckout>>;
  activateLicense(
    key: string,
    instanceName: string,
  ): Promise<CreemResult<CreemLicense>>;
  validateLicense(
    key: string,
    instanceId: string,
  ): Promise<CreemResult<CreemLicense>>;
  deactivateLicense(
    key: string,
    instanceId: string,
  ): Promise<CreemResult<CreemLicense>>;
};

const TIMEOUT_MS = 10_000;

function readText(body: unknown, field: string): string {
  if (typeof body !== "object" || body === null) return "";
  const value = (body as Record<string, unknown>)[field];
  if (Array.isArray(value)) return value.map(String).join("; ");
  return typeof value === "string" ? value : "";
}

export function createCreemClient(options: {
  apiBase: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
}): CreemClient {
  // Wrap global fetch so it is never invoked with a foreign `this`.
  const fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));

  async function call<T>(
    method: "GET" | "POST",
    path: string,
    schema: ZodType<T>,
    body?: unknown,
  ): Promise<CreemResult<T>> {
    let response: Response;
    try {
      response = await fetchImpl(`${options.apiBase}${path}`, {
        method,
        headers: {
          "x-api-key": options.apiKey,
          "content-type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      return {
        ok: false,
        status: 0,
        message: error instanceof Error ? error.message : "network error",
        traceId: null,
      };
    }
    const json: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        message: readText(json, "message"),
        traceId: readText(json, "trace_id") || null,
      };
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success)
      return {
        ok: false,
        status: 502,
        message: "unexpected response shape",
        traceId: null,
      };
    return { ok: true, data: parsed.data };
  }

  return {
    async createCheckout({ productId, successUrl, requestId }) {
      const result = await call(
        "POST",
        "/v1/checkouts",
        createdCheckoutSchema,
        {
          product_id: productId,
          success_url: successUrl,
          request_id: requestId,
          metadata: { source: "studio" },
        },
      );
      return result.ok
        ? { ok: true, data: { checkoutUrl: result.data.checkout_url } }
        : result;
    },
    getCheckout: (checkoutId) =>
      call(
        "GET",
        `/v1/checkouts?checkout_id=${encodeURIComponent(checkoutId)}`,
        checkoutSchema,
      ),
    activateLicense: (key, instanceName) =>
      call("POST", "/v1/licenses/activate", licenseSchema, {
        key,
        instance_name: instanceName,
      }),
    validateLicense: (key, instanceId) =>
      call("POST", "/v1/licenses/validate", licenseSchema, {
        key,
        instance_id: instanceId,
      }),
    deactivateLicense: (key, instanceId) =>
      call("POST", "/v1/licenses/deactivate", licenseSchema, {
        key,
        instance_id: instanceId,
      }),
  };
}
