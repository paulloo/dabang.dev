import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  uniqueIndex,
  foreignKey,
  integer,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./user";

// Only hashes are persisted. DELETE ... RETURNING consumes a state atomically.
export const shopOAuthState = pgTable(
  "shop_oauth_state",
  {
    stateHash: text().primaryKey(),
    browserHash: text().notNull(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    expiresAt: timestamp({ withTimezone: true, mode: "date" }).notNull(),
  },
  (table) => [index("shop_oauth_state_expiry_idx").on(table.expiresAt)],
);

export const shopConnection = pgTable(
  "shop_connection",
  {
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sellerOpenId: text().notNull(),
    // AES-256-GCM envelope; includes both tokens and granted scopes.
    encryptedTokens: text().notNull(),
    accessExpiresAt: timestamp({ withTimezone: true, mode: "date" }).notNull(),
    refreshExpiresAt: timestamp({ withTimezone: true, mode: "date" }).notNull(),
    refreshLeaseUntil: timestamp({ withTimezone: true, mode: "date" }),
    updatedAt: timestamp({ withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.sellerOpenId] })],
);

// Shop ciphers are encrypted, and never returned to browsers.
export const shopMapping = pgTable(
  "shop_mapping",
  {
    userId: text().notNull(),
    shopId: text().notNull(),
    sellerOpenId: text().notNull(),
    name: text().notNull(),
    region: text().notNull(),
    encryptedCipher: text().notNull(),
    active: boolean().default(true).notNull(),
    notificationPreviewEnabled: boolean().default(false).notNull(),
    verifiedAt: timestamp({ withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.shopId] }),
    foreignKey({
      columns: [table.userId, table.sellerOpenId],
      foreignColumns: [shopConnection.userId, shopConnection.sellerOpenId],
    }).onDelete("cascade"),
    index("shop_mapping_shop_idx").on(table.shopId),
  ],
);

// Durable notification outbox. No buyer name, message text or raw payload stored.
export const shopMessageEvent = pgTable(
  "shop_message_event",
  {
    userId: text().notNull(),
    shopId: text().notNull(),
    messageId: text().notNull(),
    notificationId: text().notNull(),
    conversationId: text().notNull(),
    messageCreatedAt: timestamp({ withTimezone: true, mode: "date" }).notNull(),
    receivedAt: timestamp({ withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    status: text({ enum: ["pending", "sent", "failed", "skipped"] })
      .default("pending")
      .notNull(),
    attempts: integer().default(0).notNull(),
    nextAttemptAt: timestamp({ withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    leaseId: text(),
    leaseUntil: timestamp({ withTimezone: true, mode: "date" }),
    sentAt: timestamp({ withTimezone: true, mode: "date" }),
    lastError: text(),
    platformCode: integer(),
    deliveryBatchId: text(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.shopId, table.messageId] }),
    foreignKey({
      columns: [table.userId, table.shopId],
      foreignColumns: [shopMapping.userId, shopMapping.shopId],
    }).onDelete("cascade"),
    uniqueIndex("shop_message_event_notification_unique").on(
      table.userId,
      table.notificationId,
    ),
    index("shop_message_event_received_idx").on(table.receivedAt),
    index("shop_message_event_batch_idx").on(
      table.userId,
      table.deliveryBatchId,
    ),
    check(
      "shop_message_event_status_check",
      sql`${table.status} IN ('pending', 'sent', 'failed', 'skipped')`,
    ),
    check("shop_message_event_attempts_check", sql`${table.attempts} >= 0`),
    index("shop_message_event_dispatch_idx").on(
      table.userId,
      table.status,
      table.nextAttemptAt,
    ),
  ],
);
