import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { failure, type CapabilityEntitlement } from "@repo/workflow-core";
import { z } from "zod";

/**
 * Offline ES256 Pro license verification compatible with spec 017 (`token-core.ts`)
 * and Dabang Local Modular Kit Entitlements (JWS v2).
 * Reads `~/.dabang/license.json` and verifies JWS ES256 signature locally with zero network calls.
 */
export const LEGACY_V1_ENTITLEMENTS: readonly CapabilityEntitlement[] = [
  "pdf-pro",
  "image-pro",
  "video-pro",
  "qa-pro",
  "automation-pro",
] as const;

const payloadV1Schema = z.object({
  v: z.literal(1),
  key: z.string().min(1),
  instanceId: z.string().min(1),
  productId: z.string().min(1),
  mode: z.enum(["test", "prod"]),
  iat: z.number().int().positive(),
});

const payloadV2Schema = z.object({
  v: z.literal(2),
  key: z.string().min(1),
  instanceId: z.string().min(1),
  productId: z.string().min(1),
  entitlements: z.array(z.string().min(1)).min(1),
  edition: z.enum(["kit", "bundle", "enterprise"]).default("kit"),
  mode: z.enum(["test", "prod"]),
  iat: z.number().int().positive(),
  exp: z.number().int().positive().optional(),
});

const payloadSchema = z.discriminatedUnion("v", [
  payloadV1Schema,
  payloadV2Schema,
]);

const headerSchema = z.object({
  alg: z.literal("ES256"),
  kid: z.string().min(1),
});

const jwksSchema = z.object({
  keys: z
    .array(
      z.object({
        kty: z.literal("EC"),
        crv: z.literal("P-256"),
        x: z.string().min(1),
        y: z.string().min(1),
        kid: z.string().min(1),
      }),
    )
    .min(1),
});

export const FREE_SAVED_RECIPE_LIMIT = 3;

export type ProFeature =
  | "unlimited_recipes"
  | "recipe_pack_sync"
  | "watch_folder"
  | "cron_schedule"
  | "visual_recipe_edit";

export type ProLicenseStatus = {
  tier: "free" | "pro";
  mode?: "test" | "prod";
  instanceId?: string;
  maskedKey?: string;
  productId?: string;
  edition?: "kit" | "bundle" | "enterprise";
  entitlements?: readonly string[];
  iat?: number;
  exp?: number;
};

export type PublicJwk = JsonWebKey & { kid: string };

export type ProVerifierConfig = {
  publicKeys: readonly PublicJwk[];
  expectedMode: "test" | "prod";
};

const KEY_ALG = { name: "ECDSA", namedCurve: "P-256" } as const;
const SIGN_ALG = { name: "ECDSA", hash: "SHA-256" } as const;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function freeStatus(): ProLicenseStatus {
  return { tier: "free", entitlements: [] };
}

function base64UrlDecode(text: string): Uint8Array<ArrayBuffer> {
  const base64 = text.replaceAll("-", "+").replaceAll("_", "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = Buffer.from(padded, "base64");
  const copy = new Uint8Array(new ArrayBuffer(raw.byteLength));
  copy.set(raw);
  return copy;
}

function maskLicenseKey(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 8) return "****";
  return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`;
}

/**
 * Public ES256 verification key for official Dabang Local Pro (prod).
 * Contains only public curve coordinates (x, y) — safe to ship in open source.
 */
export const DEFAULT_PROD_PUBLIC_KEYS: readonly PublicJwk[] = [
  {
    kty: "EC",
    crv: "P-256",
    x: "peMaoI7OjFhv1Rkmyu9WQibyC2otXRC2hztY-KBoQFo",
    y: "OcY1rSMArXDKK_kYLWxQAnLEa7srX7txBbecnkwHPWE",
    kid: "pro-prod-1",
  },
];

/**
 * Resolves ES256 public verification keys from env (`DABANG_PRO_PUBLIC_JWKS` or `VITE_PRO_PUBLIC_JWKS`)
 * using the exact same JWKS format as `apps/studio/lib/pro/pro-config.ts`.
 * Falls back to the built-in official production public key in `prod` mode.
 */
export function resolveProVerifierConfig(
  env: NodeJS.ProcessEnv = process.env,
): ProVerifierConfig {
  const rawMode = (env.DABANG_PRO_MODE ?? env.VITE_PRO_MODE ?? "prod").trim();
  const expectedMode: "test" | "prod" = rawMode === "test" ? "test" : "prod";
  const rawJwks = (
    env.DABANG_PRO_PUBLIC_JWKS ??
    env.VITE_PRO_PUBLIC_JWKS ??
    ""
  ).trim();
  if (!rawJwks) {
    return {
      publicKeys: expectedMode === "prod" ? DEFAULT_PROD_PUBLIC_KEYS : [],
      expectedMode,
    };
  }
  try {
    const parsed = jwksSchema.safeParse(JSON.parse(rawJwks));
    if (!parsed.success) return { publicKeys: [], expectedMode };
    return { publicKeys: parsed.data.keys, expectedMode };
  } catch {
    return { publicKeys: [], expectedMode };
  }
}

export async function verifyOfflineProToken(
  token: string,
  publicKeys: readonly PublicJwk[],
  expectedMode: "test" | "prod" = "prod",
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<ProLicenseStatus> {
  const parts = token.trim().split(".");
  if (parts.length !== 3) return freeStatus();
  const [headerPart, payloadPart, signaturePart] = parts as [
    string,
    string,
    string,
  ];
  try {
    const header = headerSchema.safeParse(
      JSON.parse(decoder.decode(base64UrlDecode(headerPart))),
    );
    if (!header.success) return freeStatus();
    const jwk = publicKeys.find((k) => k.kid === header.data.kid);
    if (!jwk) return freeStatus();

    const payload = payloadSchema.safeParse(
      JSON.parse(decoder.decode(base64UrlDecode(payloadPart))),
    );
    if (!payload.success || payload.data.mode !== expectedMode) {
      return freeStatus();
    }

    if (
      payload.data.v === 2 &&
      payload.data.exp !== undefined &&
      nowSeconds > payload.data.exp
    ) {
      return freeStatus();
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
    if (!valid) return freeStatus();

    if (payload.data.v === 1) {
      return {
        tier: "pro",
        mode: payload.data.mode,
        instanceId: payload.data.instanceId,
        maskedKey: maskLicenseKey(payload.data.key),
        productId: payload.data.productId,
        edition: "bundle",
        entitlements: [...LEGACY_V1_ENTITLEMENTS],
        iat: payload.data.iat,
      };
    }

    return {
      tier: "pro",
      mode: payload.data.mode,
      instanceId: payload.data.instanceId,
      maskedKey: maskLicenseKey(payload.data.key),
      productId: payload.data.productId,
      edition: payload.data.edition,
      entitlements: [...new Set(payload.data.entitlements)],
      iat: payload.data.iat,
      ...(payload.data.exp !== undefined ? { exp: payload.data.exp } : {}),
    };
  } catch {
    return freeStatus();
  }
}

export function licenseFilePath(homeDir: string): string {
  return path.join(homeDir, "license.json");
}

export async function loadOfflineLicenseStatus(
  homeDir: string,
  publicKeys?: readonly PublicJwk[],
  expectedMode?: "test" | "prod",
): Promise<ProLicenseStatus> {
  const fallback = resolveProVerifierConfig();
  const keys = publicKeys ?? fallback.publicKeys;
  const mode = expectedMode ?? fallback.expectedMode;
  if (keys.length === 0) return freeStatus();
  try {
    const raw = await readFile(licenseFilePath(homeDir), "utf8");
    const parsed = JSON.parse(raw) as { token?: string };
    if (typeof parsed.token !== "string") return freeStatus();
    return verifyOfflineProToken(parsed.token, keys, mode);
  } catch {
    return freeStatus();
  }
}

/**
 * Verifies an ES256 Pro JWS token (v1 or v2) offline and persists it to `~/.dabang/license.json` (0600).
 * Rejects forged, expired, malformed, or wrong-mode tokens without touching disk.
 */
export async function saveOfflineLicenseToken(
  homeDir: string,
  token: string,
  publicKeys?: readonly PublicJwk[],
  expectedMode?: "test" | "prod",
): Promise<
  | { ok: true; status: ProLicenseStatus }
  | { ok: false; code: "invalid_token" | "verifier_unconfigured" }
> {
  const fallback = resolveProVerifierConfig();
  const keys = publicKeys ?? fallback.publicKeys;
  const mode = expectedMode ?? fallback.expectedMode;
  if (keys.length === 0) {
    return { ok: false, code: "verifier_unconfigured" };
  }
  const status = await verifyOfflineProToken(token, keys, mode);
  if (status.tier !== "pro") {
    return { ok: false, code: "invalid_token" };
  }
  await mkdir(homeDir, { recursive: true });
  const target = licenseFilePath(homeDir);
  await writeFile(
    target,
    JSON.stringify(
      {
        token: token.trim(),
        savedAt: new Date().toISOString(),
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );
  try {
    await chmod(target, 0o600);
  } catch {
    // chmod is best-effort on Windows.
  }
  return { ok: true, status };
}

export async function clearOfflineLicense(homeDir: string): Promise<void> {
  await rm(licenseFilePath(homeDir), { force: true });
}

export function isProActive(status: ProLicenseStatus): boolean {
  return status.tier === "pro";
}

export function hasEntitlement(
  status: ProLicenseStatus,
  entitlement: CapabilityEntitlement | string,
): boolean {
  if (entitlement === "free") return true;
  if (status.tier !== "pro") return false;
  if (!status.entitlements) {
    // Backward compatibility for synthetic `{ tier: "pro" }` stubs in existing tests.
    return true;
  }
  return status.entitlements.includes(entitlement);
}

export function assertEntitlement(
  status: ProLicenseStatus,
  entitlement: CapabilityEntitlement | string,
): void {
  if (!hasEntitlement(status, entitlement)) {
    throw failure("license_required");
  }
}

export function assertProCapability(
  status: ProLicenseStatus,
  feature: ProFeature,
): void {
  if (!hasEntitlement(status, "automation-pro") && feature) {
    throw failure("pro_required");
  }
}
