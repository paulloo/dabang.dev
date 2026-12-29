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
import {
  publicJwkFromPrivate,
  signProToken,
  verifyProToken,
  type ProTokenPayload,
} from "../lib/pro/token-core";
import { parseProConfig, type ProConfig, type WorkerEnv } from "./config";
import {
  createCreemClient,
  type CreemClient,
  type CreemFailure,
} from "./creem";
import { checkLicense, mapCreemFailure, maskKey } from "./license-rules";
import { fail, ok } from "./respond";

type ProEnv = {
  Bindings: WorkerEnv;
  Variables: { config: ProConfig; creem: CreemClient };
};
type Deps = {
  fetchImpl?: typeof fetch;
  now?: () => number;
  rateLimit?: "required" | "off";
};

const MAX_PRO_BODY_BYTES = 8192;

function isSameOriginBrowserRequest(request: Request): boolean {
  const secFetchSite = request.headers.get("sec-fetch-site");
  if (secFetchSite && secFetchSite.toLowerCase() === "cross-site") {
    return false;
  }
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

async function readBody<T>(c: Context, schema: ZodType<T>): Promise<T | null> {
  const contentLengthHeader = c.req.header("content-length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > MAX_PRO_BODY_BYTES) return null;
  }
  let text: string;
  try {
    text = await c.req.text();
  } catch {
    return null;
  }
  if (new TextEncoder().encode(text).byteLength > MAX_PRO_BODY_BYTES) {
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text) as unknown;
  } catch {
    return null;
  }
  const parsed = schema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

function logFailure(route: string, failure: CreemFailure, key?: string) {
  console.error("[pro]", route, {
    status: failure.status,
    traceId: failure.traceId,
    key: key ? maskKey(key) : undefined,
  });
}

function rateLimit(mode: "required" | "off"): MiddlewareHandler<ProEnv> {
  return async (c, next) => {
    if (mode === "off") {
      await next();
      return;
    }
    const limiter = c.env.PRO_RATE_LIMITER;
    if (!limiter) return fail(c, "server_misconfigured");
    const { success } = await limiter.limit({
      key: c.req.header("cf-connecting-ip") ?? "unknown",
    });
    if (!success) return fail(c, "rate_limited");
    await next();
  };
}

export function createProRoutes(deps: Deps = {}) {
  const now = deps.now ?? Date.now;
  const app = new Hono<ProEnv>();

  app.onError((error, c) => {
    console.error(
      "[pro] unhandled",
      error instanceof Error ? error.name : "error",
    );
    return fail(c, "server_misconfigured");
  });

  app.notFound((c) => fail(c, "not_found"));

  app.use("*", async (c, next) => {
    if (!isSameOriginBrowserRequest(c.req.raw)) {
      return c.json(
        {
          ok: false,
          error: {
            code: "invalid_request",
            message: "Cross-origin requests are not allowed",
          },
        },
        403,
      );
    }
    await next();
  });
  app.use("*", rateLimit(deps.rateLimit ?? "required"));
  app.use("*", async (c, next) => {
    const config = parseProConfig(c.env);
    if (!config) return fail(c, "server_misconfigured");
    c.set("config", config);
    c.set(
      "creem",
      createCreemClient({
        apiBase: config.apiBase,
        apiKey: config.apiKey,
        fetchImpl: deps.fetchImpl,
      }),
    );
    await next();
  });

  function buildSignedPayload(
    config: ProConfig,
    args: { key: string; instanceId: string; productId: string },
  ): ProTokenPayload {
    const iat = Math.floor(now() / 1000);
    const catalogEntry = config.catalogByProductId.get(args.productId);
    if (catalogEntry) {
      return {
        v: 2,
        key: args.key,
        instanceId: args.instanceId,
        productId: args.productId,
        entitlements: [...catalogEntry.entitlements],
        edition: catalogEntry.edition,
        mode: config.mode,
        iat,
      };
    }
    return {
      v: 1,
      key: args.key,
      instanceId: args.instanceId,
      productId: args.productId,
      mode: config.mode,
      iat,
    };
  }

  async function activateAndSign(
    config: ProConfig,
    creem: CreemClient,
    key: string,
    instanceName: string,
  ): Promise<Outcome<ProActivation>> {
    const result = await creem.activateLicense(key, instanceName);
    if (!result.ok) {
      logFailure("activate", result, key);
      return { ok: false, code: mapCreemFailure(result, "license") };
    }
    const problem = checkLicense(result.data, config.allowedProductIds, now());
    if (problem || !result.data.instance)
      return { ok: false, code: problem ?? "license_inactive" };
    const token = await signProToken(
      buildSignedPayload(config, {
        key: result.data.key,
        instanceId: result.data.instance.id,
        productId: result.data.product_id,
      }),
      config.signingJwk,
      config.kid,
    );
    return {
      ok: true,
      data: {
        token,
        maskedKey: maskKey(key),
        instanceName,
        activatedAt: now(),
      },
    };
  }

  async function readToken(
    c: Context<ProEnv>,
  ): Promise<ProTokenPayload | null> {
    const body = await readBody(c, tokenRequestSchema);
    if (!body) return null;
    const { signingJwk, kid, mode, previousKeys, allowedProductIds } =
      c.get("config");
    const payload = await verifyProToken(
      body.token,
      [publicJwkFromPrivate(signingJwk, kid), ...previousKeys],
      mode,
      Math.floor(now() / 1000),
    );
    if (!payload || !allowedProductIds.has(payload.productId)) return null;
    return payload;
  }

  const respond = (c: Context, outcome: Outcome<unknown>) =>
    outcome.ok ? ok(c, outcome.data) : fail(c, outcome.code);

  app.post("/checkout", async (c) => {
    // `locale` is accepted for OQ-003 but not forwarded until Creem support is confirmed.
    const body = await readBody(c, checkoutRequestSchema);
    if (!body) return fail(c, "invalid_request");
    const config = c.get("config");
    let productId = config.productId;
    if (body.product) {
      const mapped = config.skuToProductId.get(body.product);
      if (!mapped) return fail(c, "wrong_product");
      productId = mapped;
    }
    const result = await c.get("creem").createCheckout({
      productId,
      successUrl: config.successUrl,
      requestId: crypto.randomUUID(),
    });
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
    const productId =
      typeof result.data.product === "string"
        ? result.data.product
        : result.data.product.id;
    if (!config.allowedProductIds.has(productId))
      return fail(c, "wrong_product");
    if (result.data.status !== "completed")
      return fail(c, "checkout_not_completed");
    const license = result.data.license_keys?.[0];
    if (!license) return fail(c, "no_license_on_checkout");
    return respond(
      c,
      await activateAndSign(config, creem, license.key, body.instanceName),
    );
  });

  app.post("/activate", async (c) => {
    const body = await readBody(c, activateRequestSchema);
    if (!body) return fail(c, "invalid_request");
    return respond(
      c,
      await activateAndSign(
        c.get("config"),
        c.get("creem"),
        body.key,
        body.instanceName,
      ),
    );
  });

  app.post("/validate", async (c) => {
    const payload = await readToken(c);
    if (!payload) return fail(c, "invalid_token");
    const config = c.get("config");
    const result = await c
      .get("creem")
      .validateLicense(payload.key, payload.instanceId);
    if (!result.ok) {
      logFailure("validate", result, payload.key);
      return fail(c, mapCreemFailure(result, "license"));
    }
    const problem = checkLicense(result.data, config.allowedProductIds, now());
    if (problem) return fail(c, problem);
    const token = await signProToken(
      buildSignedPayload(config, {
        key: payload.key,
        instanceId: payload.instanceId,
        productId: result.data.product_id,
      }),
      config.signingJwk,
      config.kid,
    );
    return ok(c, {
      token,
      maskedKey: maskKey(payload.key),
      instanceName: result.data.instance?.name ?? "",
      activatedAt: now(),
    });
  });

  const SAFE_KIT_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
  const SAFE_KIT_FILE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;

  async function verifyBearerKitAccess(
    c: Context<ProEnv>,
    kitId: string,
  ): Promise<
    | { ok: true }
    | { ok: false; code: "invalid_token" | "wrong_product" | "invalid_request" }
  > {
    if (!SAFE_KIT_ID_RE.test(kitId)) {
      return { ok: false, code: "invalid_request" };
    }
    const auth = c.req.header("authorization") ?? "";
    const match = /^Bearer\s+(\S+)$/i.exec(auth.trim());
    if (!match?.[1]) return { ok: false, code: "invalid_token" };
    const { signingJwk, kid, mode, previousKeys, allowedProductIds } =
      c.get("config");
    const payload = await verifyProToken(
      match[1],
      [publicJwkFromPrivate(signingJwk, kid), ...previousKeys],
      mode,
      Math.floor(now() / 1000),
    );
    if (!payload || !allowedProductIds.has(payload.productId)) {
      return { ok: false, code: "invalid_token" };
    }
    // v1 legacy full-bundle tokens unlock all kits; v2 tokens require the exact kit entitlement.
    if (payload.v === 2 && !payload.entitlements.includes(kitId)) {
      return { ok: false, code: "wrong_product" };
    }
    return { ok: true };
  }

  app.get("/kits/:kitId/manifest", async (c) => {
    const kitId = c.req.param("kitId");
    const auth = await verifyBearerKitAccess(c, kitId);
    if (!auth.ok) return fail(c, auth.code);
    const bucket = c.env.PRO_KITS_BUCKET;
    if (!bucket) return fail(c, "not_found");
    const obj = await bucket.get(`kits/${kitId}/manifest.json`);
    if (!obj) return fail(c, "not_found");
    const buf = await obj.arrayBuffer();
    return new Response(buf, {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "private, no-store",
      },
    });
  });

  app.get("/kits/:kitId/files/:fileName", async (c) => {
    const kitId = c.req.param("kitId");
    const fileName = c.req.param("fileName");
    if (!SAFE_KIT_FILE_RE.test(fileName) || fileName.includes("..")) {
      return fail(c, "invalid_request");
    }
    const auth = await verifyBearerKitAccess(c, kitId);
    if (!auth.ok) return fail(c, auth.code);
    const bucket = c.env.PRO_KITS_BUCKET;
    if (!bucket) return fail(c, "not_found");
    const obj = await bucket.get(`kits/${kitId}/${fileName}`);
    if (!obj) return fail(c, "not_found");
    const buf = await obj.arrayBuffer();
    const contentType =
      obj.httpMetadata?.contentType ??
      (fileName.endsWith(".mjs") || fileName.endsWith(".js")
        ? "application/javascript; charset=utf-8"
        : fileName.endsWith(".json")
          ? "application/json; charset=utf-8"
          : "application/octet-stream");
    return new Response(buf, {
      status: 200,
      headers: {
        "content-type": contentType,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  });

  app.post("/deactivate", async (c) => {
    const payload = await readToken(c);
    if (!payload) return fail(c, "invalid_token");
    const result = await c
      .get("creem")
      .deactivateLicense(payload.key, payload.instanceId);
    if (!result.ok) {
      logFailure("deactivate", result, payload.key);
      return fail(c, mapCreemFailure(result, "license"));
    }
    return ok(c, { deactivated: true as const });
  });

  return app;
}
