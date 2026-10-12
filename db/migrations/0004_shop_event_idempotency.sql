CREATE UNIQUE INDEX "shop_message_event_notification_unique" ON "shop_message_event" ("user_id", "notification_id");
--> statement-breakpoint
CREATE INDEX "shop_message_event_received_idx" ON "shop_message_event" ("received_at");
