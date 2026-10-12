ALTER TABLE "shop_mapping" ADD COLUMN "notification_preview_enabled" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "shop_message_event" ADD COLUMN "platform_code" integer;
--> statement-breakpoint
ALTER TABLE "shop_message_event" ADD COLUMN "delivery_batch_id" text;
--> statement-breakpoint
CREATE INDEX "shop_message_event_batch_idx" ON "shop_message_event" ("user_id", "delivery_batch_id");
