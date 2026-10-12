ALTER TABLE "shop_connection" ADD COLUMN "refresh_lease_until" timestamp with time zone;
--> statement-breakpoint
CREATE TABLE "shop_mapping" (
 "user_id" text NOT NULL,
 "shop_id" text NOT NULL,
 "seller_open_id" text NOT NULL,
 "name" text NOT NULL,
 "region" text NOT NULL,
 "encrypted_cipher" text NOT NULL,
 "active" boolean DEFAULT true NOT NULL,
 "verified_at" timestamp with time zone DEFAULT now() NOT NULL,
 PRIMARY KEY ("user_id", "shop_id"),
 FOREIGN KEY ("user_id", "seller_open_id") REFERENCES "shop_connection"("user_id", "seller_open_id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX "shop_mapping_shop_idx" ON "shop_mapping" ("shop_id");
--> statement-breakpoint
CREATE TABLE "shop_message_event" (
 "user_id" text NOT NULL, "shop_id" text NOT NULL, "message_id" text NOT NULL,
 "notification_id" text NOT NULL, "conversation_id" text NOT NULL,
 "message_created_at" timestamp with time zone NOT NULL,
 "received_at" timestamp with time zone DEFAULT now() NOT NULL,
 "status" text DEFAULT 'pending' NOT NULL,
 "attempts" integer DEFAULT 0 NOT NULL,
 "next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
 "lease_id" text, "lease_until" timestamp with time zone,
 "sent_at" timestamp with time zone, "last_error" text,
 PRIMARY KEY ("user_id", "shop_id", "message_id"),
 FOREIGN KEY ("user_id", "shop_id") REFERENCES "shop_mapping"("user_id", "shop_id") ON DELETE CASCADE,
 CHECK ("status" IN ('pending', 'sent', 'failed', 'skipped')),
 CHECK ("attempts" >= 0)
);
--> statement-breakpoint
CREATE INDEX "shop_message_event_dispatch_idx" ON "shop_message_event" ("user_id", "status", "next_attempt_at");
