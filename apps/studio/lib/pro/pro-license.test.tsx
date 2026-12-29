// apps/studio/lib/pro/pro-license.test.tsx
// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setLocalSessionToken } from "../runtime-client";
import { REVALIDATE_INTERVAL_MS, type ProClientConfig } from "./pro-config";
import {
  ProLicenseProvider,
  useProLicense,
  type ProApi,
  type ProLicense,
} from "./pro-license";
import { clearStoredPro, readStoredPro, writeStoredPro } from "./storage";
import { publicJwkFromPrivate, signProToken } from "./token-core";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let config: ProClientConfig;
let privateJwk: JsonWebKey;
const NOW = Date.parse("2026-09-29T00:00:00Z");

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  config = {
    mode: "test",
    publicKeys: [publicJwkFromPrivate(privateJwk, "k1")],
  };
});

// Unmount every provider so a previous test's provider cannot react to the next test's storage writes.
const roots: Root[] = [];
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  localStorage.clear();
  sessionStorage.clear();
});

const token = () =>
  signProToken(
    {
      v: 1,
      key: "ABCD-1234-WXYZ",
      instanceId: "i",
      productId: "p",
      mode: "test",
      iat: 1,
    },
    privateJwk,
    "k1",
  );

function Probe({ sink }: { sink: { current: ProLicense | null } }) {
  sink.current = useProLicense();
  return null;
}

function fakeApi(overrides: Partial<ProApi> = {}): ProApi {
  const unused = vi.fn(async () => ({
    ok: false as const,
    code: "upstream_unavailable" as const,
  }));
  return {
    requestCheckout: unused,
    claimCheckout: unused,
    activateKey: unused,
    validateToken: unused,
    deactivateToken: unused,
    ...overrides,
  };
}

async function mount(api: ProApi, cfg: ProClientConfig | null = config) {
  const ref: { current: ProLicense | null } = { current: null };
  const root = createRoot(document.createElement("div"));
  roots.push(root);
  await act(async () => {
    root.render(
      <ProLicenseProvider config={cfg} api={api} now={() => NOW}>
        <Probe sink={ref} />
      </ProLicenseProvider>,
    );
  });
  // let the async verification settle
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return () => ref.current!;
}

const stored = async (lastValidatedAt = NOW) => ({
  token: await token(),
  maskedKey: "ABCD…WXYZ",
  instanceName: "n",
  activatedAt: 5,
  lastValidatedAt,
});

describe("ProLicenseProvider", () => {
  it("is free and unavailable without config, making no requests", async () => {
    const api = fakeApi();
    const pro = await mount(api, null);
    expect(pro()).toMatchObject({ available: false, tier: "free" });
    expect(api.validateToken).not.toHaveBeenCalled();
  });

  it("activates and becomes pro after verification", async () => {
    const t = await token();
    const api = fakeApi({
      activateKey: vi.fn(async () => ({
        ok: true as const,
        data: {
          token: t,
          maskedKey: "ABCD…WXYZ",
          instanceName: "n",
          activatedAt: NOW,
        },
      })),
    });
    const pro = await mount(api);
    await act(async () => void (await pro().activate("  ABCD-1234-WXYZ  ")));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(api.activateKey).toHaveBeenCalledWith(
      "ABCD-1234-WXYZ",
      expect.any(String),
    );
    expect(pro().tier).toBe("pro");
    expect(readStoredPro()?.lastValidatedAt).toBe(NOW);
  });

  it("marks a stored but unverifiable token as unverified without deleting it", async () => {
    writeStoredPro({ ...(await stored()), token: "a.b.c" });
    const pro = await mount(fakeApi());
    expect(pro()).toMatchObject({ tier: "free", unverified: true });
    expect(readStoredPro()).not.toBeNull();
  });

  it("revalidates after 7 days and downgrades on revocation", async () => {
    writeStoredPro(await stored(NOW - REVALIDATE_INTERVAL_MS));
    const api = fakeApi({
      validateToken: vi.fn(async () => ({
        ok: false as const,
        code: "license_inactive" as const,
      })),
    });
    const pro = await mount(api);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(api.validateToken).toHaveBeenCalledTimes(1);
    expect(pro().tier).toBe("free");
    expect(readStoredPro()).toBeNull();
  });

  it("keeps the license when revalidation reports invalid_token (key rotation)", async () => {
    writeStoredPro(await stored(NOW - REVALIDATE_INTERVAL_MS));
    const api = fakeApi({
      validateToken: vi.fn(async () => ({
        ok: false as const,
        code: "invalid_token" as const,
      })),
    });
    const pro = await mount(api);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(api.validateToken).toHaveBeenCalledTimes(1);
    expect(pro().tier).toBe("pro");
    expect(readStoredPro()).not.toBeNull();
  });

  it("surfaces invalid_token from a manual revalidation without clearing", async () => {
    writeStoredPro(await stored());
    const pro = await mount(
      fakeApi({
        validateToken: vi.fn(async () => ({
          ok: false as const,
          code: "invalid_token" as const,
        })),
      }),
    );
    await act(async () => void (await pro().revalidate()));
    expect(pro().error).toBe("invalid_token");
    expect(pro().tier).toBe("pro");
    expect(readStoredPro()).not.toBeNull();
  });

  it("keeps pro when revalidation fails for network reasons", async () => {
    writeStoredPro(await stored(NOW - REVALIDATE_INTERVAL_MS));
    const api = fakeApi({
      validateToken: vi.fn(async () => ({
        ok: false as const,
        code: "upstream_unavailable" as const,
      })),
    });
    const pro = await mount(api);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(pro().tier).toBe("pro");
    expect(readStoredPro()?.lastValidatedAt).toBe(NOW - REVALIDATE_INTERVAL_MS);
  });

  it("does not revalidate a fresh license", async () => {
    writeStoredPro(await stored(NOW - 1000));
    const api = fakeApi();
    await mount(api);
    expect(api.validateToken).not.toHaveBeenCalled();
  });

  it("keeps pro and reports an error when deactivation fails offline", async () => {
    writeStoredPro(await stored());
    const pro = await mount(fakeApi());
    let code: unknown;
    await act(async () => {
      code = await pro().deactivate();
    });
    expect(code).toBe("upstream_unavailable");
    expect(pro().tier).toBe("pro");
  });

  it("clears local state after a successful deactivation", async () => {
    writeStoredPro(await stored());
    const pro = await mount(
      fakeApi({
        deactivateToken: vi.fn(async () => ({
          ok: true as const,
          data: { deactivated: true as const },
        })),
      }),
    );
    await act(async () => void (await pro().deactivate()));
    expect(pro().tier).toBe("free");
    expect(readStoredPro()).toBeNull();
  });

  it("keeps a license another tab stored while deactivation was in flight", async () => {
    writeStoredPro(await stored());
    let resolve!: (
      value: Awaited<ReturnType<ProApi["deactivateToken"]>>,
    ) => void;
    const pending = new Promise<Awaited<ReturnType<ProApi["deactivateToken"]>>>(
      (r) => {
        resolve = r;
      },
    );
    const pro = await mount(fakeApi({ deactivateToken: vi.fn(() => pending) }));
    let done!: Promise<unknown>;
    await act(async () => {
      done = pro().deactivate();
    });
    const replacement = {
      ...(await stored()),
      token: await signProToken(
        {
          v: 1,
          key: "OTHER-KEY",
          instanceId: "i2",
          productId: "p",
          mode: "test",
          iat: 2,
        },
        privateJwk,
        "k1",
      ),
    };
    await act(async () => {
      writeStoredPro(replacement);
    });
    await act(async () => {
      resolve({ ok: true, data: { deactivated: true } });
      await done;
    });
    expect(readStoredPro()?.token).toBe(replacement.token);
  });

  it("becomes pro when another tab stores a license", async () => {
    const pro = await mount(fakeApi());
    expect(pro().tier).toBe("free");
    await act(async () => {
      localStorage.setItem("dabang.pro.v1", JSON.stringify(await stored()));
      window.dispatchEvent(
        new StorageEvent("storage", { key: "dabang.pro.v1" }),
      );
      await new Promise((r) => setTimeout(r, 0));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(pro().tier).toBe("pro");
  });

  it("does not write a revalidation result back after the license was cleared mid-flight", async () => {
    writeStoredPro(await stored(NOW - REVALIDATE_INTERVAL_MS));
    const fresh = await token();
    let resolve!: (value: Awaited<ReturnType<ProApi["validateToken"]>>) => void;
    const pending = new Promise<Awaited<ReturnType<ProApi["validateToken"]>>>(
      (r) => {
        resolve = r;
      },
    );
    const api = fakeApi({ validateToken: vi.fn(() => pending) });
    const pro = await mount(api);
    expect(api.validateToken).toHaveBeenCalledTimes(1);
    await act(async () => {
      clearStoredPro();
    });
    await act(async () => {
      resolve({
        ok: true,
        data: {
          token: fresh,
          maskedKey: "ABCD…WXYZ",
          instanceName: "n",
          activatedAt: NOW,
        },
      });
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(readStoredPro()).toBeNull();
    expect(pro().tier).toBe("free");
  });

  it("resets busy and reports upstream_unavailable when the api rejects", async () => {
    const pro = await mount(
      fakeApi({
        activateKey: vi.fn(async () => {
          throw new Error("boom");
        }),
      }),
    );
    let code: unknown;
    await act(async () => {
      code = await pro().activate("KEY");
    });
    expect(code).toBe("upstream_unavailable");
    expect(pro()).toMatchObject({
      busy: false,
      tier: "free",
      error: "upstream_unavailable",
    });
  });

  it("loads Pro status from Local Runtime /api/v1/license even without browser JWKS config", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/v1/license") {
        return new Response(
          JSON.stringify({
            license: {
              tier: "pro",
              mode: "prod",
              instanceId: "lki_6NOfv0A2R7Q3zYfwgVwj1M",
              maskedKey: "MIS6…6JQH",
              edition: "bundle",
              entitlements: ["pdf-pro", "image-pro", "automation-pro"],
              iat: 1700000000,
            },
            freeSavedRecipeLimit: 3,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("{}", { status: 404 });
    }) as unknown as typeof fetch;

    const ref: { current: ProLicense | null } = { current: null };
    const root = createRoot(document.createElement("div"));
    roots.push(root);
    await act(async () => {
      root.render(
        <ProLicenseProvider
          config={null}
          api={fakeApi()}
          now={() => NOW}
          localHosted
          fetchImpl={fetchMock}
        >
          <Probe sink={ref} />
        </ProLicenseProvider>,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(ref.current).toMatchObject({
      available: true,
      localHosted: true,
      localAuthRequired: false,
      tier: "pro",
      entitlements: ["pdf-pro", "image-pro", "automation-pro"],
      info: {
        maskedKey: "MIS6…6JQH",
        instanceName: "Local Runtime · lki_6NOfv0A2R7Q3zYfwgVwj1M",
      },
    });
  });

  it("recovers from 401 unauthorized in Local Runtime mode as soon as a session token is set", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        const auth = (init?.headers as Record<string, string> | undefined)
          ?.authorization;
        if (auth !== "Bearer fresh-session-tok") {
          return new Response(JSON.stringify({ error: "unauthorized" }), {
            status: 401,
          });
        }
        return new Response(
          JSON.stringify({
            license: {
              tier: "pro",
              mode: "prod",
              instanceId: "lki_ok",
              maskedKey: "MIS6…6JQH",
              entitlements: ["pdf-pro", "automation-pro"],
            },
            freeSavedRecipeLimit: 3,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    ) as unknown as typeof fetch;

    const ref: { current: ProLicense | null } = { current: null };
    const root = createRoot(document.createElement("div"));
    roots.push(root);
    await act(async () => {
      root.render(
        <ProLicenseProvider
          config={config}
          api={fakeApi()}
          now={() => NOW}
          localHosted
          fetchImpl={fetchMock}
        >
          <Probe sink={ref} />
        </ProLicenseProvider>,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(ref.current).toMatchObject({
      tier: "free",
      localAuthRequired: true,
    });

    await act(async () => {
      setLocalSessionToken("fresh-session-tok");
      await new Promise((r) => setTimeout(r, 0));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(ref.current).toMatchObject({
      tier: "pro",
      localAuthRequired: false,
      info: { maskedKey: "MIS6…6JQH" },
    });
  });
});
