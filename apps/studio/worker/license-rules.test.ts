// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { CreemLicense } from "./creem";
import { checkLicense, mapCreemFailure, maskKey } from "./license-rules";

const now = Date.parse("2026-09-29T00:00:00Z");
const base: CreemLicense = {
  id: "lic",
  product_id: "prod_pro",
  status: "active",
  key: "ABCD-1234-WXYZ",
  activation: 1,
  activation_limit: 3,
  expires_at: null,
  instance: { id: "inst", name: "n", status: "active" },
};

describe("checkLicense", () => {
  it("accepts an active lifetime license", () => {
    expect(checkLicense(base, "prod_pro", now)).toBeNull();
  });
  it.each([
    [{ product_id: "prod_other" }, "wrong_product"],
    [{ status: "disabled" as const }, "license_inactive"],
    [{ expires_at: "2026-01-01T00:00:00Z" }, "license_inactive"],
    [{ expires_at: "not-a-date" }, "license_inactive"],
    [{ instance: null }, "license_inactive"],
    [
      { instance: { id: "i", name: "n", status: "deactivated" as const } },
      "license_inactive",
    ],
  ])("rejects %j as %s", (patch, code) => {
    expect(checkLicense({ ...base, ...patch }, "prod_pro", now)).toBe(code);
  });
  it("accepts a future expiry", () => {
    expect(
      checkLicense(
        { ...base, expires_at: "2030-01-01T00:00:00Z" },
        "prod_pro",
        now,
      ),
    ).toBeNull();
  });
});

describe("maskKey", () => {
  it("keeps four characters at each end", () => {
    expect(maskKey("  ABCD-1234-WXYZ ")).toBe("ABCD…WXYZ");
  });
  it("fully masks short keys", () => {
    expect(maskKey("ABC")).toBe("••••");
  });
});

describe("mapCreemFailure", () => {
  const failure = (status: number, message = "") => ({
    ok: false as const,
    status,
    message,
    traceId: null,
  });
  it.each([
    [failure(0), "license", "upstream_unavailable"],
    [failure(503), "license", "upstream_unavailable"],
    [failure(404), "license", "invalid_key"],
    [failure(404), "checkout", "invalid_request"],
    [
      failure(403, "Activation limit reached"),
      "license",
      "activation_limit_reached",
    ],
    [failure(400, "something else"), "license", "upstream_unavailable"],
    [failure(429, "Rate limit exceeded"), "license", "upstream_unavailable"],
    [
      failure(409, "Activation limit reached"),
      "license",
      "activation_limit_reached",
    ],
    [
      failure(403, "Activation limit reached"),
      "checkout",
      "upstream_unavailable",
    ],
  ] as const)("maps %j (%s) to %s", (input, context, code) => {
    expect(mapCreemFailure(input, context)).toBe(code);
  });
});
