import { REVALIDATE_INTERVAL_MS } from "./pro-config";
import type { ProErrorCode } from "./protocol";
import type { StoredPro } from "./storage";

export function shouldRevalidate(stored: StoredPro, now: number, online: boolean): boolean {
  return online && now - stored.lastValidatedAt >= REVALIDATE_INTERVAL_MS;
}

// Only answers that prove the license is gone downgrade a paying user;
// anything that could be a network or server hiccup keeps Pro.
const REVOCATIONS: ReadonlySet<ProErrorCode> = new Set(["license_inactive", "invalid_key", "wrong_product", "invalid_token"]);

export function isRevocation(code: ProErrorCode): boolean {
  return REVOCATIONS.has(code);
}

// A token that verified locally but fails server-side is most likely a rotated
// signing key, not a revoked license, so revalidation must not downgrade on it.
const REVALIDATE_REVOCATIONS: ReadonlySet<ProErrorCode> = new Set(["license_inactive", "invalid_key", "wrong_product"]);

export function isRevalidateRevocation(code: ProErrorCode): boolean {
  return REVALIDATE_REVOCATIONS.has(code);
}
