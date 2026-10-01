// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { parseProConfig, type WorkerEnv } from "./config";

const assets = { fetch: async () => new Response("") };
const complete: WorkerEnv = {
  ASSETS: assets,
  CREEM_API_KEY: "creem_test_x",
  PRO_SIGNING_JWK: JSON.stringify({ kty: "EC", crv: "P-256", x: "x", y: "y", d: "d" }),
  CREEM_API_BASE: "https://test-api.creem.io",
  CREEM_PRO_PRODUCT_ID: "prod_pro",
  PRO_SUCCESS_URL: "http://localhost:5173/pro/success",
  PRO_MODE: "test",
  PRO_SIGNING_KID: "pro-test-1",
};

describe("parseProConfig", () => {
  it("maps a complete env", () => {
    expect(parseProConfig(complete)).toMatchObject({
      apiKey: "creem_test_x",
      productId: "prod_pro",
      mode: "test",
      kid: "pro-test-1",
      signingJwk: { kty: "EC", d: "d" },
    });
  });

  it("returns null and logs only the missing names", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(parseProConfig({ ...complete, CREEM_PRO_PRODUCT_ID: "" })).toBeNull();
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toContain("CREEM_PRO_PRODUCT_ID");
    expect(logged).not.toContain("creem_test_x");
    log.mockRestore();
  });

  it("rejects a non-JSON signing key", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(parseProConfig({ ...complete, PRO_SIGNING_JWK: "nope" })).toBeNull();
  });

  it("defaults previous keys to an empty list", () => {
    expect(parseProConfig(complete)?.previousKeys).toEqual([]);
  });

  it("parses previous public keys", () => {
    const old = { kty: "EC", crv: "P-256", x: "x", y: "y", kid: "old-1" };
    const config = parseProConfig({ ...complete, PRO_PREVIOUS_PUBLIC_JWKS: JSON.stringify({ keys: [old] }) });
    expect(config?.previousKeys).toEqual([old]);
  });

  it.each(["nope", JSON.stringify({ keys: [{ kty: "EC" }] })])("rejects invalid previous keys and logs names only", (raw) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(parseProConfig({ ...complete, PRO_PREVIOUS_PUBLIC_JWKS: raw })).toBeNull();
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toContain("PRO_PREVIOUS_PUBLIC_JWKS");
    expect(logged).not.toContain("kid");
    log.mockRestore();
  });
});
