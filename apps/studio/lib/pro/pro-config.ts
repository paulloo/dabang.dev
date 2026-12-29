import { z } from "zod";
import { PRO_MODES, type ProMode, type PublicJwk } from "./token-core";

// Keep in sync with the Creem product prices (spec: "Creem 后台配置").
export const PRO_PRICE = { amount: 39, currency: "USD" } as const;
export const PDF_PRO_PRICE = { amount: 19, currency: "USD" } as const;
export const PRO_DEVICE_LIMIT = 3;
export const REVALIDATE_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

export type ProClientConfig = { mode: ProMode; publicKeys: PublicJwk[] };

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

export function readProClientConfig(env: {
  VITE_PRO_PUBLIC_JWKS?: string;
  VITE_PRO_MODE?: string;
}): ProClientConfig | null {
  const mode = z.enum(PRO_MODES).safeParse(env.VITE_PRO_MODE);
  if (!mode.success || !env.VITE_PRO_PUBLIC_JWKS) return null;
  try {
    const jwks = jwksSchema.safeParse(JSON.parse(env.VITE_PRO_PUBLIC_JWKS));
    return jwks.success
      ? { mode: mode.data, publicKeys: jwks.data.keys }
      : null;
  } catch {
    return null;
  }
}
