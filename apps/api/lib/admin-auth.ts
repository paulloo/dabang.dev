import type { MiddlewareHandler } from "hono";
import type { AppContext } from "./context.js";
import { hasAdminRole, isSuperAdmin } from "./auth.js";

export const requireAdmin: MiddlewareHandler<AppContext> = async (c, next) => {
  const auth = c.get("auth");
  if (!auth) {
    return c.json({ error: "Authentication service not initialized" }, 503);
  }

  const sessionData = await auth.api.getSession({
    headers: c.req.raw.headers,
  });

  if (!sessionData?.session || !sessionData.user) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  c.set("session", sessionData.session);
  c.set("user", sessionData.user);

  const db = c.get("db");
  const organizationId = (
    sessionData.session as { activeOrganizationId?: string | null }
  ).activeOrganizationId;
  const userId = sessionData.user.id ?? sessionData.session.userId;

  if (
    sessionData.user.emailVerified &&
    isSuperAdmin(c.env, sessionData.user.email)
  ) {
    await next();
    return;
  }

  if (!organizationId || !userId) {
    return c.json({ error: "Forbidden" }, 403);
  }

  const allowed = await hasAdminRole({ db, userId, organizationId });
  if (!allowed) {
    return c.json({ error: "Forbidden" }, 403);
  }

  await next();
};

export const requireSuperAdmin: MiddlewareHandler<AppContext> = async (
  c,
  next,
) => {
  const auth = c.get("auth");
  if (!auth) {
    return c.json({ error: "Authentication service not initialized" }, 503);
  }

  const sessionData = await auth.api.getSession({
    headers: c.req.raw.headers,
  });

  if (!sessionData?.session || !sessionData.user) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  c.set("session", sessionData.session);
  c.set("user", sessionData.user);

  if (
    !sessionData.user.emailVerified ||
    !isSuperAdmin(c.env, sessionData.user.email)
  ) {
    return c.json({ error: "Forbidden" }, 403);
  }

  await next();
};
