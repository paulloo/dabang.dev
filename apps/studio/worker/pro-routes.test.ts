// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  publicJwkFromPrivate,
  signProToken,
  verifyProToken,
} from "../lib/pro/token-core";
import type { WorkerEnv } from "./config";
import { createProRoutes } from "./pro-routes";

const NOW = Date.parse("2026-09-29T00:00:00Z");
let env: WorkerEnv;
let privateJwk: JsonWebKey;

const license = (patch: Record<string, unknown> = {}) => ({
  id: "lic",
  product_id: "prod_pro",
  status: "active",
  key: "ABCD-1234-WXYZ",
  activation: 1,
  activation_limit: 3,
  expires_at: null,
  instance: { id: "inst_1", name: "Chrome", status: "active" },
  ...patch,
});

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  env = {
    ASSETS: { fetch: async () => new Response("asset") },
    PRO_RATE_LIMITER: { limit: async () => ({ success: true }) },
    CREEM_API_KEY: "k",
    PRO_SIGNING_JWK: JSON.stringify(privateJwk),
    CREEM_API_BASE: "https://test-api.creem.io",
    CREEM_PRO_PRODUCT_ID: "prod_pro",
    PRO_SUCCESS_URL: "http://localhost:5173/pro/success",
    PRO_MODE: "test",
    PRO_SIGNING_KID: "k1",
  };
});

type Route = (url: URL, body: unknown) => { status?: number; body: unknown };

function setup(route: Route, envPatch: Partial<WorkerEnv> = {}) {
  const fetchImpl = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const reply = route(
        url,
        init?.body ? JSON.parse(String(init.body)) : undefined,
      );
      return new Response(JSON.stringify(reply.body), {
        status: reply.status ?? 200,
      });
    },
  );
  const app = createProRoutes({
    fetchImpl: fetchImpl as typeof fetch,
    now: () => NOW,
  });
  const post = (
    path: string,
    body: unknown,
    headers: Record<string, string> = {},
  ) =>
    app.request(
      path,
      {
        method: "POST",
        body: JSON.stringify(body),
        headers: { "content-type": "application/json", ...headers },
      },
      { ...env, ...envPatch },
    );
  return { post, fetchImpl };
}

const verify = (token: string) =>
  verifyProToken(token, [publicJwkFromPrivate(privateJwk, "k1")], "test");

describe("/activate", () => {
  it("returns a verifiable token and masked key", async () => {
    const { post } = setup(() => ({ body: license() }));
    const res = await post("/activate", {
      key: " ABCD-1234-WXYZ ",
      instanceName: "Chrome · macOS · 2026-09-29",
    });
    const json = (await res.json()) as {
      ok: true;
      data: { token: string; maskedKey: string };
    };
    expect(res.status).toBe(200);
    expect(json.data.maskedKey).toBe("ABCD…WXYZ");
    await expect(verify(json.data.token)).resolves.toMatchObject({
      key: "ABCD-1234-WXYZ",
      instanceId: "inst_1",
      mode: "test",
    });
  });

  it("rejects a license for another product without signing", async () => {
    const { post } = setup(() => ({
      body: license({ product_id: "prod_other" }),
    }));
    const res = await post("/activate", {
      key: "ABCD-1234-WXYZ",
      instanceName: "x",
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      ok: false,
      error: { code: "wrong_product" },
    });
  });

  it("maps a limit error", async () => {
    const { post } = setup(() => ({
      status: 403,
      body: { message: "Activation limit reached", trace_id: "t" },
    }));
    const res = await post("/activate", {
      key: "ABCD-1234-WXYZ",
      instanceName: "x",
    });
    expect(await res.json()).toMatchObject({
      error: { code: "activation_limit_reached" },
    });
  });

  it("rejects an empty key", async () => {
    const { post, fetchImpl } = setup(() => ({ body: license() }));
    const res = await post("/activate", { key: "   ", instanceName: "x" });
    expect(res.status).toBe(400);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("never logs the full key", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { post } = setup(() => ({
      status: 500,
      body: { message: "boom", trace_id: "tr" },
    }));
    await post("/activate", { key: "ABCD-1234-WXYZ", instanceName: "x" });
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain("ABCD-1234-WXYZ");
    log.mockRestore();
  });
});

describe("/claim", () => {
  const checkout = (patch: Record<string, unknown> = {}) => ({
    id: "ch_1",
    status: "completed",
    product: { id: "prod_pro" },
    license_keys: [license()],
    ...patch,
  });
  const route =
    (checkoutBody: unknown): Route =>
    (url) =>
      url.pathname === "/v1/checkouts"
        ? { body: checkoutBody }
        : { body: license() };

  it("activates the key from a completed checkout", async () => {
    const { post, fetchImpl } = setup(route(checkout()));
    const res = await post("/claim", { checkoutId: "ch_1", instanceName: "x" });
    expect(res.status).toBe(200);
    expect(String(fetchImpl.mock.calls[1]?.[0])).toContain(
      "/v1/licenses/activate",
    );
  });

  it.each([
    [checkout({ status: "pending" }), "checkout_not_completed"],
    [checkout({ product: "prod_other" }), "wrong_product"],
    [checkout({ license_keys: [] }), "no_license_on_checkout"],
  ])("rejects %j with %s", async (body, code) => {
    const { post } = setup(route(body));
    const res = await post("/claim", { checkoutId: "ch_1", instanceName: "x" });
    expect(await res.json()).toMatchObject({ error: { code } });
  });
});

describe("/validate and /deactivate", () => {
  const token = () =>
    signProToken(
      {
        v: 1,
        key: "ABCD-1234-WXYZ",
        instanceId: "inst_1",
        productId: "prod_pro",
        mode: "test",
        iat: 1,
      },
      privateJwk,
      "k1",
    );

  it("re-signs a valid token with a fresh iat", async () => {
    const { post } = setup(() => ({ body: license() }));
    const res = await post("/validate", { token: await token() });
    const json = (await res.json()) as { data: { token: string } };
    await expect(verify(json.data.token)).resolves.toMatchObject({
      iat: Math.floor(NOW / 1000),
    });
  });

  it("reports a disabled license as license_inactive", async () => {
    const { post } = setup(() => ({ body: license({ status: "disabled" }) }));
    const res = await post("/validate", { token: await token() });
    expect(await res.json()).toMatchObject({
      error: { code: "license_inactive" },
    });
  });

  it("rejects an unsigned token before calling Creem", async () => {
    const { post, fetchImpl } = setup(() => ({ body: license() }));
    const res = await post("/deactivate", { token: "a.b.c" });
    expect(res.status).toBe(401);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends key and instance_id to Creem", async () => {
    const bodies: unknown[] = [];
    const { post } = setup((_url, body) => {
      bodies.push(body);
      return { body: license() };
    });
    await post("/validate", { token: await token() });
    await post("/deactivate", { token: await token() });
    expect(bodies).toEqual([
      { key: "ABCD-1234-WXYZ", instance_id: "inst_1" },
      { key: "ABCD-1234-WXYZ", instance_id: "inst_1" },
    ]);
  });

  it("rejects a token signed for another mode without calling Creem", async () => {
    const prod = await signProToken(
      {
        v: 1,
        key: "ABCD-1234-WXYZ",
        instanceId: "inst_1",
        productId: "prod_pro",
        mode: "prod",
        iat: 1,
      },
      privateJwk,
      "k1",
    );
    const { post, fetchImpl } = setup(() => ({ body: license() }));
    const res = await post("/validate", { token: prod });
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({
      error: { code: "invalid_token" },
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("maps a Creem 503 on validate to upstream_unavailable", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { post } = setup(() => ({ status: 503, body: { message: "down" } }));
    const res = await post("/validate", { token: await token() });
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({
      error: { code: "upstream_unavailable" },
    });
  });

  async function oldKeyToken() {
    const pair = (await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;
    const oldPrivate = await crypto.subtle.exportKey("jwk", pair.privateKey);
    const signed = await signProToken(
      {
        v: 1,
        key: "ABCD-1234-WXYZ",
        instanceId: "inst_1",
        productId: "prod_pro",
        mode: "test",
        iat: 1,
      },
      oldPrivate,
      "old-1",
    );
    return { signed, oldPublic: publicJwkFromPrivate(oldPrivate, "old-1") };
  }

  it("accepts a token signed by a listed previous key and re-signs with the current kid", async () => {
    const { signed, oldPublic } = await oldKeyToken();
    const { post } = setup(() => ({ body: license() }), {
      PRO_PREVIOUS_PUBLIC_JWKS: JSON.stringify({ keys: [oldPublic] }),
    });
    const res = await post("/validate", { token: signed });
    const json = (await res.json()) as { data: { token: string } };
    expect(res.status).toBe(200);
    expect(
      JSON.parse(
        atob(
          json.data.token
            .split(".")[0]!
            .replaceAll("-", "+")
            .replaceAll("_", "/"),
        ),
      ),
    ).toMatchObject({ kid: "k1" });
    await expect(verify(json.data.token)).resolves.not.toBeNull();
  });

  it("rejects a token signed by an unlisted old key", async () => {
    const { signed } = await oldKeyToken();
    const { post, fetchImpl } = setup(() => ({ body: license() }));
    const res = await post("/validate", { token: signed });
    expect(res.status).toBe(401);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("deactivates", async () => {
    const { post } = setup(() => ({
      body: license({
        instance: { id: "inst_1", name: "n", status: "deactivated" },
      }),
    }));
    const res = await post("/deactivate", { token: await token() });
    expect(await res.json()).toEqual({ ok: true, data: { deactivated: true } });
  });
});

describe("guards", () => {
  it("returns server_misconfigured when env is incomplete", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { post } = setup(() => ({ body: {} }), { CREEM_PRO_PRODUCT_ID: "" });
    const res = await post("/checkout", {});
    expect(res.status).toBe(500);
  });

  it("returns rate_limited when the limiter says no", async () => {
    const { post } = setup(() => ({ body: {} }), {
      PRO_RATE_LIMITER: { limit: async () => ({ success: false }) },
    });
    const res = await post("/checkout", {});
    expect(res.status).toBe(429);
  });

  it("keys the limiter by client ip and skips Creem when denied", async () => {
    const limit = vi.fn(async () => ({ success: false }));
    const { fetchImpl, app } = (() => {
      const s = setup(() => ({ body: {} }), { PRO_RATE_LIMITER: { limit } });
      return { fetchImpl: s.fetchImpl, app: s };
    })();
    const res = await app.post(
      "/checkout",
      {},
      { "cf-connecting-ip": "1.2.3.4" },
    );
    expect(res.status).toBe(429);
    expect(limit).toHaveBeenCalledWith({ key: "1.2.3.4" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("returns server_misconfigured without a token when signing throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { post } = setup(() => ({ body: license() }), {
      PRO_SIGNING_JWK: JSON.stringify({}),
    });
    const res = await post("/activate", {
      key: "ABCD-1234-WXYZ",
      instanceName: "x",
    });
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).toContain("server_misconfigured");
    expect(text).not.toContain("token");
  });

  it("creates a checkout", async () => {
    const { post } = setup(() => ({
      body: { id: "ch_1", checkout_url: "https://checkout.creem.io/ch_1" },
    }));
    const res = await post("/checkout", { locale: "zh" });
    expect(await res.json()).toEqual({
      ok: true,
      data: { checkoutUrl: "https://checkout.creem.io/ch_1" },
    });
  });

  it("rejects cross-origin browser requests before hitting Creem", async () => {
    const { post, fetchImpl } = setup(() => ({ body: {} }));
    const res = await post(
      "/checkout",
      {},
      { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
    );
    expect(res.status).toBe(403);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects tokens signed for a different productId on /deactivate without calling Creem", async () => {
    const wrongProductToken = await signProToken(
      {
        v: 1,
        key: "ABCD-1234-WXYZ",
        instanceId: "inst_1",
        productId: "prod_other",
        mode: "test",
        iat: 1,
      },
      privateJwk,
      "k1",
    );
    const { post, fetchImpl } = setup(() => ({ body: license() }));
    const res = await post("/deactivate", { token: wrongProductToken });
    expect(res.status).toBe(401);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("supports modular PRO_PRODUCT_CATALOG_JSON checkout and signs JWS v2 entitlements", async () => {
    const catalogJson = JSON.stringify({
      "pdf-pro": {
        productId: "prod_pdf_pro",
        entitlements: ["pdf-pro"],
        edition: "kit",
      },
    });
    const seenCheckoutBodies: unknown[] = [];
    const { post } = setup(
      (url, body) => {
        if (url.pathname === "/v1/checkouts") {
          seenCheckoutBodies.push(body);
          return {
            body: {
              id: "ch_pdf",
              checkout_url: "https://checkout.creem.io/ch_pdf",
            },
          };
        }
        return { body: license({ product_id: "prod_pdf_pro" }) };
      },
      { PRO_PRODUCT_CATALOG_JSON: catalogJson },
    );

    const checkoutRes = await post("/checkout", { product: "pdf-pro" });
    expect(checkoutRes.status).toBe(200);
    expect(seenCheckoutBodies[0]).toMatchObject({ product_id: "prod_pdf_pro" });

    const badSku = await post("/checkout", { product: "unknown-kit" });
    expect(badSku.status).toBe(409);

    const actRes = await post("/activate", {
      key: "PDFP-1234-WXYZ",
      instanceName: "CLI",
    });
    expect(actRes.status).toBe(200);
    const json = (await actRes.json()) as { ok: true; data: { token: string } };
    const decoded = await verify(json.data.token);
    expect(decoded).toMatchObject({
      v: 2,
      productId: "prod_pdf_pro",
      entitlements: ["pdf-pro"],
      edition: "kit",
      mode: "test",
    });
  });

  it("serves authenticated R2 Pro kit manifests & files only to entitled ES256 tokens", async () => {
    const catalogJson = JSON.stringify({
      "pdf-pro": {
        productId: "prod_pdf_pro",
        entitlements: ["pdf-pro"],
        edition: "kit",
      },
      "qa-pro": {
        productId: "prod_qa_pro",
        entitlements: ["qa-pro"],
        edition: "kit",
      },
    });
    const objects = new Map<string, string>([
      [
        "kits/pdf-pro/manifest.json",
        JSON.stringify({
          schemaVersion: 1,
          id: "pdf-pro",
          version: "0.2.0",
          files: [{ name: "index.mjs", sha256: "abc" }],
        }),
      ],
      [
        "kits/pdf-pro/index.mjs",
        "export const kitManifest = { schemaVersion: 1 };",
      ],
    ]);
    const bucket = {
      get: async (key: string) => {
        const text = objects.get(key);
        if (!text) return null;
        return {
          arrayBuffer: async () => new TextEncoder().encode(text).buffer,
        };
      },
    };
    const app = createProRoutes({ now: () => NOW });
    const getKit = (p: string, auth?: string) =>
      app.request(
        p,
        {
          method: "GET",
          headers: auth ? { authorization: `Bearer ${auth}` } : {},
        },
        {
          ...env,
          PRO_PRODUCT_CATALOG_JSON: catalogJson,
          PRO_KITS_BUCKET: bucket,
        },
      );

    // 1) Missing token -> 401
    expect((await getKit("/kits/pdf-pro/manifest")).status).toBe(401);

    // 2) Token with qa-pro entitlement only -> 409 wrong_product
    const qaToken = await signProToken(
      {
        v: 2,
        key: "QAP-1234-WXYZ",
        instanceId: "inst_qa",
        productId: "prod_qa_pro",
        entitlements: ["qa-pro"],
        edition: "kit",
        mode: "test",
        iat: Math.floor(NOW / 1000),
      },
      privateJwk,
      "k1",
    );
    expect((await getKit("/kits/pdf-pro/manifest", qaToken)).status).toBe(409);

    // 3) Token with pdf-pro entitlement -> 200 manifest & file
    const pdfToken = await signProToken(
      {
        v: 2,
        key: "PDFP-1234-WXYZ",
        instanceId: "inst_pdf",
        productId: "prod_pdf_pro",
        entitlements: ["pdf-pro"],
        edition: "kit",
        mode: "test",
        iat: Math.floor(NOW / 1000),
      },
      privateJwk,
      "k1",
    );
    const mRes = await getKit("/kits/pdf-pro/manifest", pdfToken);
    expect(mRes.status).toBe(200);
    expect(await mRes.json()).toMatchObject({
      id: "pdf-pro",
      version: "0.2.0",
    });

    const fRes = await getKit("/kits/pdf-pro/files/index.mjs", pdfToken);
    expect(fRes.status).toBe(200);
    expect(await fRes.text()).toContain("kitManifest");

    // 4) Reject invalid filename traversal
    expect(
      (await getKit("/kits/pdf-pro/files/..secret.mjs", pdfToken)).status,
    ).toBe(400);
  });
});
