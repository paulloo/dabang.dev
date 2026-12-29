import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { codeOf } from "@repo/workflow-core";
import {
  assertEntitlement,
  assertProCapability,
  clearOfflineLicense,
  hasEntitlement,
  loadOfflineLicenseStatus,
  resolveProVerifierConfig,
  saveOfflineLicenseToken,
  verifyOfflineProToken,
  type PublicJwk,
} from "./offline-verify";

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function base64UrlEncode(input: Uint8Array | string): string {
  const buf =
    typeof input === "string" ? Buffer.from(input, "utf8") : Buffer.from(input);
  return buf
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

async function generateTestKeyPairAndToken(options?: {
  mode?: "test" | "prod";
  kid?: string;
}): Promise<{ publicJwk: PublicJwk; token: string }> {
  const kid = options?.kid ?? "pro-test-1";
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const pubRaw = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const publicJwk: PublicJwk = { ...pubRaw, kid };

  const header = base64UrlEncode(JSON.stringify({ alg: "ES256", kid }));
  const payload = base64UrlEncode(
    JSON.stringify({
      v: 1,
      key: "DABANG-PRO-1234-5678",
      instanceId: "inst_abc123",
      productId: "prod_dabang_pro",
      mode: options?.mode ?? "prod",
      iat: Math.floor(Date.now() / 1000),
    }),
  );
  const sig = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    pair.privateKey,
    new TextEncoder().encode(`${header}.${payload}`),
  );
  const token = `${header}.${payload}.${base64UrlEncode(new Uint8Array(sig))}`;
  return { publicJwk, token };
}

describe("Offline ES256 Pro License Verification (017/021)", () => {
  it("verifies, persists, loads, and clears a valid ES256 token offline", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "dabang-lic-"));
    tempDirs.push(tmp);
    const { publicJwk, token } = await generateTestKeyPairAndToken({
      mode: "prod",
    });

    const initial = await loadOfflineLicenseStatus(tmp, [publicJwk], "prod");
    expect(initial.tier).toBe("free");

    const saved = await saveOfflineLicenseToken(
      tmp,
      token,
      [publicJwk],
      "prod",
    );
    expect(saved.ok).toBe(true);
    if (saved.ok) {
      expect(saved.status.tier).toBe("pro");
      expect(saved.status.instanceId).toBe("inst_abc123");
      expect(saved.status.maskedKey).toBe("DABA…5678");
    }

    const loaded = await loadOfflineLicenseStatus(tmp, [publicJwk], "prod");
    expect(loaded.tier).toBe("pro");

    // Wrong mode rejects token.
    const wrongMode = await verifyOfflineProToken(token, [publicJwk], "test");
    expect(wrongMode.tier).toBe("free");

    // Tampered token rejects without overwriting license file.
    const tampered = `${token.slice(0, -4)}XXXX`;
    const saveBad = await saveOfflineLicenseToken(
      tmp,
      tampered,
      [publicJwk],
      "prod",
    );
    expect(saveBad).toEqual({ ok: false, code: "invalid_token" });

    // Clear reverts to free and assertProCapability throws pro_required.
    await clearOfflineLicense(tmp);
    const cleared = await loadOfflineLicenseStatus(tmp, [publicJwk], "prod");
    expect(cleared.tier).toBe("free");
    expect(() => {
      try {
        assertProCapability(cleared, "watch_folder");
      } catch (err) {
        expect(codeOf(err)).toBe("pro_required");
        throw err;
      }
    }).toThrow();
  });

  it("reads JWKS and mode from env consistently with Studio pro-config", async () => {
    const { publicJwk } = await generateTestKeyPairAndToken();
    const cfg = resolveProVerifierConfig({
      DABANG_PRO_MODE: "test",
      DABANG_PRO_PUBLIC_JWKS: JSON.stringify({ keys: [publicJwk] }),
    });
    expect(cfg.expectedMode).toBe("test");
    expect(cfg.publicKeys).toHaveLength(1);
    expect(cfg.publicKeys[0]?.kid).toBe("pro-test-1");
  });

  it("verifies JWS v2 modular entitlements and enforces expiration", async () => {
    const pair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    );
    const pubRaw = await crypto.subtle.exportKey("jwk", pair.publicKey);
    const publicJwk: PublicJwk = { ...pubRaw, kid: "pro-v2-1" };

    const signPayload = async (body: Record<string, unknown>) => {
      const header = base64UrlEncode(
        JSON.stringify({ alg: "ES256", kid: "pro-v2-1" }),
      );
      const payload = base64UrlEncode(JSON.stringify(body));
      const sig = await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        pair.privateKey,
        new TextEncoder().encode(`${header}.${payload}`),
      );
      return `${header}.${payload}.${base64UrlEncode(new Uint8Array(sig))}`;
    };

    const now = Math.floor(Date.now() / 1000);
    const pdfOnlyToken = await signPayload({
      v: 2,
      key: "DABANG-PDF-9999-1111",
      instanceId: "inst_pdf_1",
      productId: "prod_pdf_pro",
      entitlements: ["pdf-pro"],
      edition: "kit",
      mode: "prod",
      iat: now,
    });

    const pdfStatus = await verifyOfflineProToken(
      pdfOnlyToken,
      [publicJwk],
      "prod",
      now,
    );
    expect(pdfStatus.tier).toBe("pro");
    expect(pdfStatus.edition).toBe("kit");
    expect(hasEntitlement(pdfStatus, "free")).toBe(true);
    expect(hasEntitlement(pdfStatus, "pdf-pro")).toBe(true);
    expect(hasEntitlement(pdfStatus, "qa-pro")).toBe(false);
    expect(() => assertEntitlement(pdfStatus, "qa-pro")).toThrow(
      /license_required/,
    );

    const expiredToken = await signPayload({
      v: 2,
      key: "DABANG-EXP-1111-2222",
      instanceId: "inst_exp",
      productId: "prod_pdf_pro",
      entitlements: ["pdf-pro"],
      edition: "kit",
      mode: "prod",
      iat: now - 3600,
      exp: now - 10,
    });
    const expStatus = await verifyOfflineProToken(
      expiredToken,
      [publicJwk],
      "prod",
      now,
    );
    expect(expStatus.tier).toBe("free");
    expect(hasEntitlement(expStatus, "pdf-pro")).toBe(false);
  });
});
