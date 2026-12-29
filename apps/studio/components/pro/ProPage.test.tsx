// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@repo/i18n";
import type { ProLicense } from "../../lib/pro/pro-license";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const state: { value: ProLicense } = { value: null as unknown as ProLicense };
vi.mock("../../lib/pro/pro-license", () => ({
  useProLicense: () => state.value,
}));
const { ProPage } = await import("./ProPage");

const originalConfirm = window.confirm;

const base = (): ProLicense => ({
  available: true,
  tier: "free",
  entitlements: [],
  verifying: false,
  unverified: false,
  info: null,
  busy: false,
  error: null,
  startCheckout: vi.fn(async () => null),
  claim: vi.fn(),
  activate: vi.fn(async () => null),
  revalidate: vi.fn(async () => null),
  deactivate: vi.fn(async () => null),
});

async function render(value: ProLicense) {
  state.value = value;
  const host = document.createElement("div");
  document.body.append(host);
  await act(async () => createRoot(host).render(<ProPage />));
  return host;
}

afterEach(() => {
  document.body.innerHTML = "";
  setLocale("en");
  window.confirm = originalConfirm;
});

describe("ProPage", () => {
  it("shows unavailable and no buy button when Pro is not configured", async () => {
    const host = await render({ ...base(), available: false });
    expect(host.textContent).toContain("isn't enabled");
    expect(host.querySelector("button")).toBeNull();
  });

  it("buys with the current locale", async () => {
    const pro = base();
    const host = await render(pro);
    await act(async () =>
      [...host.querySelectorAll("button")]
        .find((b) => b.textContent === "Buy Pro")!
        .click(),
    );
    expect(pro.startCheckout).toHaveBeenCalledWith("en");
  });

  it("starts modular PDF Pro checkout when clicking Buy PDF Pro", async () => {
    const pro = base();
    const host = await render(pro);
    await act(async () =>
      [...host.querySelectorAll("button")]
        .find((b) => b.textContent === "Buy PDF Pro")!
        .click(),
    );
    expect(pro.startCheckout).toHaveBeenCalledWith("en", "pdf-pro");
  });

  it("shows the localized error for the last failure", async () => {
    const host = await render({ ...base(), error: "activation_limit_reached" });
    expect(host.querySelector("[role=alert]")?.textContent).toContain(
      "3 devices",
    );
  });

  it("shows masked key and device when active, and confirms deactivation", async () => {
    const confirm = vi.fn(() => true);
    window.confirm = confirm;
    const pro = {
      ...base(),
      tier: "pro" as const,
      info: {
        token: "t",
        maskedKey: "ABCD…WXYZ",
        instanceName: "Chrome · macOS",
        activatedAt: 1,
        lastValidatedAt: 1,
      },
    };
    const host = await render(pro);
    expect(host.textContent).toContain("ABCD…WXYZ");
    expect(host.textContent).not.toContain("Buy Pro");
    await act(async () =>
      [...host.querySelectorAll("button")]
        .find((b) => b.textContent === "Deactivate this device")!
        .click(),
    );
    expect(confirm).toHaveBeenCalled();
    expect(pro.deactivate).toHaveBeenCalled();
  });

  it("renders Session Token connect form in Local Runtime mode when unauthorized", async () => {
    const refreshLocalLicense = vi.fn(async () => {});
    const host = await render({
      ...base(),
      localHosted: true,
      localAuthRequired: true,
      refreshLocalLicense,
    });
    expect(host.textContent).toContain("Connect to Local Runtime");
    expect(host.querySelector('input[type="password"]')).not.toBeNull();
    expect(host.textContent).not.toContain("Buy Pro");
  });

  it("renders offline token import form and external web Pro links in Local Runtime free mode", async () => {
    const importOfflineToken = vi.fn(async () => null);
    const host = await render({
      ...base(),
      localHosted: true,
      localAuthRequired: false,
      importOfflineToken,
    });
    expect(host.textContent).toContain("Import offline ES256 token");
    const links = [...host.querySelectorAll("a")].map((a) =>
      a.getAttribute("href"),
    );
    expect(links).toContain("https://app.dabang.dev/pro");
    expect(links).toContain("https://app.dabang.dev/pro?kit=pdf-pro");
  });

  it("renders Local Runtime ActiveCard with Refresh and Clear local token when active", async () => {
    const confirm = vi.fn(() => true);
    window.confirm = confirm;
    const pro = {
      ...base(),
      localHosted: true,
      tier: "pro" as const,
      entitlements: ["pdf-pro", "automation-pro"],
      info: {
        token: "",
        maskedKey: "MIS6…6JQH",
        instanceName: "Local Runtime · lki_123",
        activatedAt: 1,
        lastValidatedAt: 1,
      },
    };
    const host = await render(pro);
    expect(host.textContent).toContain("MIS6…6JQH");
    expect(host.textContent).toContain("Local Runtime · lki_123");
    expect(host.textContent).toContain("pdf-pro, automation-pro");
    await act(async () =>
      [...host.querySelectorAll("button")]
        .find((b) => b.textContent === "Clear local token")!
        .click(),
    );
    expect(confirm).toHaveBeenCalled();
    expect(pro.deactivate).toHaveBeenCalled();
  });
});
