import {
  shopConnection,
  shopMapping,
  shopMessageEvent,
  type DatabaseSchema,
} from "@repo/db";
import {
  and,
  eq,
  gte,
  isNull,
  lt,
  lte,
  or,
  sql,
  desc,
  asc,
  inArray,
} from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
export type StoredConnection = typeof shopConnection.$inferSelect;
export type StoredShop = typeof shopMapping.$inferSelect;
export type StoredEvent = typeof shopMessageEvent.$inferSelect;
export function createMessagingRepository<T extends PgQueryResultHKT>(
  db: PgDatabase<T, DatabaseSchema>,
) {
  const connectionKey = (userId: string, seller: string) =>
    and(
      eq(shopConnection.userId, userId),
      eq(shopConnection.sellerOpenId, seller),
    );
  const eventKey = (e: Pick<StoredEvent, "userId" | "shopId" | "messageId">) =>
    and(
      eq(shopMessageEvent.userId, e.userId),
      eq(shopMessageEvent.shopId, e.shopId),
      eq(shopMessageEvent.messageId, e.messageId),
    );
  return {
    connections: (userId: string) =>
      db.select().from(shopConnection).where(eq(shopConnection.userId, userId)),
    async connection(userId: string, seller: string) {
      return (
        (
          await db
            .select()
            .from(shopConnection)
            .where(connectionKey(userId, seller))
        )[0] ?? null
      );
    },
    async claimRefresh(row: StoredConnection, now: Date) {
      const rows = await db
        .update(shopConnection)
        .set({ refreshLeaseUntil: new Date(now.getTime() + 60000) })
        .where(
          and(
            connectionKey(row.userId, row.sellerOpenId),
            eq(shopConnection.encryptedTokens, row.encryptedTokens),
            or(
              isNull(shopConnection.refreshLeaseUntil),
              lte(shopConnection.refreshLeaseUntil, now),
            ),
          ),
        )
        .returning();
      return rows[0] ?? null;
    },
    async finishRefresh(
      row: StoredConnection,
      updated: Pick<
        StoredConnection,
        "encryptedTokens" | "accessExpiresAt" | "refreshExpiresAt"
      >,
    ) {
      const rows = await db
        .update(shopConnection)
        .set({ ...updated, refreshLeaseUntil: null, updatedAt: new Date() })
        .where(
          and(
            connectionKey(row.userId, row.sellerOpenId),
            eq(shopConnection.encryptedTokens, row.encryptedTokens),
            eq(shopConnection.refreshLeaseUntil, row.refreshLeaseUntil!),
          ),
        )
        .returning();
      return rows.length === 1;
    },
    async releaseRefresh(row: StoredConnection) {
      await db
        .update(shopConnection)
        .set({ refreshLeaseUntil: null })
        .where(
          and(
            connectionKey(row.userId, row.sellerOpenId),
            eq(shopConnection.encryptedTokens, row.encryptedTokens),
            eq(shopConnection.refreshLeaseUntil, row.refreshLeaseUntil!),
          ),
        );
    },
    async syncShops(
      userId: string,
      seller: string,
      shops: (typeof shopMapping.$inferInsert)[],
    ) {
      await db.transaction(async (tx) => {
        await tx
          .update(shopMapping)
          .set({ active: false })
          .where(
            and(
              eq(shopMapping.userId, userId),
              eq(shopMapping.sellerOpenId, seller),
            ),
          );
        for (const row of shops)
          await tx
            .insert(shopMapping)
            .values(row)
            .onConflictDoUpdate({
              target: [shopMapping.userId, shopMapping.shopId],
              set: { ...row, active: true, verifiedAt: new Date() },
            });
      });
    },
    shops: (userId: string) =>
      db
        .select()
        .from(shopMapping)
        .where(
          and(eq(shopMapping.userId, userId), eq(shopMapping.active, true)),
        ),
    async shop(userId: string, shopId: string) {
      return (
        (
          await db
            .select()
            .from(shopMapping)
            .where(
              and(
                eq(shopMapping.userId, userId),
                eq(shopMapping.shopId, shopId),
                eq(shopMapping.active, true),
              ),
            )
        )[0] ?? null
      );
    },
    owners: (shopId: string) =>
      db
        .select()
        .from(shopMapping)
        .where(
          and(eq(shopMapping.shopId, shopId), eq(shopMapping.active, true)),
        ),
    async recordEvents(rows: (typeof shopMessageEvent.$inferInsert)[]) {
      if (rows.length)
        await db.insert(shopMessageEvent).values(rows).onConflictDoNothing();
    },
    async setPreview(userId: string, shopId: string, enabled: boolean) {
      const rows = await db
        .update(shopMapping)
        .set({ notificationPreviewEnabled: enabled })
        .where(
          and(
            eq(shopMapping.userId, userId),
            eq(shopMapping.shopId, shopId),
            eq(shopMapping.active, true),
          ),
        )
        .returning({ enabled: shopMapping.notificationPreviewEnabled });
      return rows[0] ?? null;
    },
    async recentEvents(userId: string) {
      return db
        .select({
          shopId: shopMessageEvent.shopId,
          conversationId: shopMessageEvent.conversationId,
          messageId: shopMessageEvent.messageId,
          status: shopMessageEvent.status,
          receivedAt: shopMessageEvent.receivedAt,
          sentAt: shopMessageEvent.sentAt,
          attempts: shopMessageEvent.attempts,
          nextAttemptAt: shopMessageEvent.nextAttemptAt,
          lastError: shopMessageEvent.lastError,
          platformCode: shopMessageEvent.platformCode,
        })
        .from(shopMessageEvent)
        .where(eq(shopMessageEvent.userId, userId))
        .orderBy(
          desc(shopMessageEvent.receivedAt),
          desc(shopMessageEvent.messageId),
        )
        .limit(20);
    },
    async notificationStatus(userId: string) {
      const counts = await db
        .select({
          status: shopMessageEvent.status,
          count: sql<number>`count(*)::int`,
        })
        .from(shopMessageEvent)
        .where(eq(shopMessageEvent.userId, userId))
        .groupBy(shopMessageEvent.status);
      const latest = await db
        .select({
          receivedAt: shopMessageEvent.receivedAt,
          sentAt: shopMessageEvent.sentAt,
          lastError: shopMessageEvent.lastError,
        })
        .from(shopMessageEvent)
        .where(eq(shopMessageEvent.userId, userId))
        .orderBy(desc(shopMessageEvent.receivedAt))
        .limit(1);
      return {
        counts: Object.fromEntries(counts.map((r) => [r.status, r.count])),
        latest: latest[0] ?? null,
      };
    },
    async claimEvents(userId: string, now: Date, mergeSeconds = 0) {
      return db.transaction(async (tx) => {
        // Serialize batch formation per owner. Every member receives the same
        // lease; the persisted membership survives retries and late arrivals.
        await tx
          .select({ id: shopMapping.shopId })
          .from(shopMapping)
          .where(eq(shopMapping.userId, userId))
          .orderBy(asc(shopMapping.shopId))
          .for("update");
        const expired = or(
          isNull(shopMessageEvent.leaseUntil),
          lte(shopMessageEvent.leaseUntil, now),
        );
        await tx
          .update(shopMessageEvent)
          .set({
            status: "failed",
            lastError: "delivery_attempts_exhausted",
            leaseId: null,
            leaseUntil: null,
          })
          .where(
            and(
              eq(shopMessageEvent.userId, userId),
              eq(shopMessageEvent.status, "pending"),
              gte(shopMessageEvent.attempts, 8),
              expired,
            ),
          );
        const available = and(
          eq(shopMessageEvent.userId, userId),
          eq(shopMessageEvent.status, "pending"),
          lt(shopMessageEvent.attempts, 8),
          lte(shopMessageEvent.nextAttemptAt, now),
          expired,
        );
        const candidates = await tx
          .select()
          .from(shopMessageEvent)
          .where(available)
          .orderBy(
            asc(shopMessageEvent.receivedAt),
            asc(shopMessageEvent.messageId),
          )
          .limit(200);
        const claimed: StoredEvent[] = [];
        const selected = new Set<string>();
        let batches = 0;
        for (const row of candidates) {
          if (selected.has(JSON.stringify([row.shopId, row.messageId])))
            continue;
          if (batches >= 5) break;
          const end = row.receivedAt.getTime() + mergeSeconds * 1000;
          if (!row.deliveryBatchId && end > now.getTime()) continue;
          const members = row.deliveryBatchId
            ? await tx
                .select()
                .from(shopMessageEvent)
                .where(
                  and(
                    available,
                    eq(shopMessageEvent.deliveryBatchId, row.deliveryBatchId),
                  ),
                )
                .orderBy(
                  asc(shopMessageEvent.receivedAt),
                  asc(shopMessageEvent.messageId),
                )
            : candidates
                .filter(
                  (e) =>
                    !e.deliveryBatchId &&
                    e.shopId === row.shopId &&
                    e.conversationId === row.conversationId &&
                    e.receivedAt.getTime() <= end &&
                    !selected.has(JSON.stringify([e.shopId, e.messageId])),
                )
                .slice(0, mergeSeconds ? 20 : 1);
          const batchId = row.deliveryBatchId ?? crypto.randomUUID();
          const rows = await tx
            .update(shopMessageEvent)
            .set({
              deliveryBatchId: batchId,
              leaseId: crypto.randomUUID(),
              leaseUntil: new Date(now.getTime() + 900000),
              attempts: sql`${shopMessageEvent.attempts}+1`,
            })
            .where(
              and(
                available,
                eq(shopMessageEvent.shopId, row.shopId),
                inArray(
                  shopMessageEvent.messageId,
                  members.map((e) => e.messageId),
                ),
              ),
            )
            .returning();
          claimed.push(...rows);
          rows.forEach((e) =>
            selected.add(JSON.stringify([e.shopId, e.messageId])),
          );
          batches++;
        }
        return claimed;
      });
    },
    async finishBatch(
      rows: StoredEvent[],
      status: "sent" | "failed" | "pending" | "skipped",
      error: string | null = null,
      platformCode: number | null = null,
    ) {
      if (!rows.length) return;
      const first = rows[0];
      await db
        .update(shopMessageEvent)
        .set({
          status,
          lastError: error,
          platformCode,
          leaseId: null,
          leaseUntil: null,
          sentAt: status === "sent" ? new Date() : null,
          nextAttemptAt: new Date(
            Date.now() + Math.min(3600, 60 * 2 ** (first.attempts - 1)) * 1000,
          ),
        })
        .where(
          and(
            eq(shopMessageEvent.userId, first.userId),
            eq(shopMessageEvent.deliveryBatchId, first.deliveryBatchId!),
            eq(shopMessageEvent.leaseId, first.leaseId!),
          ),
        );
    },
    async finishEvent(
      row: StoredEvent,
      status: "sent" | "failed" | "pending" | "skipped",
      error: string | null = null,
    ) {
      await db
        .update(shopMessageEvent)
        .set({
          status,
          lastError: error,
          leaseId: null,
          leaseUntil: null,
          sentAt: status === "sent" ? new Date() : null,
          nextAttemptAt: new Date(
            Date.now() + Math.min(3600, 60 * 2 ** (row.attempts - 1)) * 1000,
          ),
        })
        .where(and(eventKey(row), eq(shopMessageEvent.leaseId, row.leaseId!)));
    },
    async cleanup(now: Date, userId?: string) {
      await db
        .delete(shopMessageEvent)
        .where(
          and(
            userId ? eq(shopMessageEvent.userId, userId) : undefined,
            lt(
              shopMessageEvent.receivedAt,
              new Date(now.getTime() - 30 * 86400000),
            ),
          ),
        );
    },
  };
}
export type MessagingRepository = ReturnType<typeof createMessagingRepository>;
