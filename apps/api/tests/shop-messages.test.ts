import { Hono } from "hono";
import type { AppContext } from "../lib/context";
import { PGlite } from "@electric-sql/pglite";
import { schema } from "@repo/db";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import {
  beforeAll,
  beforeEach,
  afterAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createHmac } from "node:crypto";
import { createShopMessagesRouter } from "../routers/shop-messages";
import { createMessagingRepository } from "../lib/shop-assistant/messaging-repository";
import { encryptTokens, decryptTokens } from "../lib/shop-assistant/crypto";
import { getShopConfig, type ShopConfig } from "../lib/shop-assistant/tiktok";
import { readBounded } from "../lib/shop-assistant/http";
import { signRequest } from "../lib/shop-assistant/client";
import { receiveWebhook, verifyWebhook } from "../lib/shop-assistant/webhook";
import { dispatchNotifications } from "../lib/shop-assistant/notifications";
import { createMessagingService } from "../lib/shop-assistant/service";
import type { Env } from "../lib/env";
const env: Env = {
  ENVIRONMENT: "development",
  APP_NAME: "test",
  APP_ORIGIN: "https://dabang.dev",
  DATABASE_URL: "postgresql://local/test",
  BETTER_AUTH_SECRET: "x".repeat(32),
  GOOGLE_CLIENT_ID: "test",
  GOOGLE_CLIENT_SECRET: "test",
  OPENAI_API_KEY: "test",
  RESEND_API_KEY: "test",
  RESEND_EMAIL_FROM: "a@example.com",
  TIKTOK_SHOP_APP_KEY: "key",
  TIKTOK_SHOP_APP_SECRET: "secret",
  TIKTOK_SHOP_SERVICE_ID: "service",
  TIKTOK_SHOP_MARKET: "ROW",
  TIKTOK_SHOP_REDIRECT_URI: "https://dabang.dev/tiktok/callback",
  TIKTOK_SHOP_TOKEN_ENCRYPTION_KEY: btoa("k".repeat(32)),
  TIKTOK_SHOP_WEBHOOK_ENABLED: "true",
  FEISHU_APP_ID: "cli_test",
  FEISHU_APP_SECRET: "private-feishu-secret",
  FEISHU_CHAT_ID: "oc_test",
  FEISHU_NOTIFICATION_OWNER_USER_ID: "user-a",
  FEISHU_NOTIFICATION_MERGE_SECONDS: "0",
};
const config = getShopConfig(env)!;
const pg = new PGlite();
const db = drizzle(pg, { schema, casing: "snake_case" });
const repo = createMessagingRepository(db);
let userId: string | null = "user-a";
const fetcher = vi.fn(
  async (url: URL, init: RequestInit): Promise<Response> => {
    expect(init.redirect).toBe("manual");
    if (url.pathname === "/open-apis/auth/v3/tenant_access_token/internal")
      return Response.json({
        code: 0,
        tenant_access_token: "private-feishu-token",
        expire: 7200,
      });
    if (url.pathname === "/open-apis/im/v1/messages")
      return Response.json({ code: 0, data: { message_id: "feishu-msg" } });
    if (url.pathname === "/api/v2/token/refresh")
      return Response.json({ code: 0, data: tokens() });
    const message = {
      id: "msg1",
      type: "TEXT",
      content: JSON.stringify({
        content: "private-buyer-message<script>alert(1)</script>",
      }),
      create_time: Math.floor(Date.now() / 1000),
      is_visible: true,
      sender: { role: "BUYER" },
    };
    if (url.pathname === "/authorization/202309/shops")
      return Response.json({
        code: 0,
        data: {
          shops: [
            {
              id: "shop1",
              name: "Shop one",
              region: "MY",
              cipher: "private-shop-cipher",
            },
          ],
        },
      });
    if (url.pathname.endsWith("/messages"))
      return Response.json({
        code: 0,
        data: {
          messages: [message, { ...message, id: "msg2", is_visible: false }],
          next_page_token: "next-messages",
        },
      });
    if (url.pathname.endsWith("/conversations"))
      return Response.json({
        code: 0,
        data: {
          conversations: [
            {
              id: "conv1",
              unread_count: 1,
              can_send_message: true,
              create_time: Math.floor(Date.now() / 1000),
              latest_message: message,
            },
          ],
          next_page_token: "next-conversations",
        },
      });
    if (url.pathname.endsWith("/webhooks"))
      return Response.json({
        code: 0,
        data: {
          webhooks: [
            {
              event_type: "NEW_MESSAGE",
              address: "https://dabang.dev/api/shop-assistant/webhooks/tiktok",
            },
          ],
        },
      });
    throw Error("Unexpected test endpoint");
  },
);
const router = createShopMessagesRouter({
  userId: async () => userId,
  repository: () => repo,
  fetcher,
});
function tokens(
  scopes = ["seller.customer_service", "seller.authorization.info"],
) {
  return {
    access_token: "private-access",
    refresh_token: "private-refresh",
    access_token_expire_in: Math.floor(Date.now() / 1000) + 604800,
    refresh_token_expire_in: Math.floor(Date.now() / 1000) + 2592000,
    open_id: "seller1",
    user_type: 0,
    granted_scopes: scopes,
  };
}
async function seed(owner = "user-a", scopes?: string[]) {
  const value = tokens(scopes);
  await db.insert(schema.shopConnection).values({
    userId: owner,
    sellerOpenId: "seller1",
    encryptedTokens: await encryptTokens(
      value,
      config.encryptionKey,
      JSON.stringify([owner, "seller1"]),
    ),
    accessExpiresAt: new Date(value.access_token_expire_in * 1000),
    refreshExpiresAt: new Date(value.refresh_token_expire_in * 1000),
  });
}
const service = () => createMessagingService(repo, config, fetcher);
function event(overrides: Record<string, unknown> = {}) {
  return {
    type: 14,
    tts_notification_id: "notify1",
    shop_id: "shop1",
    timestamp: Math.floor(Date.now() / 1000),
    data: {
      message_id: "msg1",
      conversation_id: "conv1",
      create_time: Math.floor(Date.now() / 1000),
      is_visible: true,
      sender: { role: "BUYER" },
      content: "private-buyer-message",
    },
    ...overrides,
  };
}
function webhook(body: unknown, rawOverride?: string) {
  const raw = rawOverride ?? JSON.stringify(body);
  return new Request("https://dabang.dev/api/shop-assistant/webhooks/tiktok", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Authorization: createHmac("sha256", config.appSecret)
        .update(config.appKey + raw)
        .digest("hex"),
    },
    body: raw,
  });
}
const request = (path: string, init?: RequestInit, bindings = env) =>
  router.request(
    "https://dabang.dev/api/shop-assistant" + path,
    init,
    bindings,
  );
beforeAll(async () => {
  const migrationsFolder = `${import.meta.dirname}/../../../db/migrations`;
  await migrate(db, { migrationsFolder });
  await migrate(db, { migrationsFolder });
  await pg.exec(
    `INSERT INTO "user" (id,name,email) VALUES ('user-a','A','a@example.com'),('user-b','B','b@example.com')`,
  );
});
beforeEach(async () => {
  userId = "user-a";
  fetcher.mockClear();
  await pg.exec(
    "TRUNCATE shop_message_event,shop_mapping,shop_connection CASCADE",
  );
  await seed();
});
afterAll(async () => {
  await pg.close();
});
describe("official request signing", () => {
  it("bounds a slow incoming request body and cancels its stream", async () => {
    vi.useFakeTimers();
    let cancelled = false;
    try {
      const stream = new ReadableStream<Uint8Array>({
        cancel() {
          cancelled = true;
        },
      });
      const pending = readBounded(stream, 262144).catch((error) => error);
      await vi.advanceTimersByTimeAsync(15001);
      expect(await pending).toMatchObject({ reason: "body_timeout" });
      expect(cancelled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("matches the official API HMAC vector", async () => {
    const url = new URL(
      "https://open-api.tiktokglobalshop.com/authorization/202309/shops?app_key=29a39d&timestamp=1623812664&access_token=excluded&sign=excluded",
    );
    expect(await signRequest(url, "e59af819cc")).toBe(
      "b596b73e0cc6de07ac26f036364178ab16b0a907af13d43f0a0cd2345f582dc8",
    );
  });
  it("matches the official webhook raw-body HMAC vector and rejects altered whitespace", async () => {
    const raw =
      '{"type":1,"tts_notification_id":"7380066284010030890","shop_id":"7495540735365777507","timestamp":1718305585,"data":{"is_on_hold_order":true,"order_id":"576653688135258178","order_status":"UNPAID","update_time":1718305585}}';
    const sample = {
      ...config,
      appKey: "abcdef",
      appSecret: "123",
    } as ShopConfig;
    const signature =
      "5dec0f11ec2f6783b8deee53c9ffbf8d024302f7c7e7fa55a35d17629031ac05";
    expect(
      await verifyWebhook(sample, signature, new TextEncoder().encode(raw)),
    ).toBe(true);
    expect(
      await verifyWebhook(
        sample,
        signature,
        new TextEncoder().encode(raw + " "),
      ),
    ).toBe(false);
    expect(
      await verifyWebhook(
        sample,
        "Bearer " + signature,
        new TextEncoder().encode(raw),
      ),
    ).toBe(false);
  });
});
describe("authenticated real API adapters", () => {
  it.each([302, 307])(
    "does not follow HTTP %s redirects containing platform credentials",
    async (status) => {
      const redirect = vi.fn(
        async () =>
          new Response("private body", {
            status,
            headers: { Location: "https://attacker.example/private" },
          }),
      );
      const service = createMessagingService(repo, config, redirect);
      await expect(service.sync("user-a")).rejects.toMatchObject({
        reason: "upstream_redirect",
        httpStatus: status,
      });
      expect(redirect).toHaveBeenCalledTimes(1);
      expect(redirect.mock.calls[0]).toBeDefined();
      expect(await repo.shops("user-a")).toHaveLength(0);
    },
  );

  it("explains missing shop authorization scope before attempting a platform call", async () => {
    await pg.exec("TRUNCATE shop_connection CASCADE");
    await seed("user-a", ["seller.customer_service"]);
    fetcher.mockClear();
    const response = await request("/shops");
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "authorization_scope_missing",
    });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("keeps nested-router webhook failures sanitized and unlogged", async () => {
    const mounted = new Hono<AppContext>().route("/", router);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await mounted.request(
        "https://dabang.dev/api/shop-assistant/webhooks/tiktok",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "private-body",
        },
        env,
      );
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "invalid_signature" });
      expect(log).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it("requires login before API or database operations", async () => {
    userId = null;
    expect((await request("/shops")).status).toBe(401);
    expect((await request("/shops/shop1/conversations")).status).toBe(401);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("persists encrypted ciphers and exposes only owned shop metadata", async () => {
    const synced = await request("/shops/sync", {
      method: "POST",
      headers: { Origin: "https://dabang.dev" },
    });
    expect(synced.status).toBe(200);
    const response = await request("/shops");
    expect(response.status).toBe(200);
    const result = (await response.json()) as {
      shops: unknown[];
      customerServiceGranted: boolean;
      feishuConfigured: boolean;
    };
    expect(result.shops).toEqual([
      { id: "shop1", name: "Shop one", region: "MY" },
    ]);
    expect(result.customerServiceGranted).toBe(true);
    expect(result.feishuConfigured).toBe(true);
    expect(JSON.stringify(result)).not.toContain("private");
    const row = (await repo.shops("user-a"))[0];
    expect(row.encryptedCipher).toMatch(/^v1\./);
    expect(row.encryptedCipher).not.toContain("private");
  });
  it("does not expose another user's shop or contact TikTok", async () => {
    await service().sync("user-a");
    fetcher.mockClear();
    userId = "user-b";
    const response = await request("/shops/shop1/conversations");
    expect(response.status).toBe(404);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("reads paginated messages and hides invisible system messages without marking read", async () => {
    await service().sync("user-a");
    const response = await request(
      "/shops/shop1/conversations/conv1/messages?cursor=opaque",
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      messages: { text: string }[];
      nextCursor: string;
    };
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0].text).toContain("private-buyer-message");
    expect(body.nextCursor).toBe("next-messages");
    const call = fetcher.mock.calls.at(-1)!;
    expect(call[0].searchParams.get("page_size")).toBe("10");
    expect(call[0].searchParams.get("page_token")).toBe("opaque");
    expect(call[1].method).toBe("GET");
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(JSON.stringify(body)).not.toContain("private-access");
  });
  it("rejects missing Customer Service scope without calling customer APIs", async () => {
    await pg.exec("TRUNCATE shop_connection CASCADE");
    await seed("user-a", ["seller.authorization.info"]);
    await service().sync("user-a");
    fetcher.mockClear();
    const response = await request("/shops/shop1/conversations");
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "customer_service_scope_missing",
    });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("requires same-origin action to change subscriptions and confirms the actual platform state", async () => {
    await service().sync("user-a");
    fetcher.mockClear();
    expect(
      (
        await request("/shops/shop1/webhook", {
          method: "POST",
          headers: { Origin: "https://evil.example" },
        })
      ).status,
    ).toBe(403);
    expect(fetcher).not.toHaveBeenCalled();
    const response = await request("/shops/shop1/webhook", {
      method: "POST",
      headers: { Origin: "https://dabang.dev" },
    });
    expect(await response.json()).toEqual({ subscribed: true });
    const call = fetcher.mock.calls.find((c) => c[1].method === "PUT")!;
    expect(JSON.parse(String(call[1].body))).toEqual({
      event_type: "NEW_MESSAGE",
      address: "https://dabang.dev/api/shop-assistant/webhooks/tiktok",
    });
    expect(call[0].searchParams.get("sign")).toBe(
      createHmac("sha256", config.appSecret)
        .update(
          config.appSecret +
            call[0].pathname +
            Array.from(call[0].searchParams)
              .filter(([k]) => k !== "sign")
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([k, v]) => k + v)
              .join("") +
            call[1].body +
            config.appSecret,
        )
        .digest("hex"),
    );
  });
  it("automatically refreshes expiring tokens with encryption and seller binding", async () => {
    const old = tokens();
    old.access_token_expire_in = 1;
    await db.update(schema.shopConnection).set({
      encryptedTokens: await encryptTokens(
        old,
        config.encryptionKey,
        JSON.stringify(["user-a", "seller1"]),
      ),
      accessExpiresAt: new Date(1000),
    });
    await service().sync("user-a");
    expect(
      fetcher.mock.calls.some((c) => c[0].pathname === "/api/v2/token/refresh"),
    ).toBe(true);
    const stored = (await repo.connections("user-a"))[0];
    expect(
      (await decryptTokens(
        stored.encryptedTokens,
        config.encryptionKey,
        JSON.stringify(["user-a", "seller1"]),
      )) as object,
    ).toMatchObject({ access_token: "private-access" });
    expect(stored.refreshLeaseUntil).toBeNull();
  });
  it("does not overwrite a new authorization while refreshing an old token", async () => {
    const row = (await repo.connections("user-a"))[0];
    expect(await repo.claimRefresh(row, new Date())).toBeTruthy();
    await db
      .update(schema.shopConnection)
      .set({ encryptedTokens: "new-authorization" });
    expect(
      await repo.finishRefresh(row, {
        encryptedTokens: "stale-refresh",
        accessExpiresAt: new Date(),
        refreshExpiresAt: new Date(),
      }),
    ).toBe(false);
    expect((await repo.connections("user-a"))[0].encryptedTokens).toBe(
      "new-authorization",
    );
  });
});
describe("verified new-message delivery", () => {
  it("deduplicates a provider notification ID even if its message reference changes", async () => {
    await service().sync("user-a");
    await receiveWebhook(webhook(event()), config, repo);
    const second = event();
    second.data.message_id = "another-message";
    await receiveWebhook(webhook(second), config, repo);
    expect(await db.select().from(schema.shopMessageEvent)).toHaveLength(1);
  });
  it("fails exhausted crash-recovered jobs instead of leaving them pending forever", async () => {
    await service().sync("user-a");
    await receiveWebhook(webhook(event()), config, repo);
    await db
      .update(schema.shopMessageEvent)
      .set({ attempts: 8, leaseUntil: new Date(0) });
    expect(await repo.claimEvents("user-a", new Date())).toHaveLength(0);
    expect((await db.select().from(schema.shopMessageEvent))[0].status).toBe(
      "failed",
    );
  });
  it("does not clear or finish a newer token refresh lease", async () => {
    const row = (await repo.connections("user-a"))[0];
    const held = await repo.claimRefresh(row, new Date());
    expect(held).not.toBeNull();
    await db
      .update(schema.shopConnection)
      .set({ refreshLeaseUntil: new Date(0) });
    const next = await repo.claimRefresh(row, new Date(Date.now() + 1));
    expect(next).not.toBeNull();
    await repo.releaseRefresh(held!);
    expect(
      await repo.finishRefresh(held!, {
        encryptedTokens: "stale",
        accessExpiresAt: new Date(),
        refreshExpiresAt: new Date(),
      }),
    ).toBe(false);
    expect((await repo.connections("user-a"))[0].refreshLeaseUntil).toEqual(
      next!.refreshLeaseUntil,
    );
  });

  it("stores only durable metadata and deduplicates different notifications for the same message", async () => {
    await service().sync("user-a");
    await receiveWebhook(webhook(event()), config, repo);
    await receiveWebhook(
      webhook(event({ tts_notification_id: "notify2" })),
      config,
      repo,
    );
    const rows = await db.select().from(schema.shopMessageEvent);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain("private-buyer-message");
    expect(rows[0].status).toBe("pending");
  });
  it("responds only after the event is persisted, and retries storage errors", async () => {
    await service().sync("user-a");
    const broken = createShopMessagesRouter({
      userId: async () => userId,
      repository: () => ({
        ...repo,
        recordEvents: async () => {
          throw Error("private-db-url");
        },
      }),
    });
    const req = webhook(event());
    const response = await broken.request(req, undefined, env);
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("private");
  });
  it("persists before waking and safely retries a failed durable scheduler", async () => {
    await service().sync("user-a");
    let attempts = 0;
    const wake = async (_c: unknown, owners: string[]) => {
      expect(owners).toEqual(["user-a"]);
      expect(await db.select().from(schema.shopMessageEvent)).toHaveLength(1);
      if (++attempts === 1) throw Error("private-scheduler-failure");
    };
    const hooked = createShopMessagesRouter({
      userId: async () => userId,
      repository: () => repo,
      wake,
    });
    const first = await hooked.request(webhook(event()), undefined, env);
    expect(first.status).toBe(503);
    expect(await first.text()).not.toContain("private");
    const retry = await hooked.request(webhook(event()), undefined, env);
    expect(retry.status).toBe(200);
    expect(attempts).toBe(2);
    expect(await db.select().from(schema.shopMessageEvent)).toHaveLength(1);
  });
  it("rejects production acknowledgement without a durable scheduler", async () => {
    await service().sync("user-a");
    const response = await router.request(webhook(event()), undefined, {
      ...env,
      ENVIRONMENT: "production",
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "scheduler_unavailable" });
    expect(await db.select().from(schema.shopMessageEvent)).toHaveLength(1);
  });
  it.each(["missing", "forged", "tampered"])(
    "rejects %s signatures without persisting",
    async (kind) => {
      await service().sync("user-a");
      const original = webhook(event());
      const headers = new Headers(original.headers);
      if (kind === "missing") headers.delete("Authorization");
      if (kind === "forged") headers.set("Authorization", "a".repeat(64));
      const raw = await original.text();
      const response = await router.request(
        new Request(original.url, {
          method: "POST",
          headers,
          body: raw + (kind === "tampered" ? " " : ""),
        }),
        undefined,
        env,
      );
      expect(response.status).toBe(401);
      expect(await db.select().from(schema.shopMessageEvent)).toHaveLength(0);
    },
  );
  it.each(["SHOP", "ROBOT", "SYSTEM"])("ignores %s messages", async (role) => {
    await service().sync("user-a");
    const body = event();
    body.data.sender.role = role;
    await receiveWebhook(webhook(body), config, repo);
    expect(await db.select().from(schema.shopMessageEvent)).toHaveLength(0);
  });
  it("ignores invisible messages and other event types", async () => {
    await service().sync("user-a");
    const body = event();
    body.data.is_visible = false;
    await receiveWebhook(webhook(body), config, repo);
    await receiveWebhook(webhook(event({ type: 13 })), config, repo);
    expect(await db.select().from(schema.shopMessageEvent)).toHaveLength(0);
  });
  it("rejects stale replay, oversized payloads and missing shop mapping", async () => {
    await expect(
      receiveWebhook(webhook(event({ timestamp: 1 })), config, repo),
    ).rejects.toMatchObject({ reason: "stale_event" });
    await expect(
      receiveWebhook(webhook(event()), config, repo),
    ).rejects.toMatchObject({ reason: "shop_mapping_missing" });
    await expect(
      receiveWebhook(webhook({}, " ".repeat(262145)), config, repo),
    ).rejects.toMatchObject({ reason: "payload_too_large" });
  });
  it("remains disabled without deployment activation", async () => {
    const response = await request(
      "/webhooks/tiktok",
      { method: "POST" },
      { ...env, TIKTOK_SHOP_WEBHOOK_ENABLED: undefined },
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "webhook_disabled" });
  });
  it("sends a redacted application-bot message with stable platform idempotency UUID", async () => {
    await service().sync("user-a");
    await receiveWebhook(webhook(event()), config, repo);
    await dispatchNotifications(repo, config, env, fetcher);
    const sent = fetcher.mock.calls.find(
      (c) => c[0].pathname === "/open-apis/im/v1/messages",
    )!;
    expect(sent[0].searchParams.get("receive_id_type")).toBe("chat_id");
    const body = JSON.parse(String(sent[1].body));
    expect(body.receive_id).toBe("oc_test");
    expect(body.uuid).toMatch(/^[a-f0-9]{32}$/);
    expect(body.content).toContain("shop-assistant/inbox");
    expect(body.content).not.toContain("private");
    expect(body.content).not.toContain("sender");
    expect((await db.select().from(schema.shopMessageEvent))[0].status).toBe(
      "sent",
    );
    fetcher.mockClear();
    await dispatchNotifications(repo, config, env, fetcher);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("does not send another owner's events to the configured Feishu group", async () => {
    await seed("user-b");
    await service().sync("user-b");
    await receiveWebhook(webhook(event()), config, repo);
    fetcher.mockClear();
    await dispatchNotifications(repo, config, env, fetcher);
    expect(fetcher).not.toHaveBeenCalled();
    expect((await db.select().from(schema.shopMessageEvent))[0].status).toBe(
      "pending",
    );
  });
  it("keeps events pending without Feishu credentials", async () => {
    await service().sync("user-a");
    await receiveWebhook(webhook(event()), config, repo);
    fetcher.mockClear();
    expect(
      await dispatchNotifications(
        repo,
        config,
        { TIKTOK_SHOP_WEBHOOK_ENABLED: "true" },
        fetcher,
      ),
    ).toMatchObject({ configured: false });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("leases events across concurrent dispatchers", async () => {
    await service().sync("user-a");
    await receiveWebhook(webhook(event()), config, repo);
    const batches = await Promise.all([
      repo.claimEvents("user-a", new Date()),
      repo.claimEvents("user-a", new Date()),
    ]);
    expect(batches.flat()).toHaveLength(1);
  });
  it("prevents an expired dispatcher from finishing another worker's lease", async () => {
    await service().sync("user-a");
    await receiveWebhook(webhook(event()), config, repo);
    const [old] = await repo.claimEvents("user-a", new Date());
    await db.update(schema.shopMessageEvent).set({ leaseUntil: new Date(0) });
    const [current] = await repo.claimEvents("user-a", new Date());
    await repo.finishEvent(old, "sent");
    expect((await db.select().from(schema.shopMessageEvent))[0].status).toBe(
      "pending",
    );
    await repo.finishEvent(current, "sent");
    expect((await db.select().from(schema.shopMessageEvent))[0].status).toBe(
      "sent",
    );
  });
  it("retries notification failures without claiming success or exposing upstream errors", async () => {
    await service().sync("user-a");
    await receiveWebhook(webhook(event()), config, repo);
    const broken = vi.fn(async (url: URL, init: RequestInit) =>
      url.hostname === "open.feishu.cn"
        ? Response.json({ code: 99991663, msg: "private-feishu-secret" })
        : fetcher(url, init),
    );
    await dispatchNotifications(repo, config, env, broken);
    const row = (await db.select().from(schema.shopMessageEvent))[0];
    expect(row.status).toBe("pending");
    expect(row.sentAt).toBeNull();
    expect(row.attempts).toBe(1);
    expect(row.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    expect(row.lastError).toBe("upstream_rejected");
    expect(JSON.stringify(row)).not.toContain("private");
  });
});

describe("notification cards, privacy preferences and persistent batches", () => {
  it("requires login, ownership and same origin for message preview opt-in", async () => {
    await service().sync("user-a");
    const path = "/shops/shop1/notification-preferences";
    const init = {
      method: "POST",
      headers: {
        Origin: "https://dabang.dev",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ previewEnabled: true }),
    };
    expect(
      (
        await request(path, {
          ...init,
          headers: { ...init.headers, Origin: "https://evil.example" },
        })
      ).status,
    ).toBe(403);
    userId = "user-b";
    expect((await request(path, init)).status).toBe(404);
    userId = null;
    expect((await request(path, init)).status).toBe(401);
    expect((await request("/operations")).status).toBe(401);
    userId = "user-a";
    expect((await request(path, init)).status).toBe(200);
    await service().sync("user-a");
    expect(
      (await repo.shop("user-a", "shop1"))?.notificationPreviewEnabled,
    ).toBe(true);
  });
  it("returns only this owner's actual diagnostics with no encrypted credentials", async () => {
    await service().sync("user-a");
    await receiveWebhook(webhook(event()), config, repo);
    const response = await request("/operations");
    const data = (await response.json()) as {
      recent: unknown[];
      shops: unknown[];
    };
    expect(data.recent).toHaveLength(1);
    expect(data.shops).toHaveLength(1);
    expect(JSON.stringify(data)).not.toContain("private");
    expect(JSON.stringify(data)).not.toContain("encrypted");
    userId = "user-b";
    const other = await request("/operations");
    const otherData = (await other.json()) as {
      recent: unknown[];
      shops: unknown[];
    };
    expect(otherData.recent).toHaveLength(0);
    expect(otherData.shops).toHaveLength(0);
  });
  it("sends a plain-text card without fetching buyer text when previews are disabled", async () => {
    await service().sync("user-a");
    await receiveWebhook(webhook(event()), config, repo);
    fetcher.mockClear();
    await dispatchNotifications(repo, config, env, fetcher);
    expect(
      fetcher.mock.calls.some((c) =>
        c[0].pathname.startsWith("/customer_service/"),
      ),
    ).toBe(false);
    const body = JSON.parse(
      String(
        fetcher.mock.calls.find(
          (c) => c[0].pathname === "/open-apis/im/v1/messages",
        )![1].body,
      ),
    );
    expect(body.msg_type).toBe("interactive");
    const card = JSON.parse(body.content);
    expect(card.elements[0].text.tag).toBe("plain_text");
    expect(card.elements[1].actions[0].url).toContain("conversation=conv1");
  });
  it("finds the triggering message on later pages and redacts contact details", async () => {
    await service().sync("user-a");
    await repo.setPreview("user-a", "shop1", true);
    await receiveWebhook(webhook(event()), config, repo);
    const paged = vi.fn(async (url: URL, init: RequestInit) => {
      if (!url.pathname.startsWith("/customer_service/"))
        return fetcher(url, init);
      const second = url.searchParams.get("page_token") === "older";
      return Response.json({
        code: 0,
        data: {
          messages: [
            {
              id: second ? "msg1" : "unrelated",
              type: "TEXT",
              content: JSON.stringify({
                content: second
                  ? "Contact alice@example.com +60 123456789 https://secret.example <at id=all>Hi</at>"
                  : "WRONG NEWEST MESSAGE",
              }),
              create_time: 1,
              is_visible: true,
              sender: { role: "BUYER" },
            },
          ],
          ...(second ? {} : { next_page_token: "older" }),
        },
      });
    });
    await dispatchNotifications(repo, config, env, paged);
    const body = JSON.parse(
      String(
        fetcher.mock.calls.find(
          (c) => c[0].pathname === "/open-apis/im/v1/messages",
        )![1].body,
      ),
    );
    expect(body.content).toContain("[邮箱]");
    expect(body.content).toContain("[号码]");
    expect(body.content).not.toContain("alice@");
    expect(body.content).not.toContain("secret.example");
    expect(body.content).not.toContain("WRONG NEWEST");
    expect(body.content).not.toContain("private-access");
    expect(JSON.parse(body.content).elements[0].text.tag).toBe("plain_text");
    expect(
      JSON.stringify(await db.select().from(schema.shopMessageEvent)),
    ).not.toContain("Contact");
  });
  it("still sends the reminder when the exact message cannot be read", async () => {
    await service().sync("user-a");
    await repo.setPreview("user-a", "shop1", true);
    await receiveWebhook(webhook(event()), config, repo);
    const broken = async (url: URL, init: RequestInit) =>
      url.pathname.startsWith("/customer_service/")
        ? Response.json({ code: 105005, message: "private-platform-message" })
        : fetcher(url, init);
    await dispatchNotifications(repo, config, env, broken);
    const body = JSON.parse(
      String(
        fetcher.mock.calls.find(
          (c) => c[0].pathname === "/open-apis/im/v1/messages",
        )![1].body,
      ),
    );
    expect(body.content).toContain("摘要暂不可用");
    expect(body.content).not.toContain("private-platform");
    expect((await db.select().from(schema.shopMessageEvent))[0].status).toBe(
      "sent",
    );
  });
  it("waits for the fixed merge window, then sends one card for consecutive messages", async () => {
    await service().sync("user-a");
    await receiveWebhook(webhook(event()), config, repo);
    const second = event({ tts_notification_id: "notify2" });
    second.data.message_id = "msg2";
    await receiveWebhook(webhook(second), config, repo);
    expect(
      (
        await dispatchNotifications(
          repo,
          config,
          { ...env, FEISHU_NOTIFICATION_MERGE_SECONDS: "60" },
          fetcher,
        )
      ).processed,
    ).toBe(0);
    await db
      .update(schema.shopMessageEvent)
      .set({ receivedAt: new Date(Date.now() - 61000) });
    fetcher.mockClear();
    await dispatchNotifications(
      repo,
      config,
      { ...env, FEISHU_NOTIFICATION_MERGE_SECONDS: "60" },
      fetcher,
    );
    const sent = fetcher.mock.calls.filter(
      (c) => c[0].pathname === "/open-apis/im/v1/messages",
    );
    expect(sent).toHaveLength(1);
    expect(String(sent[0][1].body)).toContain("收到 2 条");
    const rows = await db.select().from(schema.shopMessageEvent);
    expect(rows.every((r) => r.status === "sent")).toBe(true);
    expect(new Set(rows.map((r) => r.deliveryBatchId)).size).toBe(1);
  });
  it("never mixes conversations, and keeps retry membership and idempotency stable after late messages", async () => {
    await service().sync("user-a");
    await receiveWebhook(webhook(event()), config, repo);
    const second = event({ tts_notification_id: "notify2" });
    second.data.message_id = "msg2";
    await receiveWebhook(webhook(second), config, repo);
    await db
      .update(schema.shopMessageEvent)
      .set({ receivedAt: new Date(Date.now() - 61000) });
    const attempted: { uuid: string; content: string }[] = [];
    const broken = async (url: URL, init: RequestInit) => {
      if (url.pathname !== "/open-apis/im/v1/messages")
        return fetcher(url, init);
      attempted.push(JSON.parse(String(init.body)));
      return Response.json({ code: 230002, msg: "private" });
    };
    await dispatchNotifications(
      repo,
      config,
      { ...env, FEISHU_NOTIFICATION_MERGE_SECONDS: "60" },
      broken,
    );
    const before = await db.select().from(schema.shopMessageEvent);
    expect(before[0].deliveryBatchId).toBe(before[1].deliveryBatchId);
    expect(before.every((r) => r.platformCode === 230002)).toBe(true);
    const third = event({ tts_notification_id: "notify3" });
    third.data.message_id = "msg3";
    await receiveWebhook(webhook(third), config, repo);
    const fourth = event({ tts_notification_id: "notify4" });
    fourth.data.message_id = "msg4";
    fourth.data.conversation_id = "other-conversation";
    await receiveWebhook(webhook(fourth), config, repo);
    await db.update(schema.shopMessageEvent).set({
      nextAttemptAt: new Date(0),
      receivedAt: new Date(Date.now() - 61000),
    });
    fetcher.mockClear();
    await dispatchNotifications(
      repo,
      config,
      { ...env, FEISHU_NOTIFICATION_MERGE_SECONDS: "60" },
      fetcher,
    );
    const retried = fetcher.mock.calls
      .filter((c) => c[0].pathname === "/open-apis/im/v1/messages")
      .map((c) => JSON.parse(String(c[1].body)));
    expect(retried).toHaveLength(3);
    expect(retried.find((r) => r.uuid === attempted[0].uuid)?.content).toBe(
      attempted[0].content,
    );
    const rows = await db.select().from(schema.shopMessageEvent);
    expect(rows.every((r) => r.status === "sent")).toBe(true);
    expect(
      rows
        .filter((r) => r.deliveryBatchId === before[0].deliveryBatchId)
        .map((r) => r.messageId)
        .sort(),
    ).toEqual(["msg1", "msg2"]);
    expect(new Set(rows.map((r) => r.deliveryBatchId)).size).toBe(3);
  });
  it("claims an entire merged batch atomically across concurrent workers", async () => {
    await service().sync("user-a");
    await receiveWebhook(webhook(event()), config, repo);
    const second = event({ tts_notification_id: "notify2" });
    second.data.message_id = "msg2";
    await receiveWebhook(webhook(second), config, repo);
    await db
      .update(schema.shopMessageEvent)
      .set({ receivedAt: new Date(Date.now() - 61000) });
    const batches = await Promise.all([
      repo.claimEvents("user-a", new Date(), 60),
      repo.claimEvents("user-a", new Date(), 60),
    ]);
    expect(batches.map((b) => b.length).sort()).toEqual([0, 2]);
    expect(new Set(batches.flat().map((r) => r.leaseId)).size).toBe(1);
  });
});
