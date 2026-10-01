// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import type { WorkerEnv } from "./config";
import app from "./index";

let env: WorkerEnv;

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  env = {
    ASSETS: { fetch: async () => new Response("asset") },
    CREEM_API_KEY: "k",
    PRO_SIGNING_JWK: JSON.stringify(jwk),
    CREEM_API_BASE: "https://test-api.creem.io",
    CREEM_PRO_PRODUCT_ID: "prod_pro",
    PRO_SUCCESS_URL: "http://localhost:5173/pro/success",
    PRO_MODE: "test",
    PRO_SIGNING_KID: "k1",
  };
});

describe("worker entry", () => {
  it("returns not_found for unknown /api/pro routes", async () => {
    const res = await app.request("/api/pro/unknown", { method: "POST", body: "{}" }, env);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("returns not_found for other /api routes", async () => {
    const res = await app.request("/api/other", {}, env);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("serves everything else from assets", async () => {
    const res = await app.request("/some/page", {}, env);
    expect(await res.text()).toBe("asset");
  });
});
