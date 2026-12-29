// @vitest-environment happy-dom
import { StrictMode, act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CLAIM_MARKER_TTL_MS } from "./claim-marker";
import type { ProLicense } from "../../lib/pro/pro-license";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const state: { value: ProLicense } = { value: null as unknown as ProLicense };
vi.mock("../../lib/pro/pro-license", () => ({
  useProLicense: () => state.value,
}));
const navigate = vi.fn();
vi.mock("@tanstack/react-router", () => ({
  Link: (p: { children: unknown }) => <a>{p.children as string}</a>,
  useNavigate: () => navigate,
}));
const { ProSuccessPage } = await import("./ProSuccessPage");

function license(
  claim: ProLicense["claim"],
  info: ProLicense["info"] = null,
): ProLicense {
  return {
    available: true,
    tier: "free",
    entitlements: [],
    verifying: false,
    unverified: false,
    info,
    busy: false,
    error: null,
    startCheckout: vi.fn(),
    claim,
    activate: vi.fn(),
    revalidate: vi.fn(),
    deactivate: vi.fn(),
  };
}

async function render(checkoutId: string | undefined, value: ProLicense) {
  state.value = value;
  const host = document.createElement("div");
  await act(async () =>
    createRoot(host).render(
      <StrictMode>
        <ProSuccessPage checkoutId={checkoutId} retryDelayMs={0} />
      </StrictMode>,
    ),
  );
  await act(async () => {
    await new Promise((r) => setTimeout(r, 5));
  });
  return host;
}

afterEach(() => {
  navigate.mockClear();
  window.history.replaceState(null, "", "/");
  window.sessionStorage.clear();
});

describe("ProSuccessPage", () => {
  it("claims exactly once under StrictMode and strips the query string via the router", async () => {
    const claim = vi.fn(async () => null);
    const host = await render("ch_1", license(claim));
    expect(claim).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(
      expect.objectContaining({ to: "/pro/success", replace: true }),
    );
    expect(host.textContent).toContain("Pro is active");
  });

  it("never claims when Pro is unavailable in this build", async () => {
    const claim = vi.fn(async () => null);
    const host = await render("ch_1", { ...license(claim), available: false });
    expect(claim).not.toHaveBeenCalled();
    expect(host.textContent).toContain("isn't enabled");
    expect(host.textContent).not.toContain("Pro is active");
  });

  it("does not show success for an unverified stored license", async () => {
    const claim = vi.fn(async () => null);
    const info = {
      token: "t",
      maskedKey: "m",
      instanceName: "n",
      activatedAt: 1,
      lastValidatedAt: 1,
    };
    const host = await render("ch_1", {
      ...license(claim, info),
      unverified: true,
    });
    expect(claim).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain("Pro is active");
    expect(host.textContent).toContain("couldn't be verified");
  });

  it("does not claim when a license is already stored", async () => {
    const claim = vi.fn(async () => null);
    await render(
      "ch_1",
      license(claim, {
        token: "t",
        maskedKey: "m",
        instanceName: "n",
        activatedAt: 1,
        lastValidatedAt: 1,
      }),
    );
    expect(claim).not.toHaveBeenCalled();
  });

  it("retries while the license is not ready, up to 3 attempts", async () => {
    const claim = vi.fn(async () => "no_license_on_checkout" as const);
    const host = await render("ch_1", license(claim));
    // Timer resolution differs per OS (Windows ~15 ms): wait for the loop
    // to settle instead of assuming a fixed delay.
    await act(async () => {
      await vi.waitFor(() => expect(claim).toHaveBeenCalledTimes(3), {
        timeout: 2000,
      });
    });
    await act(async () => {
      await vi.waitFor(() => expect(host.textContent).toContain("email"), {
        timeout: 2000,
      });
    });
  });

  it("does not retry other errors", async () => {
    const claim = vi.fn(async () => "wrong_product" as const);
    await render("ch_1", license(claim));
    expect(claim).toHaveBeenCalledTimes(1);
  });

  it("explains when opened without a checkout id", async () => {
    const claim = vi.fn();
    const host = await render(undefined, license(claim));
    expect(claim).not.toHaveBeenCalled();
    expect(host.textContent).toContain("opened by the checkout");
  });

  it("does not claim when a fresh in-flight marker exists", async () => {
    window.sessionStorage.setItem(
      "dabang.pro.claiming:ch_1",
      String(Date.now()),
    );
    const claim = vi.fn(async () => null);
    const host = await render("ch_1", license(claim));
    expect(claim).not.toHaveBeenCalled();
    expect(host.textContent).toContain("email");
    expect(host.querySelector("a")).not.toBeNull();
  });

  it("claims when the marker is stale", async () => {
    window.sessionStorage.setItem(
      "dabang.pro.claiming:ch_1",
      String(Date.now() - CLAIM_MARKER_TTL_MS - 1000),
    );
    const claim = vi.fn(async () => null);
    await render("ch_1", license(claim));
    expect(claim).toHaveBeenCalledTimes(1);
  });

  it("removes the marker after a failing claim", async () => {
    const claim = vi.fn(async () => "wrong_product" as const);
    await render("ch_1", license(claim));
    expect(
      window.sessionStorage.getItem("dabang.pro.claiming:ch_1"),
    ).toBeNull();
  });

  it("stops after unmount: no more claims and no navigation", async () => {
    let release: (v: "no_license_on_checkout") => void = () => {};
    const claim = vi.fn(
      () =>
        new Promise<"no_license_on_checkout">((r) => {
          release = r;
        }),
    );
    state.value = license(claim);
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () =>
      root.render(
        <StrictMode>
          <ProSuccessPage checkoutId="ch_1" retryDelayMs={0} />
        </StrictMode>,
      ),
    );
    await act(async () => root.unmount());
    await act(async () => {
      release("no_license_on_checkout");
      await new Promise((r) => setTimeout(r, 5));
    });
    expect(claim).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  });
});
