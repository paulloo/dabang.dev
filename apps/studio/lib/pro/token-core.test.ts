// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import {
  base64UrlDecode,
  base64UrlEncode,
  publicJwkFromPrivate,
  signProToken,
  verifyProToken,
  type ProTokenPayload,
  type PublicJwk,
} from "./token-core";

const payload: ProTokenPayload = {
  v: 1,
  key: "ABCD-1234-EFGH-5678",
  instanceId: "inst_1",
  productId: "prod_pro",
  mode: "test",
  iat: 1_790_000_000,
};

let privateJwk: JsonWebKey;
let publicKeys: PublicJwk[];

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  publicKeys = [publicJwkFromPrivate(privateJwk, "k1")];
});

describe("base64url", () => {
  it("round-trips bytes without padding", () => {
    const bytes = Uint8Array.from([0, 250, 251, 252, 253, 254, 255]);
    const text = base64UrlEncode(bytes);
    expect(text).not.toMatch(/[+/=]/);
    expect(base64UrlDecode(text)).toEqual(bytes);
  });
});

describe("pro token", () => {
  it("verifies a token it signed", async () => {
    const token = await signProToken(payload, privateJwk, "k1");
    await expect(verifyProToken(token, publicKeys, "test")).resolves.toEqual(payload);
  });

  it("rejects a tampered payload", async () => {
    const token = await signProToken(payload, privateJwk, "k1");
    const [header, , signature] = token.split(".");
    const forged = base64UrlEncode(
      new TextEncoder().encode(JSON.stringify({ ...payload, key: "STOLEN" })),
    );
    await expect(
      verifyProToken(`${header}.${forged}.${signature}`, publicKeys, "test"),
    ).resolves.toBeNull();
  });

  it("rejects an unknown kid", async () => {
    const token = await signProToken(payload, privateJwk, "other");
    await expect(verifyProToken(token, publicKeys, "test")).resolves.toBeNull();
  });

  it("rejects a token from the other mode", async () => {
    const token = await signProToken(payload, privateJwk, "k1");
    await expect(verifyProToken(token, publicKeys, "prod")).resolves.toBeNull();
  });

  it.each(["", "a.b", "a.b.c", "!!.??.**"])("rejects garbage %j", async (token) => {
    await expect(verifyProToken(token, publicKeys, "test")).resolves.toBeNull();
  });

  it("publicJwkFromPrivate drops the private scalar", () => {
    expect(publicKeys[0]).not.toHaveProperty("d");
    expect(publicKeys[0]?.kid).toBe("k1");
  });
});
