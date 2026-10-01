import { describe, expect, it } from "vitest";
import { REVALIDATE_INTERVAL_MS } from "./pro-config";
import { isRevalidateRevocation, isRevocation, shouldRevalidate } from "./license-policy";

const stored = { token: "t", maskedKey: "m", instanceName: "n", activatedAt: 0, lastValidatedAt: 1_000 };

describe("license policy", () => {
  it("revalidates only when online and the interval has passed", () => {
    expect(shouldRevalidate(stored, 1_000 + REVALIDATE_INTERVAL_MS, true)).toBe(true);
    expect(shouldRevalidate(stored, 1_000 + REVALIDATE_INTERVAL_MS - 1, true)).toBe(false);
    expect(shouldRevalidate(stored, 1_000 + REVALIDATE_INTERVAL_MS, false)).toBe(false);
  });
  it.each(["license_inactive", "invalid_key", "wrong_product", "invalid_token"] as const)("%s is a revocation", (code) => {
    expect(isRevocation(code)).toBe(true);
  });
  it.each(["upstream_unavailable", "rate_limited", "server_misconfigured", "activation_limit_reached"] as const)("%s is not", (code) => {
    expect(isRevocation(code)).toBe(false);
  });
  it("revalidation never treats invalid_token as a revocation (key rotation safety)", () => {
    expect(isRevalidateRevocation("invalid_token")).toBe(false);
    for (const code of ["license_inactive", "invalid_key", "wrong_product"] as const) expect(isRevalidateRevocation(code)).toBe(true);
  });
});
