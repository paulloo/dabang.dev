/**
 * @file Standalone Bun HTTP server entrypoint for container deployments.
 *
 * Mounts the same middleware and per-request DB/auth context as `worker.ts`,
 * sourcing configuration from `process.env` instead of Cloudflare bindings.
 */

import { Hono } from "hono";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import app from "./lib/app.js";
import { createAuth } from "./lib/auth.js";
import type { AppContext } from "./lib/context.js";
import { createDb } from "./lib/db.js";
import type { Env } from "./lib/env.js";
import {
  errorHandler,
  notFoundHandler,
  requestIdGenerator,
  structuredRequestLogger,
} from "./lib/middleware.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required to start the API server.");
}
const databaseDirectUrl = process.env.DATABASE_DIRECT_URL || databaseUrl;

const runtimeEnv: Env = {
  ENVIRONMENT: (process.env.ENVIRONMENT as Env["ENVIRONMENT"]) || "production",
  APP_NAME: process.env.APP_NAME || "dabang.dev",
  APP_ORIGIN: process.env.APP_ORIGIN || "http://localhost:8080",
  DATABASE_URL: databaseUrl,
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET || "",
  SUPER_ADMIN_EMAILS: process.env.SUPER_ADMIN_EMAILS,
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || "",
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || "",
  OPENAI_API_KEY: process.env.OPENAI_API_KEY || "",
  RESEND_API_KEY: process.env.RESEND_API_KEY || "",
  RESEND_EMAIL_FROM: process.env.RESEND_EMAIL_FROM || "",
};

const db = createDb({ connectionString: databaseUrl });
const dbDirect = createDb({ connectionString: databaseDirectUrl });
const auth = createAuth(db, runtimeEnv);

const server = new Hono<AppContext>();

server.onError(errorHandler);
server.notFound(notFoundHandler);

server.use(secureHeaders());
server.use(requestId({ generator: requestIdGenerator }));
server.use(structuredRequestLogger("dabang-dev-api"));

server.use(async (c, next) => {
  c.set("db", db);
  c.set("dbDirect", dbDirect);
  c.set("auth", auth);
  c.env = runtimeEnv;
  await next();
});

server.route("/", app);

const port = Number(process.env.PORT ?? 8080);

export default {
  port: Number.isFinite(port) && port > 0 ? port : 8080,
  fetch: server.fetch,
};
