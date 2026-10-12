import { z } from "zod";
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const cursor = z.string().max(2048).nullable();
export const conversationSchema = z.object({
  id,
  unreadCount: z.number().int().nonnegative(),
  preview: z.string().max(131072),
  canSendMessage: z.boolean(),
  createdAt: z.number().int().nonnegative(),
});
export const messageSchema = z.object({
  id,
  type: z.string().max(64),
  text: z.string().max(131072),
  role: z.string().max(64),
  createdAt: z.number().int().nonnegative(),
});
export const conversationPageSchema = z.object({
  conversations: z.array(conversationSchema).max(20),
  nextCursor: cursor,
});
export const messagePageSchema = z.object({
  messages: z.array(messageSchema).max(10),
  nextCursor: cursor,
});
export const subscriptionSchema = z.object({ subscribed: z.boolean() });
export const notificationPreferenceSchema = z.object({
  shopId: id,
  previewEnabled: z.boolean(),
});
export const shopsResponseSchema = z.object({
  shops: z
    .array(
      z.object({ id, name: z.string().max(512), region: z.string().max(16) }),
    )
    .max(1000),
  customerServiceGranted: z.boolean(),
  feishuConfigured: z.boolean(),
  webhookEnabled: z.boolean(),
  notificationPreferences: z.array(notificationPreferenceSchema).max(1000),
  mergeSeconds: z.union([z.literal(0), z.literal(30), z.literal(60)]),
  notifications: z.object({
    counts: z.record(z.string(), z.number().int().nonnegative()),
    latest: z
      .object({
        receivedAt: z.string(),
        sentAt: z.string().nullable(),
        lastError: z.string().nullable(),
      })
      .nullable(),
  }),
});
export type Conversation = z.infer<typeof conversationSchema>;
export type Message = z.infer<typeof messageSchema>;
export type ShopsResponse = z.infer<typeof shopsResponseSchema>;
export class RequestError extends Error {
  constructor(
    public reason: string,
    public code?: number,
  ) {
    super(reason);
  }
}
export async function inboxApi<T>(
  path: string,
  signal: AbortSignal,
  schema: z.ZodType<T>,
  method = "GET",
  payload?: unknown,
): Promise<T> {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
    ...(payload !== undefined
      ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      : {}),
  });
  const body: unknown = await response.json();
  if (!response.ok) {
    const parsed = z
      .object({
        error: z.string().max(128),
        platformCode: z.number().int().min(0).max(999999999).optional(),
      })
      .safeParse(body);
    throw new RequestError(
      parsed.success ? parsed.data.error : "service_unavailable",
      parsed.success ? parsed.data.platformCode : undefined,
    );
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new RequestError("invalid_response");
  return parsed.data;
}
