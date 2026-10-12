CREATE TABLE "shop_oauth_state" (
  "state_hash" text PRIMARY KEY NOT NULL,
  "browser_hash" text NOT NULL,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "shop_oauth_state_expiry_idx" ON "shop_oauth_state" ("expires_at");
--> statement-breakpoint
CREATE TABLE "shop_connection" (
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "seller_open_id" text NOT NULL,
  "encrypted_tokens" text NOT NULL,
  "access_expires_at" timestamp with time zone NOT NULL,
  "refresh_expires_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "shop_connection_user_id_seller_open_id_pk" PRIMARY KEY ("user_id", "seller_open_id")
);
