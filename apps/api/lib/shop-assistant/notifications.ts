import { z } from "zod";
import { hex } from "./client";
import {
  notificationCard,
  readPreviews,
  type CardDetails,
} from "./notification-card";
import { IntegrationError, requestJson } from "./http";
import type { MessagingRepository } from "./messaging-repository";
import { createMessagingService } from "./service";
import type { ShopConfig, TokenFetcher } from "./tiktok";
export const messagingEnvSchema = z.object({
  TIKTOK_SHOP_WEBHOOK_ENABLED: z.string().optional(),
  FEISHU_APP_ID: z.string().optional(),
  FEISHU_APP_SECRET: z.string().optional(),
  FEISHU_CHAT_ID: z.string().optional(),
  FEISHU_NOTIFICATION_OWNER_USER_ID: z.string().optional(),
  FEISHU_NOTIFICATION_MERGE_SECONDS: z.enum(["0", "30", "60"]).optional(),
});
export type MessagingEnv = z.infer<typeof messagingEnvSchema>;
export function notificationMergeSeconds(env: MessagingEnv): 0 | 30 | 60 {
  const parsed = z
    .enum(["0", "30", "60"])
    .safeParse(env.FEISHU_NOTIFICATION_MERGE_SECONDS);
  return parsed.success ? (Number(parsed.data) as 0 | 30 | 60) : 60;
}
export function getFeishuConfig(env: MessagingEnv) {
  const parsed = z
    .object({
      appId: z.string().regex(/^cli_[A-Za-z0-9]+$/),
      appSecret: z.string().min(1).max(4096),
      chatId: z.string().regex(/^oc_[A-Za-z0-9]+$/),
      ownerId: z.string().min(1).max(128),
    })
    .safeParse({
      appId: env.FEISHU_APP_ID,
      appSecret: env.FEISHU_APP_SECRET,
      chatId: env.FEISHU_CHAT_ID,
      ownerId: env.FEISHU_NOTIFICATION_OWNER_USER_ID,
    });
  return parsed.success ? parsed.data : null;
}
export function createFeishuNotifier(
  config: NonNullable<ReturnType<typeof getFeishuConfig>>,
  fetcher?: TokenFetcher,
) {
  let tenantToken: string | undefined;
  return {
    async notify(
      shopName: string,
      shopId: string,
      conversationId: string,
      messageId: string,
      siteOrigin: string,
      details: CardDetails = { count: 1, at: new Date(), previews: [] },
    ) {
      if (!tenantToken) {
        const response = await requestJson(
          new URL(
            "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal",
          ),
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              app_id: config.appId,
              app_secret: config.appSecret,
            }),
          },
          fetcher,
        );
        const parsed = z
          .object({
            tenant_access_token: z.string().min(1).max(16384),
            expire: z.number().positive(),
          })
          .safeParse(response);
        if (!parsed.success)
          throw new IntegrationError("invalid_feishu_response");
        tenantToken = parsed.data.tenant_access_token;
      }
      const url = new URL("/shop-assistant/inbox", siteOrigin);
      url.search = new URLSearchParams({
        shop: shopId,
        conversation: conversationId,
      }).toString();
      const card = notificationCard(shopName, url.href, details);
      const uuid = hex(
        new Uint8Array(
          await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(
              JSON.stringify([
                config.ownerId,
                config.chatId,
                shopId,
                messageId,
              ]),
            ),
          ),
        ),
      ).slice(0, 32);
      const response = await requestJson(
        new URL(
          "https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=chat_id",
        ),
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            Authorization: `Bearer ${tenantToken}`,
          },
          body: JSON.stringify({
            receive_id: config.chatId,
            msg_type: "interactive",
            content: JSON.stringify(card),
            uuid,
          }),
        },
        fetcher,
      );
      if (
        !z
          .object({ data: z.object({ message_id: z.string().min(1) }) })
          .safeParse(response).success
      )
        throw new IntegrationError("invalid_feishu_response");
    },
  };
}
export async function dispatchNotifications(
  repo: MessagingRepository,
  shopConfig: ShopConfig,
  env: MessagingEnv,
  fetcher?: TokenFetcher,
) {
  const config = getFeishuConfig(env);
  if (!config) return { configured: false, processed: 0 };
  const service = createMessagingService(repo, shopConfig, fetcher);
  const notifier = createFeishuNotifier(config, fetcher);
  const rows = await repo.claimEvents(
    config.ownerId,
    new Date(),
    notificationMergeSeconds(env),
  );
  const batches = new Map<string, typeof rows>();
  for (const row of rows) {
    const id = row.deliveryBatchId!;
    batches.set(id, [...(batches.get(id) ?? []), row]);
  }
  for (const members of batches.values())
    members.sort(
      (a, b) =>
        a.receivedAt.getTime() - b.receivedAt.getTime() ||
        a.messageId.localeCompare(b.messageId),
    );
  const verified = new Set<string>();
  for (const members of batches.values()) {
    const row = members[0];
    try {
      const shop = await repo.shop(row.userId, row.shopId);
      if (!shop) {
        await repo.finishBatch(members, "skipped", "shop_not_found");
        continue;
      }
      const { client, cipher } = await service.access(shop);
      // Confirm current authorization before disclosing even a message reminder.
      if (!verified.has(shop.sellerOpenId + ":" + shop.shopId)) {
        const shops = await client.shops();
        if (!shops.some((s) => s.id === shop.shopId))
          throw new IntegrationError("shop_not_found");
        verified.add(shop.sellerOpenId + ":" + shop.shopId);
      }
      await notifier.notify(
        shop.name,
        row.shopId,
        row.conversationId,
        row.messageId,
        shopConfig.redirectUri.origin,
        {
          count: members.length,
          at: new Date(
            Math.max(...members.map((e) => e.messageCreatedAt.getTime())),
          ),
          previews: shop.notificationPreviewEnabled
            ? await readPreviews(
                client,
                cipher,
                row.conversationId,
                members.slice(-3).map((e) => e.messageId),
              )
            : [],
          previewEnabled: shop.notificationPreviewEnabled,
        },
      );
      await repo.finishBatch(members, "sent");
    } catch (error) {
      const reason =
        error instanceof IntegrationError
          ? error.reason
          : "notification_failed";
      await repo.finishBatch(
        members,
        row.attempts >= 8 ? "failed" : "pending",
        reason,
        error instanceof IntegrationError ? (error.businessCode ?? null) : null,
      );
    }
  }
  return { configured: true, processed: rows.length };
}
