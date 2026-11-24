import { Hono, type Context } from "hono";
import { z } from "zod";
import type { AppContext } from "../lib/context";
import {
  idSchema,
  IntegrationError,
  readBounded,
} from "../lib/shop-assistant/http";
import {
  createMessagingRepository,
  type MessagingRepository,
} from "../lib/shop-assistant/messaging-repository";
import {
  getFeishuConfig,
  notificationMergeSeconds,
} from "../lib/shop-assistant/notifications";
import { createMessagingService } from "../lib/shop-assistant/service";
import { getShopConfig, type TokenFetcher } from "../lib/shop-assistant/tiktok";
import { receiveWebhook } from "../lib/shop-assistant/webhook";
type Dependencies = {
  userId(c: Context<AppContext>): Promise<string | null>;
  repository(c: Context<AppContext>): MessagingRepository;
  fetcher?: TokenFetcher;
  wake?: (c: Context<AppContext>, userIds: string[]) => Promise<void>;
};
const defaults: Dependencies = {
  async userId(c) {
    return (
      (await c.get("auth")?.api.getSession({ headers: c.req.raw.headers }))
        ?.user.id ?? null
    );
  },
  repository: (c) => createMessagingRepository(c.get("dbDirect")),
};
export function createShopMessagesRouter(deps: Dependencies = defaults) {
  const app = new Hono<AppContext>();
  async function wake(c: Context<AppContext>, userIds: string[]) {
    if (deps.wake) return deps.wake(c, userIds);
    const scheduler = c.get("shopScheduler");
    if (scheduler) return scheduler(userIds);
    if (c.env.ENVIRONMENT !== "development")
      throw new IntegrationError("scheduler_unavailable");
  }
  app.use("/api/shop-assistant/*", async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    c.header("Referrer-Policy", "no-referrer");
    c.header("X-Content-Type-Options", "nosniff");
    await next();
  });
  app.onError((error, c) => {
    const reason =
      error instanceof IntegrationError
        ? error.reason
        : error instanceof z.ZodError
          ? "invalid_parameters"
          : "service_unavailable";
    const status =
      reason === "invalid_signature"
        ? 401
        : reason === "payload_too_large"
          ? 413
          : [
                "invalid_parameters",
                "invalid_payload",
                "invalid_content_type",
                "stale_event",
              ].includes(reason)
            ? 400
            : reason === "shop_not_found"
              ? 404
              : [
                    "customer_service_scope_missing",
                    "authorization_scope_missing",
                  ].includes(reason)
                ? 403
                : reason === "reauthorize_required"
                  ? 409
                  : 503;
    return c.json(
      {
        error: reason,
        ...(error instanceof IntegrationError &&
        error.businessCode !== undefined
          ? { platformCode: error.businessCode }
          : {}),
      },
      status,
    );
  });
  app.post("/api/shop-assistant/webhooks/tiktok", async (c) => {
    const config = getShopConfig(c.env);
    if (!config || c.env.TIKTOK_SHOP_WEBHOOK_ENABLED !== "true")
      return c.json({ error: "webhook_disabled" }, 503);
    return c.json(
      await receiveWebhook(c.req.raw, config, deps.repository(c), (ids) =>
        wake(c, ids),
      ),
    );
  });
  app.use("/api/shop-assistant/*", async (c, next) => {
    if (
      c.req.path !== "/api/shop-assistant/operations" &&
      c.req.path !== "/api/shop-assistant/shops" &&
      !c.req.path.startsWith("/api/shop-assistant/shops/")
    )
      return next();
    const config = getShopConfig(c.env);
    if (!config) return c.json({ error: "not_configured" }, 503);
    const userId = await deps.userId(c);
    if (!userId) return c.json({ error: "login_required" }, 401);
    if (
      c.req.method !== "GET" &&
      (c.req.header("Origin") !== config.redirectUri.origin ||
        new URL(c.req.url).origin !== config.redirectUri.origin)
    )
      return c.json({ error: "invalid_origin" }, 403);
    c.set("shopUserId", userId);
    await next();
  });
  const context = async (c: Context<AppContext>) => {
    const config = getShopConfig(c.env)!;
    const repo = deps.repository(c);
    const userId = c.get("shopUserId")!;
    return {
      config,
      repo,
      userId,
      service: createMessagingService(repo, config, deps.fetcher),
    };
  };
  app.get("/api/shop-assistant/shops", async (c) => {
    const { service, userId, repo } = await context(c);
    const data = await service.catalog(userId);
    if (c.env.TIKTOK_SHOP_WEBHOOK_ENABLED === "true") await wake(c, [userId]);
    const feishu = getFeishuConfig(c.env);
    return c.json({
      ...data,
      notificationPreferences: (await repo.shops(userId)).map((s) => ({
        shopId: s.shopId,
        previewEnabled: s.notificationPreviewEnabled,
      })),
      mergeSeconds: notificationMergeSeconds(c.env),
      webhookEnabled: c.env.TIKTOK_SHOP_WEBHOOK_ENABLED === "true",
      feishuConfigured: !!feishu && feishu.ownerId === userId,
      notifications: await repo.notificationStatus(userId),
    });
  });
  app.get("/api/shop-assistant/operations", async (c) => {
    const { repo, userId } = await context(c);
    const feishu = getFeishuConfig(c.env);
    return c.json({
      connections: (await repo.connections(userId)).map((r) => ({
        accessExpiresAt: r.accessExpiresAt,
        refreshExpiresAt: r.refreshExpiresAt,
        updatedAt: r.updatedAt,
      })),
      shops: (await repo.shops(userId)).map((s) => ({
        id: s.shopId,
        name: s.name,
        region: s.region,
        previewEnabled: s.notificationPreviewEnabled,
        verifiedAt: s.verifiedAt,
      })),
      notifications: await repo.notificationStatus(userId),
      recent: await repo.recentEvents(userId),
      feishuConfigured: !!feishu && feishu.ownerId === userId,
      webhookEnabled: c.env.TIKTOK_SHOP_WEBHOOK_ENABLED === "true",
      mergeSeconds: notificationMergeSeconds(c.env),
    });
  });
  app.post("/api/shop-assistant/shops/sync", async (c) => {
    const { service, userId } = await context(c);
    if (c.env.TIKTOK_SHOP_WEBHOOK_ENABLED === "true") await wake(c, [userId]);
    return c.json(await service.sync(userId));
  });
  app.post(
    "/api/shop-assistant/shops/:shopId/notification-preferences",
    async (c) => {
      const { repo, userId } = await context(c);
      const shopId = idSchema.parse(c.req.param("shopId"));
      if (
        !c.req
          .header("Content-Type")
          ?.toLowerCase()
          .startsWith("application/json")
      )
        throw new IntegrationError("invalid_content_type");
      const raw = await readBounded(c.req.raw.body, 4096);
      let json: unknown;
      try {
        json = JSON.parse(new TextDecoder().decode(raw));
      } catch {
        throw new IntegrationError("invalid_payload");
      }
      const body = z
        .object({ previewEnabled: z.boolean() })
        .strict()
        .parse(json);
      const result = await repo.setPreview(userId, shopId, body.previewEnabled);
      if (!result) throw new IntegrationError("shop_not_found");
      return c.json({ shopId, previewEnabled: result.enabled });
    },
  );
  app.get("/api/shop-assistant/shops/:shopId/conversations", async (c) => {
    const { service, userId } = await context(c);
    const shopId = idSchema.parse(c.req.param("shopId"));
    const cursor = z.string().max(2048).optional().parse(c.req.query("cursor"));
    const { client, cipher } = await service.forShop(userId, shopId);
    return c.json(await client.conversations(cipher, cursor));
  });
  app.get(
    "/api/shop-assistant/shops/:shopId/conversations/:conversationId/messages",
    async (c) => {
      const { service, userId } = await context(c);
      const shopId = idSchema.parse(c.req.param("shopId"));
      const conversationId = idSchema.parse(c.req.param("conversationId"));
      const cursor = z
        .string()
        .max(2048)
        .optional()
        .parse(c.req.query("cursor"));
      const { client, cipher } = await service.forShop(userId, shopId);
      return c.json(await client.messages(cipher, conversationId, cursor));
    },
  );
  app.get("/api/shop-assistant/shops/:shopId/webhook", async (c) => {
    const { service, userId, config } = await context(c);
    const { client, cipher } = await service.forShop(
      userId,
      idSchema.parse(c.req.param("shopId")),
    );
    const subscriptions = await client.webhooks(cipher);
    const address = new URL(
      "/api/shop-assistant/webhooks/tiktok",
      config.redirectUri.origin,
    ).href;
    return c.json({
      subscribed: subscriptions.some(
        (s) => s.event_type === "NEW_MESSAGE" && s.address === address,
      ),
    });
  });
  app.post("/api/shop-assistant/shops/:shopId/webhook", async (c) => {
    const { service, userId, config } = await context(c);
    if (c.env.TIKTOK_SHOP_WEBHOOK_ENABLED !== "true")
      return c.json({ error: "webhook_disabled" }, 503);
    const { client, cipher } = await service.forShop(
      userId,
      idSchema.parse(c.req.param("shopId")),
    );
    await wake(c, [userId]);
    await client.subscribe(cipher);
    const subscriptions = await client.webhooks(cipher);
    const subscribed = subscriptions.some(
      (s) =>
        s.event_type === "NEW_MESSAGE" &&
        s.address ===
          new URL(
            "/api/shop-assistant/webhooks/tiktok",
            config.redirectUri.origin,
          ).href,
    );
    if (!subscribed) throw new IntegrationError("subscription_unconfirmed");
    return c.json({ subscribed: true });
  });
  return app;
}
export const shopMessagesRouter = createShopMessagesRouter();
