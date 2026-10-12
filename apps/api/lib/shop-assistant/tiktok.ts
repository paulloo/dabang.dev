import { z } from "zod";
import { decodeKey } from "./crypto";

export const shopEnvSchema = z.object({
  TIKTOK_SHOP_APP_KEY: z.string().optional(),
  TIKTOK_SHOP_APP_SECRET: z.string().optional(),
  TIKTOK_SHOP_SERVICE_ID: z.string().optional(),
  TIKTOK_SHOP_MARKET: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.enum(["US", "ROW"]).optional(),
  ),
  TIKTOK_SHOP_REDIRECT_URI: z.string().optional(),
  TIKTOK_SHOP_TOKEN_ENCRYPTION_KEY: z.string().optional(),
});
export type ShopEnv = z.infer<typeof shopEnvSchema>;
export type ShopConfig = {
  appKey: string;
  appSecret: string;
  serviceId: string;
  market: "US" | "ROW";
  redirectUri: URL;
  encryptionKey: string;
};

export function getShopConfig(env: ShopEnv): ShopConfig | null {
  try {
    const {
      TIKTOK_SHOP_APP_KEY: appKey,
      TIKTOK_SHOP_APP_SECRET: appSecret,
      TIKTOK_SHOP_SERVICE_ID: serviceId,
      TIKTOK_SHOP_MARKET: market,
      TIKTOK_SHOP_REDIRECT_URI: redirect,
      TIKTOK_SHOP_TOKEN_ENCRYPTION_KEY: encryptionKey,
    } = env;
    if (
      !appKey ||
      !appSecret ||
      !serviceId ||
      !redirect ||
      !encryptionKey ||
      (market !== "US" && market !== "ROW")
    )
      return null;
    const redirectUri = new URL(redirect);
    if (
      redirectUri.protocol !== "https:" ||
      redirectUri.pathname !== "/tiktok/callback" ||
      redirectUri.search ||
      redirectUri.hash ||
      redirectUri.username ||
      redirectUri.password
    )
      return null;
    decodeKey(encryptionKey);
    return { appKey, appSecret, serviceId, market, redirectUri, encryptionKey };
  } catch {
    return null;
  }
}

export function authorizationUrl(config: ShopConfig, state: string): string {
  const url = new URL(
    config.market === "US"
      ? "https://services.us.tiktokshop.com/open/authorize"
      : "https://services.tiktokshop.com/open/authorize",
  );
  url.searchParams.set("service_id", config.serviceId);
  url.searchParams.set("state", state);
  // TikTok uses the Redirect URL registered in Partner Center, not a browser-supplied URL.
  return url.href;
}

export const sellerTokenSchema = z.object({
  access_token: z.string().min(1).max(16384),
  refresh_token: z.string().min(1).max(16384),
  access_token_expire_in: z.number().int().positive(),
  refresh_token_expire_in: z.number().int().positive(),
  open_id: z.string().min(1).max(512),
  user_type: z.literal(0),
  granted_scopes: z.array(z.string()).optional(),
});
export type SellerTokens = z.infer<typeof sellerTokenSchema>;
export type TokenFetcher = (input: URL, init: RequestInit) => Promise<Response>;
export type TokenFailureDiagnostic = {
  phase:
    | "unknown"
    | "network_or_redirect"
    | "http"
    | "empty_body"
    | "response_read"
    | "response_size"
    | "response_json"
    | "business"
    | "token_shape"
    | "token_expired"
    | "timeout";
  httpStatus?: number;
  businessCode?: number;
};
export class TokenExchangeError extends Error {
  readonly diagnostic: TokenFailureDiagnostic;
  constructor(
    public readonly reason: "token_failed" | "token_timeout" | "invalid_token",
    diagnostic: TokenFailureDiagnostic = { phase: "unknown" },
  ) {
    super(reason);
    // Copy only controlled phase and bounded numbers, never upstream messages/URLs.
    this.diagnostic = {
      phase: diagnostic.phase,
      ...(Number.isInteger(diagnostic.httpStatus) &&
      diagnostic.httpStatus! >= 100 &&
      diagnostic.httpStatus! <= 599
        ? { httpStatus: diagnostic.httpStatus }
        : {}),
      ...(Number.isSafeInteger(diagnostic.businessCode) &&
      diagnostic.businessCode! >= 0 &&
      diagnostic.businessCode! <= 999999999
        ? { businessCode: diagnostic.businessCode }
        : {}),
    };
  }
}

export async function exchangeCode(
  config: ShopConfig,
  code: string,
  fetcher: TokenFetcher = fetch,
): Promise<SellerTokens> {
  const url = new URL("https://auth.tiktok-shops.com/api/v2/token/get");
  url.search = new URLSearchParams({
    app_key: config.appKey,
    app_secret: config.appSecret,
    auth_code: code,
    grant_type: "authorized_code",
  }).toString();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  let phase: TokenFailureDiagnostic["phase"] = "network_or_redirect";
  let httpStatus: number | undefined;
  try {
    const response = await fetcher(url, {
      method: "GET",
      signal: controller.signal,
      // The deployed Worker rejects "error". Inspect redirects ourselves so
      // credentials can never be forwarded to a Location supplied upstream.
      redirect: "manual",
      headers: { Accept: "application/json" },
    });
    httpStatus = response.status;
    if (httpStatus >= 300 && httpStatus < 400) {
      await response.body?.cancel().catch(() => {});
      throw new TokenExchangeError("token_failed", {
        phase: "http",
        httpStatus,
      });
    }
    if (!response.body)
      throw new TokenExchangeError("token_failed", {
        phase: response.ok ? "empty_body" : "http",
        httpStatus,
      });
    // Bound response size; never log request URLs or upstream error bodies (contain secrets).
    const reader = response.body.getReader();
    phase = "response_read";
    let size = 0;
    const chunks: Uint8Array[] = [];
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 65536) {
        await reader.cancel();
        throw new TokenExchangeError("invalid_token", {
          phase: "response_size",
          httpStatus,
        });
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    let body: unknown;
    phase = "response_json";
    try {
      body = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new TokenExchangeError("token_failed", {
        phase: response.ok ? "response_json" : "http",
        httpStatus,
      });
    }
    const envelope = z
      .object({ code: z.number().int().safe(), data: z.unknown().optional() })
      .safeParse(body);
    if (!response.ok)
      throw new TokenExchangeError("token_failed", {
        phase: "http",
        httpStatus,
        businessCode: envelope.success ? envelope.data.code : undefined,
      });
    if (!envelope.success)
      throw new TokenExchangeError("invalid_token", {
        phase: "token_shape",
        httpStatus,
      });
    if (envelope.data.code !== 0)
      throw new TokenExchangeError("token_failed", {
        phase: "business",
        httpStatus,
        businessCode: envelope.data.code,
      });
    const parsed = sellerTokenSchema.safeParse(envelope.data.data);
    if (!parsed.success)
      throw new TokenExchangeError("invalid_token", {
        phase: "token_shape",
        httpStatus,
      });
    const now = Math.floor(Date.now() / 1000);
    // These fields are absolute Unix timestamps despite the "expire_in" name.
    if (
      parsed.data.access_token_expire_in <= now ||
      parsed.data.refresh_token_expire_in <= now
    )
      throw new TokenExchangeError("invalid_token", {
        phase: "token_expired",
        httpStatus,
      });
    return parsed.data;
  } catch (error) {
    if (controller.signal.aborted)
      throw new TokenExchangeError("token_timeout", {
        phase: "timeout",
        httpStatus,
      });
    if (error instanceof TokenExchangeError) throw error;
    throw new TokenExchangeError("token_failed", { phase, httpStatus });
  } finally {
    clearTimeout(timeout);
  }
}
