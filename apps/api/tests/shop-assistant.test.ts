import { PGlite } from "@electric-sql/pglite";
import { schema } from "@repo/db";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { Env } from "../lib/env";
import { decryptTokens, encryptTokens } from "../lib/shop-assistant/crypto";
import { createShopRepository } from "../lib/shop-assistant/repository";
import {
  authorizationUrl,
  exchangeCode,
  getShopConfig,
  TokenExchangeError,
  shopEnvSchema,
  type TokenFailureDiagnostic,
} from "../lib/shop-assistant/tiktok";
import { createShopAssistantRouter } from "../routers/shop-assistant";

const origin = "https://dabang.dev";
const env: Env = {
  ENVIRONMENT: "development",
  APP_NAME: "test",
  APP_ORIGIN: origin,
  DATABASE_URL: "postgresql://test:test@localhost/test",
  BETTER_AUTH_SECRET: "x".repeat(32),
  GOOGLE_CLIENT_ID: "test",
  GOOGLE_CLIENT_SECRET: "test",
  OPENAI_API_KEY: "test",
  RESEND_API_KEY: "test",
  RESEND_EMAIL_FROM: "test@example.com",
  TIKTOK_SHOP_APP_KEY: "test-app-key",
  TIKTOK_SHOP_APP_SECRET: "test-app-secret",
  TIKTOK_SHOP_SERVICE_ID: "test-service",
  TIKTOK_SHOP_MARKET: "ROW",
  TIKTOK_SHOP_REDIRECT_URI: `${origin}/tiktok/callback`,
  TIKTOK_SHOP_TOKEN_ENCRYPTION_KEY: btoa("k".repeat(32)),
};
const tokens = () => ({
  access_token: "unit-test-access",
  refresh_token: "unit-test-refresh",
  open_id: "unit-test-seller",
  user_type: 0,
  granted_scopes: ["seller.authorization.info"],
  access_token_expire_in: Math.floor(Date.now() / 1000) + 604800,
  refresh_token_expire_in: Math.floor(Date.now() / 1000) + 2592000,
});

const pg = new PGlite();
const db = drizzle(pg, { schema, casing: "snake_case" });
// Repository only uses common PostgreSQL query builders, tested against an actual engine.
const repo = createShopRepository(db);
const fetcher = vi.fn<typeof fetch>();
let loggedInUser: string | null = "user-a";
const router = createShopAssistantRouter({
  userId: async () => loggedInUser,
  repository: () => repo,
  fetcher,
});
async function start(config = env, requestOrigin = origin) {
  const response = await router.request(
    `${origin}/api/shop-assistant/tiktok/start`,
    {
      method: "POST",
      headers: { Origin: requestOrigin },
    },
    config,
  );
  const location = response.headers.get("Location")!;
  const cookie = response.headers.get("Set-Cookie")?.split(";")[0] ?? "";
  return {
    response,
    location,
    cookie,
    state: new URL(location, origin).searchParams.get("state"),
  };
}
function callback(
  state: string | null,
  cookie: string,
  query = "code=test-code",
) {
  return router.request(
    `${origin}/tiktok/callback?state=${state}&${query}`,
    { headers: { Cookie: cookie } },
    env,
  );
}
function expectError(
  response: Response,
  reason: string,
  diagnostic?: TokenFailureDiagnostic,
) {
  const params = new URLSearchParams({ oauth_error: reason });
  if (diagnostic) {
    params.set("oauth_phase", diagnostic.phase);
    if (diagnostic.httpStatus !== undefined)
      params.set("oauth_http", String(diagnostic.httpStatus));
    if (diagnostic.businessCode !== undefined)
      params.set("oauth_code", String(diagnostic.businessCode));
  }
  expect(response.status).toBe(303);
  expect(response.headers.get("Location")).toBe(
    `/shop-assistant?${params}#authorization`,
  );
  expect(response.headers.get("Cache-Control")).toContain("no-store");
  expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
}

beforeAll(async () => {
  const migrationsFolder = `${import.meta.dirname}/../../../db/migrations`;
  // Run the real migration chain and verify rerunning is safe.
  await migrate(db, { migrationsFolder });
  await migrate(db, { migrationsFolder });
  await pg.exec(
    `INSERT INTO "user" (id, name, email) VALUES ('user-a', 'A', 'a@example.com'), ('user-b', 'B', 'b@example.com');`,
  );
});

beforeEach(async () => {
  loggedInUser = "user-a";
  fetcher.mockReset();
  fetcher.mockImplementation(async () =>
    Response.json({ code: 0, data: tokens() }),
  );
  await pg.exec("TRUNCATE shop_connection, shop_oauth_state CASCADE");
});
afterAll(async () => {
  await pg.close();
});

describe("Shop Assistant OAuth HTTP flow with PostgreSQL storage", () => {
  it("keeps the optional integration disabled without credentials", async () => {
    const disabled = { ...env, TIKTOK_SHOP_APP_SECRET: undefined };
    expectError((await start(disabled)).response, "not_configured");
    const response = await router.request(
      `${origin}/api/shop-assistant/status`,
      {},
      disabled,
    );
    expect(await response.json()).toMatchObject({
      configured: false,
      connected: false,
    });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("requires a local session and rejects cross-site initiation", async () => {
    expectError(
      (await start(env, "https://attacker.example")).response,
      "invalid_origin",
    );
    loggedInUser = null;
    expectError((await start()).response, "login_required");
    expect(
      (await pg.query("SELECT * FROM shop_oauth_state")).rows,
    ).toHaveLength(0);
  });
  it("uses the official seller URL and a secure browser-bound cookie", async () => {
    const flow = await start();
    const url = new URL(flow.location);
    expect(url.origin + url.pathname).toBe(
      "https://services.tiktokshop.com/open/authorize",
    );
    expect(url.searchParams.get("service_id")).toBe("test-service");
    expect(flow.state).toMatch(/^[\w-]{43}$/);
    expect(flow.response.headers.get("Set-Cookie")).toMatch(/HttpOnly/);
    expect(flow.response.headers.get("Set-Cookie")).toMatch(/Secure/);
    expect(flow.response.headers.get("Set-Cookie")).toMatch(/SameSite=Lax/);
    const rows = await pg.query("SELECT * FROM shop_oauth_state");
    expect(JSON.stringify(rows)).not.toContain(flow.state);
    expect(flow.location).not.toContain("secret");
  });
  it("exchanges only once, encrypts both tokens and verifies persisted status", async () => {
    const flow = await start();
    const response = await callback(flow.state, flow.cookie);
    expect(response.headers.get("Location")).toBe(
      "/shop-assistant#authorization",
    );
    expect(response.headers.get("Set-Cookie")).toContain("Max-Age=0");
    const requestUrl = new URL(String(fetcher.mock.calls[0][0]));
    expect(requestUrl.origin + requestUrl.pathname).toBe(
      "https://auth.tiktok-shops.com/api/v2/token/get",
    );
    expect(Object.fromEntries(requestUrl.searchParams)).toEqual({
      app_key: "test-app-key",
      app_secret: "test-app-secret",
      auth_code: "test-code",
      grant_type: "authorized_code",
    });
    expect(fetcher.mock.calls[0][1]?.redirect).toBe("manual");
    const connection = (await db.select().from(schema.shopConnection))[0];
    expect(connection.encryptedTokens).toMatch(/^v1\./);
    expect(connection.encryptedTokens).not.toContain("unit-test");
    expect(
      await decryptTokens(
        connection.encryptedTokens,
        env.TIKTOK_SHOP_TOKEN_ENCRYPTION_KEY!,
        JSON.stringify(["user-a", "unit-test-seller"]),
      ),
    ).toMatchObject({
      access_token: "unit-test-access",
      refresh_token: "unit-test-refresh",
    });
    const status = await router.request(
      `${origin}/api/shop-assistant/status`,
      {},
      env,
    );
    expect(await status.json()).toMatchObject({
      connected: true,
      accessExpired: false,
      modules: { customerService: "implemented" },
    });
    expectError(await callback(flow.state, flow.cookie), "invalid_state");
    expect(fetcher).toHaveBeenCalledTimes(1);
    loggedInUser = "user-b";
    expect(
      await (
        await router.request(`${origin}/api/shop-assistant/status`, {}, env)
      ).json(),
    ).toMatchObject({ connected: false });
  });
  it("rejects missing, forged, duplicated, expired and wrong-browser state", async () => {
    const flow = await start();
    expectError(await callback(flow.state, ""), "invalid_state");
    expectError(await callback("a".repeat(43), flow.cookie), "invalid_state");
    expectError(
      await callback(flow.state, "__Secure-shop-oauth=" + "b".repeat(43)),
      "invalid_state",
    );
    expectError(
      await callback(flow.state, flow.cookie, `code=x&state=${flow.state}`),
      "invalid_state",
    );
    await pg.exec(
      "UPDATE shop_oauth_state SET expires_at = now() - interval '1 minute'",
    );
    expectError(await callback(flow.state, flow.cookie), "invalid_state");
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("binds state to the initiating user even in the same browser", async () => {
    const flow = await start();
    loggedInUser = "user-b";
    expectError(await callback(flow.state, flow.cookie), "invalid_state");
    expect(fetcher).not.toHaveBeenCalled();
  });
  it.each([
    ["error=access_denied&error_description=untrusted-html", "denied"],
    ["", "missing_code"],
    ["code=x&code=y", "missing_code"],
    ["code=x&app_key=other-app", "invalid_callback"],
  ])(
    "handles callback failure %s without exchanging",
    async (query, reason) => {
      const flow = await start();
      const response = await callback(flow.state, flow.cookie, query);
      expectError(response, reason);
      expect(fetcher).not.toHaveBeenCalled();
      expectError(await callback(flow.state, flow.cookie), "invalid_state");
    },
  );
  it.each([
    "http",
    "business",
    "malformed",
    "creator",
    "expired",
    "network",
    "oversized",
  ])("rejects %s token responses without saving", async (kind) => {
    fetcher.mockImplementation(async () => {
      if (kind === "network") throw new Error("sensitive-upstream-url");
      if (kind === "http")
        return new Response("sensitive error", { status: 500 });
      if (kind === "business")
        return Response.json({ code: 105001, message: "sensitive-upstream" });
      if (kind === "malformed") return new Response("not json");
      if (kind === "oversized") return new Response("x".repeat(65537));
      return Response.json({
        code: 0,
        data: {
          ...tokens(),
          ...(kind === "creator"
            ? { user_type: 1 }
            : { access_token_expire_in: 1 }),
        },
      });
    });
    const flow = await start();
    const response = await callback(flow.state, flow.cookie);
    expect(response.headers.get("Location")).toMatch(
      /oauth_error=(token_failed|invalid_token)/,
    );
    expect(await db.select().from(schema.shopConnection)).toHaveLength(0);
    expect(await response.text()).not.toContain("sensitive");
  });
  it("handles an upstream timeout without leaking the request", async () => {
    const flow = await start();
    let markStarted: () => void = () => {};
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    fetcher.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new Error("timeout")),
          );
          markStarted();
        }),
    );
    vi.useFakeTimers();
    try {
      const pending = callback(flow.state, flow.cookie);
      await started;
      await vi.advanceTimersByTimeAsync(10001);
      expectError(await pending, "token_timeout", { phase: "timeout" });
    } finally {
      vi.useRealTimers();
    }
  });
  it("does not claim success when storage fails", async () => {
    const brokenRouter = createShopAssistantRouter({
      userId: async () => "user-a",
      repository: () => ({
        ...repo,
        saveConnection: async () => {
          throw new Error("db-secret");
        },
      }),
      fetcher,
    });
    const flow = await start();
    const response = await brokenRouter.request(
      `${origin}/tiktok/callback?state=${flow.state}&code=x`,
      { headers: { Cookie: flow.cookie } },
      env,
    );
    expectError(response, "storage_failed");
    expect(await db.select().from(schema.shopConnection)).toHaveLength(0);
  });
  it.each([302, 307])(
    "rejects HTTP %s redirects without forwarding credentials or saving a connection",
    async (status) => {
      fetcher.mockResolvedValue(
        new Response("private-upstream-body", {
          status,
          headers: { Location: "https://attacker.example/private" },
        }),
      );
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const flow = await start();
        const response = await callback(flow.state, flow.cookie);
        expectError(response, "token_failed", {
          phase: "http",
          httpStatus: status,
        });
        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(fetcher.mock.calls[0][1]?.redirect).toBe("manual");
        expect(await db.select().from(schema.shopConnection)).toHaveLength(0);
        const output = JSON.stringify([
          response.headers.get("Location"),
          warn.mock.calls,
        ]);
        for (const secret of [
          "private",
          "test-app-secret",
          "test-code",
          "attacker.example",
        ])
          expect(output).not.toContain(secret);
        expect(warn).toHaveBeenCalledWith(
          "[shop-oauth] token_exchange_failed",
          { phase: "http", httpStatus: status },
        );
        expectError(await callback(flow.state, flow.cookie), "invalid_state");
        expect(fetcher).toHaveBeenCalledTimes(1);
      } finally {
        warn.mockRestore();
      }
    },
  );
  it("consumes a state atomically across concurrent callbacks", async () => {
    const flow = await start();
    const responses = await Promise.all([
      callback(flow.state, flow.cookie),
      callback(flow.state, flow.cookie),
    ]);
    expect(
      responses.filter(
        (r) => r.headers.get("Location") === "/shop-assistant#authorization",
      ),
    ).toHaveLength(1);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("refreshes the saved connection without duplicating a seller", async () => {
    const first = await start();
    await callback(first.state, first.cookie);
    const second = await start();
    await callback(second.state, second.cookie);
    expect(await db.select().from(schema.shopConnection)).toHaveLength(1);
  });
  it("reports expired access tokens", async () => {
    const flow = await start();
    await callback(flow.state, flow.cookie);
    await pg.exec(
      "UPDATE shop_connection SET access_expires_at = now() - interval '1 minute'",
    );
    expect(await repo.connectionStatus("user-a")).toEqual({
      connected: true,
      accessExpired: true,
    });
  });
});

describe("server encryption and configuration", () => {
  it("can exchange in the deployed Worker runtime that rejects redirect error mode", async () => {
    const workerFetch = vi.fn(async (_url: URL, init: RequestInit) => {
      if (init.redirect === "error")
        throw new TypeError(
          'Invalid redirect value, must be one of "follow" or "manual"',
        );
      return Response.json({ code: 0, data: tokens() });
    });
    await expect(
      exchangeCode(getShopConfig(env)!, "test-code", workerFetch),
    ).resolves.toMatchObject({ open_id: "unit-test-seller" });
    expect(workerFetch).toHaveBeenCalledTimes(1);
    expect(workerFetch.mock.calls[0][1].redirect).toBe("manual");
  });
  it.each([
    {
      response: () => new Response("private upstream body", { status: 403 }),
      diagnostic: { phase: "http", httpStatus: 403 },
    },
    {
      response: () =>
        Response.json({ code: 98001004, message: "private upstream body" }),
      diagnostic: {
        phase: "business",
        httpStatus: 200,
        businessCode: 98001004,
      },
    },
    {
      response: () => new Response("private upstream body"),
      diagnostic: { phase: "response_json", httpStatus: 200 },
    },
    {
      response: () => {
        throw new Error("private request URL with credentials");
      },
      diagnostic: { phase: "network_or_redirect" },
    },
  ])(
    "preserves safe failure details $diagnostic.phase without upstream secrets",
    async ({ response, diagnostic }) => {
      const error = await exchangeCode(
        getShopConfig(env)!,
        "private-auth-code",
        async () => response(),
      ).catch((error) => error);
      expect(error).toBeInstanceOf(TokenExchangeError);
      expect(error.diagnostic).toEqual(diagnostic);
      expect(JSON.stringify(error)).not.toContain("private");
      expect(String(error)).not.toContain("private");
    },
  );
  it("accepts empty optional configuration without breaking the existing API", () => {
    expect(
      shopEnvSchema.parse({ TIKTOK_SHOP_MARKET: "" }).TIKTOK_SHOP_MARKET,
    ).toBeUndefined();
  });
  it("uses authenticated encryption with distinct random IVs and owner binding", async () => {
    const key = env.TIKTOK_SHOP_TOKEN_ENCRYPTION_KEY!;
    const one = await encryptTokens(tokens(), key, "owner");
    const two = await encryptTokens(tokens(), key, "owner");
    expect(one).not.toBe(two);
    await expect(decryptTokens(one, key, "wrong-owner")).rejects.toThrow();
    await expect(
      decryptTokens(one, btoa("z".repeat(32)), "owner"),
    ).rejects.toThrow();
  });
  it("requires HTTPS, fixed callback path, valid encryption key and a market", () => {
    expect(
      getShopConfig({
        ...env,
        TIKTOK_SHOP_REDIRECT_URI: "http://localhost/tiktok/callback",
      }),
    ).toBeNull();
    expect(
      getShopConfig({ ...env, TIKTOK_SHOP_REDIRECT_URI: `${origin}/other` }),
    ).toBeNull();
    expect(
      getShopConfig({ ...env, TIKTOK_SHOP_TOKEN_ENCRYPTION_KEY: "bad" }),
    ).toBeNull();
    expect(getShopConfig({ ...env, TIKTOK_SHOP_MARKET: undefined })).toBeNull();
    const config = getShopConfig({ ...env, TIKTOK_SHOP_MARKET: "US" })!;
    expect(authorizationUrl(config, "state")).toBe(
      "https://services.us.tiktokshop.com/open/authorize?service_id=test-service&state=state",
    );
  });
  it("uses bounded absolute expiry timestamps instead of adding durations", async () => {
    const t = await exchangeCode(getShopConfig(env)!, "x", fetcher);
    expect(t.access_token_expire_in).toBeLessThan(
      Math.floor(Date.now() / 1000) + 604810,
    );
    await expect(
      exchangeCode(getShopConfig(env)!, "x", async () =>
        Response.json({ code: 0, data: {} }),
      ),
    ).rejects.toBeInstanceOf(TokenExchangeError);
  });
});
