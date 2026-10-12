/**
 * @file Cloudflare Workers entrypoint.
 *
 * Initializes database and auth context, then mounts the core Hono app.
 */

import { Hono } from "hono";
import { logger } from "hono/logger";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
export { ShopMessageScheduler } from "./lib/shop-assistant/scheduler";
import app from "./lib/app.js";
import { createAuth } from "./lib/auth.js";
import type { AppContext } from "./lib/context.js";
import { createDb } from "./lib/db.js";
import type { Env } from "./lib/env.js";
import { IntegrationError } from "./lib/shop-assistant/http";
import {
  errorHandler,
  notFoundHandler,
  requestIdGenerator,
} from "./lib/middleware.js";

type CloudflareEnv = Cloudflare.Env & Env;

const worker = new Hono<{
  Bindings: CloudflareEnv;
  Variables: AppContext["Variables"];
}>();

// Error and 404 handlers (must be on top-level app)
worker.onError(errorHandler);
worker.notFound(notFoundHandler);

// Standard middleware
worker.use(secureHeaders());
worker.use(requestId({ generator: requestIdGenerator }));
// Hono's default logger includes query strings; OAuth codes/state must be redacted.
worker.use(async (c, next) => {
  if (
    c.req.path === "/tiktok/callback" ||
    c.req.path.startsWith("/api/shop-assistant/")
  )
    return next();
  return logger()(c, next);
});

// Initialize shared context for all requests
worker.use(async (c, next) => {
  const db = createDb(c.env.HYPERDRIVE_CACHED);
  const dbDirect = createDb(c.env.HYPERDRIVE_DIRECT);
  const auth = createAuth(db, c.env);

  c.set("db", db);
  c.set("dbDirect", dbDirect);
  c.set("auth", auth);
  c.set("shopScheduler", async (userIds) => {
    const scheduler = c.env.SHOP_MESSAGE_SCHEDULER;
    if (!scheduler) throw new IntegrationError("scheduler_unavailable");
    for (const userId of new Set(userIds))
      await scheduler.getByName(userId).ensure(userId);
  });

  await next();
});

// Mount the core API app
worker.route("/", app);

export default {
  fetch: worker.fetch,
};
