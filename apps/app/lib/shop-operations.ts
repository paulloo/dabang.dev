import { z } from "zod";
const date = z.string().datetime();
export const operationsSchema = z.object({
  connections: z
    .array(
      z.object({
        accessExpiresAt: date,
        refreshExpiresAt: date,
        updatedAt: date,
      }),
    )
    .max(1000),
  shops: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        region: z.string(),
        previewEnabled: z.boolean(),
        verifiedAt: date,
      }),
    )
    .max(1000),
  notifications: z.object({
    counts: z.record(z.string(), z.number().int().nonnegative()),
    latest: z
      .object({
        receivedAt: date,
        sentAt: date.nullable(),
        lastError: z.string().nullable(),
      })
      .nullable(),
  }),
  recent: z
    .array(
      z.object({
        shopId: z.string(),
        conversationId: z.string(),
        messageId: z.string(),
        status: z.enum(["pending", "sent", "failed", "skipped"]),
        receivedAt: date,
        sentAt: date.nullable(),
        attempts: z.number().int(),
        nextAttemptAt: date,
        lastError: z.string().nullable(),
        platformCode: z.number().int().nullable(),
      }),
    )
    .max(20),
  feishuConfigured: z.boolean(),
  webhookEnabled: z.boolean(),
  mergeSeconds: z.number().int().min(0).max(60),
});
export type Operations = z.infer<typeof operationsSchema>;
export async function fetchOperations(
  signal: AbortSignal,
): Promise<Operations> {
  const response = await fetch("/api/shop-assistant/operations", {
    credentials: "same-origin",
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
  });
  if (!response.ok)
    throw new Error(
      response.status === 401
        ? "登录已失效，请重新登录。"
        : "运营状态读取失败，请重试。",
    );
  return operationsSchema.parse(await response.json());
}
