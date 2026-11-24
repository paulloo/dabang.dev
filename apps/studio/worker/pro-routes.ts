import { Hono, type Context, type MiddlewareHandler } from "hono";
import type { ZodType } from "zod";
import {
  activateRequestSchema,
  checkoutRequestSchema,
  claimRequestSchema,
  tokenRequestSchema,
  type Outcome,
  type ProActivation,
} from "../lib/pro/protocol";
import { publicJwkFromPrivate, signProToken, verifyProToken, type ProTokenPayload } from "../lib/pro/token-core";
import { parseProConfig, type ProConfig, type WorkerEnv } from "./config";
import { createCreemClient, type CreemClient, type CreemFailure } from "./creem";
import { checkLicense, mapCreemFailure, maskKey } from "./license-rules";
import { fail, ok } from "./respond";

type ProEnv = { Bindings: WorkerEnv; Variables: { config: ProConfig; creem: CreemClient } };
type Deps = { fetchImpl?: typeof fetch; now?: () => number; rateLimit?: "required" | "off" };

async function readBody<T>(c: Context, schema: ZodType<T>): Promise<T | null> {
  const raw: unknown = await c.req.json().catch(() => null);
  const parsed = schema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

function logFailure(route: string, failure: CreemFailure, key?: string) {
  console.error("[pro]", route, { status: failure.status, traceId: failure.traceId, key: key ? maskKey(key) : undefined });
}

function rateLimit(mode: "required" | "off"): MiddlewareHandler<ProEnv> {
  return async (c, next) => {
    if (mode === "off") {
      await next();
      return;
    }
    const limiter = c.env.PRO_RATE_LIMITER;
    if (!limiter) return fail(c, "server_misconfigured");
    const { success } = await limiter.limit({ key: c.req.header("cf-connecting-ip") ?? "unknown" });
    if (!success) return fail(c, "rate_limited");
    await next();
  };
}

export function createProRoutes(deps: Deps = {}) {
  const now = deps.now ?? Date.now;
  const app = new Hono<ProEnv>();

  app.onError((error, c) => {
    console.error("[pro] unhandled", error instanceof Error ? error.name : "error");
    return fail(c, "server_misconfigured");
  });

  app.notFound((c) => fail(c, "not_found"));

  app.use("*", rateLimit(deps.rateLimit ?? "required"));
  app.use("*", async (c, next) => {
    const config = parseProConfig(c.env);
    if (!config) return fail(c, "server_misconfigured");
    c.set("config", config);
    c.set("creem", createCreemClient({ apiBase: config.apiBase, apiKey: config.apiKey, fetchImpl: deps.fetchImpl }));
    await next();
  });

  async function activateAndSign(config: ProConfig, creem: CreemClient, key: string, instanceName: string): Promise<Outcome<ProActivation>> {
    const result = await creem.activateLicense(key, instanceName);
    if (!result.ok) {
      logFailure("activate", result, key);
      return { ok: false, code: mapCreemFailure(result, "license") };
    }
    const problem = checkLicense(result.data, config.productId, now());
    if (problem || !result.data.instance) return { ok: false, code: problem ?? "license_inactive" };
    const token = await signProToken(
      { v: 1, key: result.data.key, instanceId: result.data.instance.id, productId: result.data.product_id, mode: config.mode, iat: Math.floor(now() / 1000) },
      config.signingJwk,
      config.kid,
    );
    return { ok: true, data: { token, maskedKey: maskKey(key), instanceName, activatedAt: now() } };
  }

  async function readToken(c: Context<ProEnv>): Promise<ProTokenPayload | null> {
    const body = await readBody(c, tokenRequestSchema);
    if (!body) return null;
    const { signingJwk, kid, mode, previousKeys } = c.get("config");
    return verifyProToken(body.token, [publicJwkFromPrivate(signingJwk, kid), ...previousKeys], mode);
  }

  const respond = (c: Context, outcome: Outcome<unknown>) => (outcome.ok ? ok(c, outcome.data) : fail(c, outcome.code));

  app.post("/checkout", async (c) => {
    // `locale` is accepted for OQ-003 but not forwarded until Creem support is confirmed.
    if (!(await readBody(c, checkoutRequestSchema))) return fail(c, "invalid_request");
    const { productId, successUrl } = c.get("config");
    const result = await c.get("creem").createCheckout({ productId, successUrl, requestId: crypto.randomUUID() });
    if (!result.ok) {
      logFailure("checkout", result);
      return fail(c, mapCreemFailure(result, "checkout"));
    }
    return ok(c, result.data);
  });

  app.post("/claim", async (c) => {
    const body = await readBody(c, claimRequestSchema);
    if (!body) return fail(c, "invalid_request");
    const config = c.get("config");
    const creem = c.get("creem");
    const result = await creem.getCheckout(body.checkoutId);
    if (!result.ok) {
      logFailure("claim", result);
      return fail(c, mapCreemFailure(result, "checkout"));
    }
    const productId = typeof result.data.product === "string" ? result.data.product : result.data.product.id;
    if (productId !== config.productId) return fail(c, "wrong_product");
    if (result.data.status !== "completed") return fail(c, "checkout_not_completed");
    const license = result.data.license_keys?.[0];
    if (!license) return fail(c, "no_license_on_checkout");
    return respond(c, await activateAndSign(config, creem, license.key, body.instanceName));
  });

  app.post("/activate", async (c) => {
    const body = await readBody(c, activateRequestSchema);
    if (!body) return fail(c, "invalid_request");
    return respond(c, await activateAndSign(c.get("config"), c.get("creem"), body.key, body.instanceName));
  });

  app.post("/validate", async (c) => {
    const payload = await readToken(c);
    if (!payload) return fail(c, "invalid_token");
    const config = c.get("config");
    const result = await c.get("creem").validateLicense(payload.key, payload.instanceId);
    if (!result.ok) {
      logFailure("validate", result, payload.key);
      return fail(c, mapCreemFailure(result, "license"));
    }
    const problem = checkLicense(result.data, config.productId, now());
    if (problem) return fail(c, problem);
    const token = await signProToken({ ...payload, iat: Math.floor(now() / 1000) }, config.signingJwk, config.kid);
    return ok(c, { token, maskedKey: maskKey(payload.key), instanceName: result.data.instance?.name ?? "", activatedAt: now() });
  });

  app.post("/deactivate", async (c) => {
    const payload = await readToken(c);
    if (!payload) return fail(c, "invalid_token");
    const result = await c.get("creem").deactivateLicense(payload.key, payload.instanceId);
    if (!result.ok) {
      logFailure("deactivate", result, payload.key);
      return fail(c, mapCreemFailure(result, "license"));
    }
    return ok(c, { deactivated: true as const });
  });

  return app;
}
