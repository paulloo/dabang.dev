import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

/**
 * Offline ES256 Pro license verification compatible with spec 017 (`token-core.ts`).
 * Reads `~/.dabang/license.json` and verifies JWS ES256 signature locally with zero network calls.
 */
const payloadSchema = z.object({
  v: z.literal(1),
  key: z.string().min(1),
  instanceId: z.string().min(1),
  productId: z.string().min(1),
  mode: z.enum(["test", "prod"]),
  iat: z.number().int().positive(),
});

const headerSchema = z.object({
  alg: z.literal("ES256"),
  kid: z.string().min(1),
});

export type ProLicenseStatus = {
  tier: "free" | "pro";
  mode?: "test" | "prod";
  instanceId?: string;
};

export type PublicJwk = JsonWebKey & { kid: string };

const KEY_ALG = { name: "ECDSA", namedCurve: "P-256" } as const;
const SIGN_ALG = { name: "ECDSA", hash: "SHA-256" } as const;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function base64UrlDecode(text: string): Uint8Array<ArrayBuffer> {
  const base64 = text.replaceAll("-", "+").replaceAll("_", "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = Buffer.from(padded, "base64");
  const copy = new Uint8Array(new ArrayBuffer(raw.byteLength));
  copy.set(raw);
  return copy;
}

export async function verifyOfflineProToken(
  token: string,
  publicKeys: readonly PublicJwk[],
  expectedMode: "test" | "prod" = "prod",
): Promise<ProLicenseStatus> {
  const parts = token.split(".");
  if (parts.length !== 3) return { tier: "free" };
  const [headerPart, payloadPart, signaturePart] = parts as [
    string,
    string,
    string,
  ];
  try {
    const header = headerSchema.safeParse(
      JSON.parse(decoder.decode(base64UrlDecode(headerPart))),
    );
    if (!header.success) return { tier: "free" };
    const jwk = publicKeys.find((k) => k.kid === header.data.kid);
    if (!jwk) return { tier: "free" };

    const payload = payloadSchema.safeParse(
      JSON.parse(decoder.decode(base64UrlDecode(payloadPart))),
    );
    if (!payload.success || payload.data.mode !== expectedMode) {
      return { tier: "free" };
    }

    const key = await crypto.subtle.importKey(
      "jwk",
      { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y },
      KEY_ALG,
      false,
      ["verify"],
    );
    const valid = await crypto.subtle.verify(
      SIGN_ALG,
      key,
      base64UrlDecode(signaturePart),
      encoder.encode(`${headerPart}.${payloadPart}`),
    );
    return valid
      ? {
          tier: "pro",
          mode: payload.data.mode,
          instanceId: payload.data.instanceId,
        }
      : { tier: "free" };
  } catch {
    return { tier: "free" };
  }
}

export async function loadOfflineLicenseStatus(
  homeDir: string,
  publicKeys: readonly PublicJwk[] = [],
  expectedMode: "test" | "prod" = "prod",
): Promise<ProLicenseStatus> {
  if (publicKeys.length === 0) return { tier: "free" };
  try {
    const raw = await readFile(path.join(homeDir, "license.json"), "utf8");
    const parsed = JSON.parse(raw) as { token?: string };
    if (typeof parsed.token !== "string") return { tier: "free" };
    return verifyOfflineProToken(parsed.token, publicKeys, expectedMode);
  } catch {
    return { tier: "free" };
  }
}
