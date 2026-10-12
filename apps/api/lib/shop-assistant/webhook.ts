import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { hmac, hex } from "./client";
import { idSchema, IntegrationError, readBounded } from "./http";
import type { MessagingRepository } from "./messaging-repository";
import type { ShopConfig } from "./tiktok";
const commonSchema = z.object({
  type: z.number().int(),
  tts_notification_id: idSchema,
  shop_id: idSchema,
  timestamp: z.number().int().nonnegative(),
});
const eventSchema = commonSchema.extend({
  type: z.literal(14),
  data: z.object({
    message_id: idSchema,
    conversation_id: idSchema,
    create_time: z.number().int().nonnegative(),
    is_visible: z.boolean(),
    sender: z.object({ role: z.string().max(64) }),
  }),
});
export async function verifyWebhook(
  config: ShopConfig,
  authorization: string | null,
  raw: Uint8Array,
): Promise<boolean> {
  if (!authorization || !/^[a-f0-9]{64}$/.test(authorization)) return false;
  const prefix = new TextEncoder().encode(config.appKey);
  const value = new Uint8Array(prefix.length + raw.length);
  value.set(prefix);
  value.set(raw, prefix.length);
  const expected = hex(await hmac(config.appSecret, value));
  return timingSafeEqual(Buffer.from(expected), Buffer.from(authorization));
}
export async function receiveWebhook(
  request: Request,
  config: ShopConfig,
  repo: MessagingRepository,
  wake?: (userIds: string[]) => Promise<void>,
) {
  if (
    !/^application\/json(?:;|$)/i.test(
      request.headers.get("content-type") ?? "",
    )
  )
    throw new IntegrationError("invalid_content_type");
  const signature = request.headers.get("Authorization");
  if (!signature || !/^[a-f0-9]{64}$/.test(signature))
    throw new IntegrationError("invalid_signature");
  const raw = await readBounded(request.body, 262144);
  if (!(await verifyWebhook(config, signature, raw)))
    throw new IntegrationError("invalid_signature");
  let body: unknown;
  try {
    body = JSON.parse(
      new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw),
    );
  } catch {
    throw new IntegrationError("invalid_payload");
  }
  const common = commonSchema.safeParse(body);
  if (!common.success) throw new IntegrationError("invalid_payload");
  const now = Date.now() / 1000;
  if (
    common.data.timestamp > now + 300 ||
    common.data.timestamp < now - 7 * 86400
  )
    throw new IntegrationError("stale_event");
  if (common.data.type !== 14) return { accepted: true, ignored: true };
  const parsed = eventSchema.safeParse(body);
  if (!parsed.success) throw new IntegrationError("invalid_payload");
  const event = parsed.data;
  if (event.data.sender.role !== "BUYER" || !event.data.is_visible)
    return { accepted: true, ignored: true };
  if (
    event.data.create_time > now + 300 ||
    event.data.create_time < now - 7 * 86400
  )
    throw new IntegrationError("stale_event");
  const owners = await repo.owners(event.shop_id);
  if (!owners.length) throw new IntegrationError("shop_mapping_missing");
  await repo.recordEvents(
    owners.map((shop) => ({
      userId: shop.userId,
      shopId: shop.shopId,
      messageId: event.data.message_id,
      notificationId: event.tts_notification_id,
      conversationId: event.data.conversation_id,
      messageCreatedAt: new Date(event.data.create_time * 1000),
    })),
  );
  // Platform retries if durable scheduling fails; persisted events deduplicate.
  await wake?.(owners.map((shop) => shop.userId));
  return { accepted: true };
}
