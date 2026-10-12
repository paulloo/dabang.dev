import { z } from "zod";
import { idSchema, IntegrationError, requestJson } from "./http";
import {
  sellerTokenSchema,
  type SellerTokens,
  type ShopConfig,
  type TokenFetcher,
} from "./tiktok";
const encoder = new TextEncoder();
export async function hmac(
  secret: string,
  value: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, value));
}
export function hex(value: Uint8Array): string {
  return Array.from(value, (b) => b.toString(16).padStart(2, "0")).join("");
}
export async function signRequest(
  url: URL,
  secret: string,
  body = "",
): Promise<string> {
  const entries = Array.from(url.searchParams)
    .filter(([key]) => key !== "sign" && key !== "access_token")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return hex(
    await hmac(
      secret,
      encoder.encode(
        secret +
          url.pathname +
          entries.map(([k, v]) => k + v).join("") +
          body +
          secret,
      ),
    ),
  );
}
export const authorizedShopSchema = z.object({
  id: idSchema,
  name: z.string().max(512),
  region: z.string().max(16),
  cipher: z.string().min(1).max(4096),
});
const senderSchema = z.object({ role: z.string().max(64) });
export const messageSchema = z.object({
  id: idSchema,
  type: z.string().max(64),
  content: z.string().max(131072),
  create_time: z.number().int().nonnegative(),
  is_visible: z.boolean(),
  sender: senderSchema,
  index: z.string().max(128).optional(),
});
const conversationSchema = z.object({
  id: idSchema,
  unread_count: z.number().int().nonnegative(),
  can_send_message: z.boolean(),
  create_time: z.number().int().nonnegative(),
  latest_message: messageSchema.nullish(),
});
const pageToken = z.string().max(2048).optional();
export function messagePreview(message: z.infer<typeof messageSchema>): string {
  if (message.type !== "TEXT") return `[${message.type}]`;
  try {
    const parsed = z
      .object({ content: z.string().max(131072) })
      .safeParse(JSON.parse(message.content));
    return parsed.success ? parsed.data.content : "[TEXT]";
  } catch {
    return "[TEXT]";
  }
}
export function createTikTokClient(
  config: ShopConfig,
  accessToken: string,
  fetcher: TokenFetcher = fetch,
) {
  async function call(
    path: string,
    query: Record<string, string> = {},
    body?: Record<string, string>,
  ) {
    const url = new URL(path, "https://open-api.tiktokglobalshop.com");
    url.search = new URLSearchParams({
      ...query,
      app_key: config.appKey,
      timestamp: String(Math.floor(Date.now() / 1000)),
    }).toString();
    const serialized = body ? JSON.stringify(body) : "";
    url.searchParams.set(
      "sign",
      await signRequest(url, config.appSecret, serialized),
    );
    return requestJson(
      url,
      {
        method: body ? "PUT" : "GET",
        headers: {
          "content-type": "application/json",
          "x-tts-access-token": accessToken,
        },
        ...(body ? { body: serialized } : {}),
      },
      fetcher,
    );
  }
  return {
    async shops() {
      const body = z
        .object({
          data: z.object({ shops: z.array(authorizedShopSchema).max(1000) }),
        })
        .safeParse(await call("/authorization/202309/shops"));
      if (!body.success) throw new IntegrationError("invalid_response");
      return body.data.data.shops;
    },
    async conversations(cipher: string, cursor?: string) {
      const body = z
        .object({
          data: z.object({
            conversations: z.array(conversationSchema).max(20),
            next_page_token: pageToken,
          }),
        })
        .safeParse(
          await call("/customer_service/202309/conversations", {
            shop_cipher: cipher,
            page_size: "20",
            ...(cursor ? { page_token: cursor } : {}),
          }),
        );
      if (!body.success) throw new IntegrationError("invalid_response");
      return {
        conversations: body.data.data.conversations.map((c) => ({
          id: c.id,
          unreadCount: c.unread_count,
          canSendMessage: c.can_send_message,
          createdAt: c.create_time,
          preview: c.latest_message?.is_visible
            ? messagePreview(c.latest_message)
            : "",
        })),
        nextCursor: body.data.data.next_page_token || null,
      };
    },
    async messages(cipher: string, conversationId: string, cursor?: string) {
      idSchema.parse(conversationId);
      const body = z
        .object({
          data: z.object({
            messages: z.array(messageSchema).max(10),
            next_page_token: pageToken,
          }),
        })
        .safeParse(
          await call(
            `/customer_service/202309/conversations/${encodeURIComponent(conversationId)}/messages`,
            {
              shop_cipher: cipher,
              page_size: "10",
              sort_order: "DESC",
              ...(cursor ? { page_token: cursor } : {}),
            },
          ),
        );
      if (!body.success) throw new IntegrationError("invalid_response");
      return {
        messages: body.data.data.messages
          .filter((m) => m.is_visible)
          .map((m) => ({
            id: m.id,
            type: m.type,
            text: messagePreview(m),
            role: m.sender.role,
            createdAt: m.create_time,
          })),
        nextCursor: body.data.data.next_page_token || null,
      };
    },
    async webhooks(cipher: string) {
      const body = z
        .object({
          data: z.object({
            webhooks: z.array(
              z.object({
                event_type: z.string().max(128),
                address: z.string().max(255),
              }),
            ),
          }),
        })
        .safeParse(
          await call("/event/202309/webhooks", { shop_cipher: cipher }),
        );
      if (!body.success) throw new IntegrationError("invalid_response");
      return body.data.data.webhooks;
    },
    async subscribe(cipher: string) {
      await call(
        "/event/202309/webhooks",
        { shop_cipher: cipher },
        {
          event_type: "NEW_MESSAGE",
          address: new URL(
            "/api/shop-assistant/webhooks/tiktok",
            config.redirectUri.origin,
          ).href,
        },
      );
    },
  };
}
export async function refreshSellerTokens(
  config: ShopConfig,
  tokens: SellerTokens,
  fetcher: TokenFetcher = fetch,
): Promise<SellerTokens> {
  const url = new URL("https://auth.tiktok-shops.com/api/v2/token/refresh");
  url.search = new URLSearchParams({
    app_key: config.appKey,
    app_secret: config.appSecret,
    refresh_token: tokens.refresh_token,
    grant_type: "refresh_token",
  }).toString();
  const parsed = z
    .object({ data: sellerTokenSchema })
    .safeParse(
      await requestJson(
        url,
        { method: "GET", headers: { Accept: "application/json" } },
        fetcher,
      ),
    );
  if (
    !parsed.success ||
    parsed.data.data.open_id !== tokens.open_id ||
    parsed.data.data.access_token_expire_in <= Date.now() / 1000 ||
    parsed.data.data.refresh_token_expire_in <= Date.now() / 1000
  )
    throw new IntegrationError("invalid_response");
  return parsed.data.data;
}
