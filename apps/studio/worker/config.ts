import { z } from "zod";
import type { AnalyticsEngineDataPoint } from "../lib/analytics-datapoint";
import { PRO_MODES, type ProMode, type PublicJwk } from "../lib/pro/token-core";

// Minimal structural types instead of @cloudflare/workers-types, so this file
// type-checks under the Studio's DOM tsconfig.
export type R2KitObject = {
  arrayBuffer(): Promise<ArrayBuffer>;
  httpMetadata?: { contentType?: string };
};

export type R2KitsBucket = {
  get(key: string): Promise<R2KitObject | null>;
};

export type WorkerEnv = {
  ASSETS: { fetch(request: Request): Promise<Response> };
  STUDIO_EVENTS?: { writeDataPoint(point: AnalyticsEngineDataPoint): void };
  PRO_KITS_BUCKET?: R2KitsBucket;
  ENVIRONMENT?: string;
  PRO_RATE_LIMITER?: {
    limit(options: { key: string }): Promise<{ success: boolean }>;
  };
  CREEM_API_KEY?: string;
  PRO_SIGNING_JWK?: string;
  CREEM_API_BASE?: string;
  CREEM_PRO_PRODUCT_ID?: string;
  PRO_SUCCESS_URL?: string;
  PRO_MODE?: string;
  PRO_SIGNING_KID?: string;
  /** Optional JSON `{ "keys": [JWK with kid] }` of retired public keys, still accepted for verification. */
  PRO_PREVIOUS_PUBLIC_JWKS?: string;
  /**
   * Optional JSON map of modular kit SKUs to Creem product IDs and ES256 v2 entitlements, e.g.:
   * `{ "pdf-pro": { "productId": "prod_pdf", "entitlements": ["pdf-pro"], "edition": "kit" } }`
   */
  PRO_PRODUCT_CATALOG_JSON?: string;
};

export type ProProductCatalogEntry = {
  sku: string;
  productId: string;
  entitlements: readonly string[];
  edition: "kit" | "bundle" | "enterprise";
};

export type ProConfig = {
  apiKey: string;
  signingJwk: JsonWebKey;
  apiBase: string;
  productId: string;
  successUrl: string;
  mode: ProMode;
  kid: string;
  previousKeys: PublicJwk[];
  /** All recognized Creem product IDs (includes default legacy `productId`). */
  allowedProductIds: ReadonlySet<string>;
  /** Extra modular catalog entries keyed by Creem `productId` (signed as JWS v2). */
  catalogByProductId: ReadonlyMap<string, ProProductCatalogEntry>;
  /** SKU -> Creem `productId` map for `/checkout` `{ product: "pdf-pro" }`. */
  skuToProductId: ReadonlyMap<string, string>;
};

const jwkJson = z
  .string()
  .min(1)
  .transform((raw, ctx) => {
    try {
      return JSON.parse(raw) as JsonWebKey;
    } catch {
      ctx.addIssue({ code: "custom", message: "not JSON" });
      return z.NEVER;
    }
  });

const publicJwk = z.object({
  kty: z.literal("EC"),
  crv: z.literal("P-256"),
  x: z.string().min(1),
  y: z.string().min(1),
  kid: z.string().min(1),
});

const previousJwks = z
  .string()
  .optional()
  .transform((raw, ctx): PublicJwk[] => {
    if (!raw?.trim()) return [];
    try {
      const parsed = z
        .object({ keys: z.array(publicJwk) })
        .safeParse(JSON.parse(raw));
      if (parsed.success) return parsed.data.keys;
    } catch {
      // fall through to the issue below
    }
    ctx.addIssue({ code: "custom", message: "invalid JWKS" });
    return z.NEVER;
  });

const catalogEntrySchema = z.object({
  productId: z.string().min(1),
  entitlements: z.array(z.string().min(1)).min(1),
  edition: z.enum(["kit", "bundle", "enterprise"]).default("kit"),
});

const productCatalogJson = z
  .string()
  .optional()
  .transform((raw, ctx): Record<string, z.infer<typeof catalogEntrySchema>> => {
    if (!raw?.trim()) return {};
    try {
      const parsed = z
        .record(z.string().min(1), catalogEntrySchema)
        .safeParse(JSON.parse(raw));
      if (parsed.success) return parsed.data;
    } catch {
      // fall through
    }
    ctx.addIssue({
      code: "custom",
      message: "invalid PRO_PRODUCT_CATALOG_JSON",
    });
    return z.NEVER;
  });

const envSchema = z.object({
  CREEM_API_KEY: z.string().min(1),
  PRO_SIGNING_JWK: jwkJson,
  CREEM_API_BASE: z.url(),
  CREEM_PRO_PRODUCT_ID: z.string().min(1),
  PRO_SUCCESS_URL: z.url(),
  PRO_MODE: z.enum(PRO_MODES),
  PRO_SIGNING_KID: z.string().min(1),
  PRO_PREVIOUS_PUBLIC_JWKS: previousJwks,
  PRO_PRODUCT_CATALOG_JSON: productCatalogJson,
});

export function parseProConfig(env: WorkerEnv): ProConfig | null {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    // Names only — never echo values, they include secrets.
    const names = parsed.error.issues.map((issue) => issue.path.join("."));
    console.error("[pro] server misconfigured; invalid env:", names);
    return null;
  }
  const env_ = parsed.data;
  const allowedProductIds = new Set<string>([env_.CREEM_PRO_PRODUCT_ID]);
  const catalogByProductId = new Map<string, ProProductCatalogEntry>();
  const skuToProductId = new Map<string, string>();
  for (const [sku, entry] of Object.entries(env_.PRO_PRODUCT_CATALOG_JSON)) {
    allowedProductIds.add(entry.productId);
    skuToProductId.set(sku, entry.productId);
    catalogByProductId.set(entry.productId, {
      sku,
      productId: entry.productId,
      entitlements: entry.entitlements,
      edition: entry.edition,
    });
  }
  return {
    apiKey: env_.CREEM_API_KEY,
    signingJwk: env_.PRO_SIGNING_JWK,
    apiBase: env_.CREEM_API_BASE.replace(/\/+$/, ""),
    productId: env_.CREEM_PRO_PRODUCT_ID,
    successUrl: env_.PRO_SUCCESS_URL,
    mode: env_.PRO_MODE,
    kid: env_.PRO_SIGNING_KID,
    previousKeys: env_.PRO_PREVIOUS_PUBLIC_JWKS,
    allowedProductIds,
    catalogByProductId,
    skuToProductId,
  };
}
