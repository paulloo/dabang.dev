import { shopConnection, shopOAuthState, type DatabaseSchema } from "@repo/db";
import { and, eq, gt, lt } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";

export interface ShopRepository {
  createState(state: typeof shopOAuthState.$inferInsert): Promise<void>;
  consumeState(
    stateHash: string,
    browserHash: string,
    userId: string,
    now: Date,
  ): Promise<boolean>;
  saveConnection(connection: typeof shopConnection.$inferInsert): Promise<void>;
  connectionStatus(
    userId: string,
  ): Promise<{ connected: boolean; accessExpired: boolean }>;
}

export function createShopRepository<TQueryResult extends PgQueryResultHKT>(
  db: PgDatabase<TQueryResult, DatabaseSchema>,
): ShopRepository {
  return {
    async createState(state) {
      await db
        .delete(shopOAuthState)
        .where(lt(shopOAuthState.expiresAt, new Date()));
      await db.insert(shopOAuthState).values(state);
    },
    async consumeState(stateHash, browserHash, userId, now) {
      const rows = await db
        .delete(shopOAuthState)
        .where(
          and(
            eq(shopOAuthState.stateHash, stateHash),
            eq(shopOAuthState.browserHash, browserHash),
            eq(shopOAuthState.userId, userId),
            gt(shopOAuthState.expiresAt, now),
          ),
        )
        .returning({ stateHash: shopOAuthState.stateHash });
      return rows.length === 1;
    },
    async saveConnection(connection) {
      await db
        .insert(shopConnection)
        .values(connection)
        .onConflictDoUpdate({
          target: [shopConnection.userId, shopConnection.sellerOpenId],
          set: {
            encryptedTokens: connection.encryptedTokens,
            accessExpiresAt: connection.accessExpiresAt,
            refreshExpiresAt: connection.refreshExpiresAt,
            updatedAt: new Date(),
            refreshLeaseUntil: null,
          },
        });
    },
    async connectionStatus(userId) {
      // Never select encryptedTokens for browser status. Use uncached Hyperdrive.
      const rows = await db
        .select({ accessExpiresAt: shopConnection.accessExpiresAt })
        .from(shopConnection)
        .where(
          and(
            eq(shopConnection.userId, userId),
            gt(shopConnection.refreshExpiresAt, new Date()),
          ),
        );
      return {
        connected: rows.length > 0,
        accessExpired:
          rows.length > 0 &&
          rows.every((row) => row.accessExpiresAt <= new Date()),
      };
    },
  };
}
