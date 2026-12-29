// Shared by the Studio Worker (signing) and the browser (offline verification).
// Only WebCrypto + zod, so it runs unchanged in both runtimes.
import { z } from "zod";

export const PRO_MODES = ["test", "prod"] as const;
export type ProMode = (typeof PRO_MODES)[number];

const payloadV1Schema = z.object({
  v: z.literal(1),
  key: z.string().min(1),
  instanceId: z.string().min(1),
  productId: z.string().min(1),
  mode: z.enum(PRO_MODES),
  iat: z.number().int().positive(),
});

const payloadV2Schema = z.object({
  v: z.literal(2),
  key: z.string().min(1),
  instanceId: z.string().min(1),
  productId: z.string().min(1),
  entitlements: z.array(z.string().min(1)).min(1),
  edition: z.enum(["kit", "bundle", "enterprise"]).default("kit"),
  mode: z.enum(PRO_MODES),
  iat: z.number().int().positive(),
  exp: z.number().int().positive().optional(),
});

const payloadSchema = z.discriminatedUnion("v", [
  payloadV1Schema,
  payloadV2Schema,
]);
export type ProTokenPayload = z.infer<typeof payloadSchema>;

const headerSchema = z.object({
  alg: z.literal("ES256"),
  kid: z.string().min(1),
});

export type PublicJwk = JsonWebKey & { kid: string };

const KEY_ALG = { name: "ECDSA", namedCurve: "P-256" } as const;
// WebCrypto's ECDSA output is IEEE P1363 (r || s) — exactly what JWS ES256 expects.
const SIGN_ALG = { name: "ECDSA", hash: "SHA-256" } as const;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export function base64UrlDecode(text: string): Uint8Array<ArrayBuffer> {
  const base64 = text.replaceAll("-", "+").replaceAll("_", "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const decoded = atob(padded);
  const buffer = new ArrayBuffer(decoded.length);
  const view = new Uint8Array(buffer);
  for (let i = 0; i < decoded.length; i++) {
    view[i] = decoded.charCodeAt(i);
  }
  return view;
}

function encodeJson(value: unknown): string {
  return base64UrlEncode(encoder.encode(JSON.stringify(value)));
}

function decodeJson(segment: string): unknown {
  try {
    return JSON.parse(decoder.decode(base64UrlDecode(segment)));
  } catch {
    return null;
  }
}

// importKey rejects JWKs whose key_ops/use/ext disagree with the requested
// usage, so strip everything but the curve coordinates.
function toPublicKeyJwk(jwk: JsonWebKey): JsonWebKey {
  return { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
}

export function publicJwkFromPrivate(jwk: JsonWebKey, kid: string): PublicJwk {
  return { ...toPublicKeyJwk(jwk), kid };
}

export async function signProToken(
  payload: ProTokenPayload,
  privateJwk: JsonWebKey,
  kid: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "jwk",
    { ...toPublicKeyJwk(privateJwk), d: privateJwk.d },
    KEY_ALG,
    false,
    ["sign"],
  );
  const signingInput = `${encodeJson({ alg: "ES256", kid })}.${encodeJson(payload)}`;
  const signature = await crypto.subtle.sign(
    SIGN_ALG,
    key,
    encoder.encode(signingInput),
  );
  return `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;
}

export async function verifyProToken(
  token: string,
  publicKeys: readonly PublicJwk[],
  expectedMode: ProMode,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<ProTokenPayload | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerPart, payloadPart, signaturePart] = parts as [
    string,
    string,
    string,
  ];

  const header = headerSchema.safeParse(decodeJson(headerPart));
  if (!header.success) return null;
  const jwk = publicKeys.find((candidate) => candidate.kid === header.data.kid);
  if (!jwk) return null;
  const payload = payloadSchema.safeParse(decodeJson(payloadPart));
  if (!payload.success || payload.data.mode !== expectedMode) return null;
  if (
    payload.data.v === 2 &&
    payload.data.exp !== undefined &&
    nowSeconds > payload.data.exp
  ) {
    return null;
  }

  try {
    const key = await crypto.subtle.importKey(
      "jwk",
      toPublicKeyJwk(jwk),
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
    return valid ? payload.data : null;
  } catch {
    return null;
  }
}
