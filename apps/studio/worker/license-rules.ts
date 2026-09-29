import type { ProErrorCode } from "../lib/pro/protocol";
import type { CreemFailure, CreemLicense } from "./creem";

export function checkLicense(license: CreemLicense, productId: string, now: number): ProErrorCode | null {
  if (license.product_id !== productId) return "wrong_product";
  if (license.status !== "active") return "license_inactive";
  if (license.expires_at && Date.parse(license.expires_at) <= now) return "license_inactive";
  if (license.instance?.status !== "active") return "license_inactive";
  return null;
}

export function maskKey(key: string): string {
  const trimmed = key.trim();
  return trimmed.length <= 8 ? "••••" : `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`;
}

// Creem does not document the activation-limit error body (spec OQ-002); match
// on the message until verified in test mode, then tighten this.
const LIMIT_PATTERN = /limit/i;
const LIMIT_STATUSES = new Set([400, 403, 409, 422]);

export function mapCreemFailure(failure: CreemFailure, context: "license" | "checkout"): ProErrorCode {
  if (failure.status === 0 || failure.status >= 500 || failure.status === 429) return "upstream_unavailable";
  if (failure.status === 404) return context === "license" ? "invalid_key" : "invalid_request";
  // Status gate keeps Creem's own rate-limit messages from matching /limit/.
  if (context === "license" && LIMIT_STATUSES.has(failure.status) && LIMIT_PATTERN.test(failure.message)) {
    return "activation_limit_reached";
  }
  return "upstream_unavailable";
}
