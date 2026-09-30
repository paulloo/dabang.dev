// A sessionStorage marker survives a refresh during an in-flight claim, so a
// remount does not burn a second device slot. Storage failures degrade to
// "no marker" (the ref guard in the page still applies).
export const CLAIM_MARKER_TTL_MS = 60_000;

const keyFor = (checkoutId: string) => `dabang.pro.claiming:${checkoutId}`;

export function markClaiming(checkoutId: string, now: () => number = Date.now): void {
  try {
    window.sessionStorage.setItem(keyFor(checkoutId), String(now()));
  } catch {
    // storage unavailable: fall back to the ref-only guard
  }
}

export function hasFreshClaimMarker(checkoutId: string, now: () => number = Date.now): boolean {
  try {
    const raw = window.sessionStorage.getItem(keyFor(checkoutId));
    const startedAt = raw === null ? Number.NaN : Number(raw);
    return Number.isFinite(startedAt) && now() - startedAt < CLAIM_MARKER_TTL_MS;
  } catch {
    return false;
  }
}

export function clearClaimMarker(checkoutId: string): void {
  try {
    window.sessionStorage.removeItem(keyFor(checkoutId));
  } catch {
    // ignore
  }
}
