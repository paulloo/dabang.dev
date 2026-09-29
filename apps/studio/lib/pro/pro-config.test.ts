import { describe, expect, it } from "vitest";
import { readProClientConfig } from "./pro-config";

const jwks = JSON.stringify({ keys: [{ kty: "EC", crv: "P-256", x: "x", y: "y", kid: "k1" }] });

describe("readProClientConfig", () => {
  it("parses a complete env", () => {
    expect(readProClientConfig({ VITE_PRO_PUBLIC_JWKS: jwks, VITE_PRO_MODE: "test" })).toEqual({
      mode: "test",
      publicKeys: [{ kty: "EC", crv: "P-256", x: "x", y: "y", kid: "k1" }],
    });
  });
  it.each([
    [{}],
    [{ VITE_PRO_PUBLIC_JWKS: jwks }],
    [{ VITE_PRO_PUBLIC_JWKS: "nope", VITE_PRO_MODE: "test" }],
    [{ VITE_PRO_PUBLIC_JWKS: jwks, VITE_PRO_MODE: "staging" }],
    [{ VITE_PRO_PUBLIC_JWKS: JSON.stringify({ keys: [] }), VITE_PRO_MODE: "test" }],
  ])("returns null for %j", (env) => {
    expect(readProClientConfig(env)).toBeNull();
  });
});
