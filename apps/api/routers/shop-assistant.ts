import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AppContext } from "../lib/context";
import {
  encryptTokens,
  hashNonce,
  randomNonce,
} from "../lib/shop-assistant/crypto";
import { moduleStatus } from "../lib/shop-assistant/modules";
import {
  createShopRepository,
  type ShopRepository,
} from "../lib/shop-assistant/repository";
import {
  authorizationUrl,
  exchangeCode,
  getShopConfig,
  TokenExchangeError,
  type TokenFetcher,
  type TokenFailureDiagnostic,
} from "../lib/shop-assistant/tiktok";

const cookieName = "__Secure-shop-oauth";
const cookieOptions = {
  path: "/tiktok/callback",
  secure: true,
  httpOnly: true,
  sameSite: "Lax" as const,
};
const noncePattern = /^[A-Za-z0-9_-]{43}$/;
type Dependencies = {
  userId(c: Context<AppContext>): Promise<string | null>;
  repository(c: Context<AppContext>): ShopRepository;
  fetcher?: TokenFetcher;
};

const defaults: Dependencies = {
  async userId(c) {
    const auth = c.get("auth");
    if (!auth) return null;
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    return session?.user.id ?? null;
  },
  repository: (c) => createShopRepository(c.get("dbDirect")),
};

export function createShopAssistantRouter(deps: Dependencies = defaults) {
  const app = new Hono<AppContext>();
  app.onError((_error, c) => {
    deleteCookie(c, cookieName, cookieOptions);
    return c.redirect(
      "/shop-assistant?oauth_error=service_unavailable#authorization",
      303,
    );
  });
  // Callback query values and upstream errors must never reach application logs.
  app.use("*", async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    c.header("Referrer-Policy", "no-referrer");
    c.header("X-Content-Type-Options", "nosniff");
    try {
      await next();
    } catch {
      deleteCookie(c, cookieName, cookieOptions);
      return c.redirect(
        "/shop-assistant?oauth_error=service_unavailable#authorization",
        303,
      );
    }
  });
  const fail = (
    c: Context<AppContext>,
    reason: string,
    diagnostic?: TokenFailureDiagnostic,
  ) => {
    const params = new URLSearchParams({ oauth_error: reason });
    if (diagnostic) {
      params.set("oauth_phase", diagnostic.phase);
      if (diagnostic.httpStatus !== undefined)
        params.set("oauth_http", String(diagnostic.httpStatus));
      if (diagnostic.businessCode !== undefined)
        params.set("oauth_code", String(diagnostic.businessCode));
    }
    return c.redirect(`/shop-assistant?${params}#authorization`, 303);
  };

  app.get("/api/shop-assistant/status", async (c) => {
    const config = getShopConfig(c.env);
    if (!config)
      return c.json({
        configured: false,
        authenticated: false,
        connected: false,
        accessExpired: false,
        modules: moduleStatus(c.env),
      });
    try {
      const userId = await deps.userId(c);
      const status = userId
        ? await deps.repository(c).connectionStatus(userId)
        : { connected: false, accessExpired: false };
      return c.json({
        configured: true,
        authenticated: !!userId,
        ...status,
        modules: moduleStatus(c.env),
      });
    } catch {
      return c.json({ error: "service_unavailable" }, 503);
    }
  });

  app.post("/api/shop-assistant/tiktok/start", async (c) => {
    const config = getShopConfig(c.env);
    if (!config) return fail(c, "not_configured");
    // A top-level form POST is an explicit user action. Reject cross-site initiation.
    if (
      c.req.header("Origin") !== config.redirectUri.origin ||
      new URL(c.req.url).origin !== config.redirectUri.origin
    )
      return fail(c, "invalid_origin");
    const userId = await deps.userId(c);
    if (!userId) return fail(c, "login_required");
    const state = randomNonce();
    const browser = randomNonce();
    await deps.repository(c).createState({
      stateHash: await hashNonce(state),
      browserHash: await hashNonce(browser),
      userId,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });
    setCookie(c, cookieName, browser, { ...cookieOptions, maxAge: 600 });
    return c.redirect(authorizationUrl(config, state), 303);
  });

  app.get("/tiktok/callback", async (c) => {
    const browser = getCookie(c, cookieName);
    deleteCookie(c, cookieName, cookieOptions);
    const config = getShopConfig(c.env);
    if (!config) return fail(c, "not_configured");
    const url = new URL(c.req.url);
    if (url.origin !== config.redirectUri.origin)
      return fail(c, "invalid_origin");
    const state = url.searchParams.get("state");
    if (
      !state ||
      !browser ||
      !noncePattern.test(state) ||
      !noncePattern.test(browser) ||
      url.searchParams.getAll("state").length !== 1
    )
      return fail(c, "invalid_state");
    const userId = await deps.userId(c);
    if (!userId) return fail(c, "login_required");
    const repo = deps.repository(c);
    if (
      !(await repo.consumeState(
        await hashNonce(state),
        await hashNonce(browser),
        userId,
        new Date(),
      ))
    )
      return fail(c, "invalid_state");
    if (url.searchParams.has("error") || url.searchParams.has("error_code"))
      return fail(c, "denied");
    const code = url.searchParams.get("code");
    if (
      !code ||
      code.length > 2048 ||
      url.searchParams.getAll("code").length !== 1
    )
      return fail(c, "missing_code");
    const appKey = url.searchParams.get("app_key");
    if (
      (appKey && appKey !== config.appKey) ||
      url.searchParams.getAll("app_key").length > 1
    )
      return fail(c, "invalid_callback");
    try {
      const tokens = await exchangeCode(config, code, deps.fetcher);
      const encryptedTokens = await encryptTokens(
        tokens,
        config.encryptionKey,
        JSON.stringify([userId, tokens.open_id]),
      );
      await repo.saveConnection({
        userId,
        sellerOpenId: tokens.open_id,
        encryptedTokens,
        accessExpiresAt: new Date(tokens.access_token_expire_in * 1000),
        refreshExpiresAt: new Date(tokens.refresh_token_expire_in * 1000),
      });
    } catch (error) {
      if (error instanceof TokenExchangeError)
        console.warn("[shop-oauth] token_exchange_failed", error.diagnostic);
      return fail(
        c,
        error instanceof TokenExchangeError ? error.reason : "storage_failed",
        error instanceof TokenExchangeError ? error.diagnostic : undefined,
      );
    }
    // No success flag in the URL: the page confirms persisted state via authenticated status.
    return c.redirect("/shop-assistant#authorization", 303);
  });

  return app;
}

export const shopAssistantRouter = createShopAssistantRouter();
