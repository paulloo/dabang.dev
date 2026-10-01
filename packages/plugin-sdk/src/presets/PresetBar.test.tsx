// packages/plugin-sdk/src/presets/PresetBar.test.tsx
// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { setLocale } from "@repo/i18n";
import { EntitlementProvider, type Tier } from "../entitlement";
import { createMemoryPresetStore } from "./memory-store";
import { PresetBar } from "./PresetBar";
import { usePresets } from "./use-presets";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const schema = z.object({ q: z.number() });

function Harness({ current, onApply, onSaved }: { current: { q: number }; onApply: (o: { q: number }) => void; onSaved?: (o: { q: number }) => void }) {
  const api = usePresets({ namespace: "ns", schema, optionsVersion: 1, store: STORE });
  LAST_API = api;
  return <PresetBar api={api} current={current} onApply={onApply} onSaved={onSaved} exportFileName="x.json" />;
}
let STORE = createMemoryPresetStore(true);
let LAST_API: ReturnType<typeof usePresets<{ q: number }>>;

async function mount(tier: Tier, props: Parameters<typeof Harness>[0]) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <EntitlementProvider value={{ tier, upgradeHref: "/pro" }}>
        <Harness {...props} />
      </EntitlementProvider>,
    );
  });
  return host;
}

const button = (host: HTMLElement, text: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(text)) as HTMLButtonElement;

async function saveAs(host: HTMLElement, name: string) {
  await act(async () => button(host, "Save as new").click());
  const input = host.querySelector<HTMLInputElement>("input[type=text]")!;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, name);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => host.querySelector<HTMLFormElement>("form")!.requestSubmit());
}

afterEach(() => {
  document.body.innerHTML = "";
  STORE = createMemoryPresetStore(true);
  setLocale("en");
});

describe("PresetBar", () => {
  it("saves, calls onSaved, then applies the chosen preset", async () => {
    const onApply = vi.fn();
    const onSaved = vi.fn();
    const host = await mount("pro", { current: { q: 7 }, onApply, onSaved });
    await saveAs(host, "Web");
    expect(onSaved).toHaveBeenCalledWith({ q: 7 });
    const select = host.querySelector("select")!;
    const option = [...select.options].find((o) => o.textContent === "Web")!;
    await act(async () => {
      select.value = option.value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onApply).toHaveBeenCalledWith({ q: 7 });
  });

  it("shows the upgrade link instead of 'Save as new' at the free limit", async () => {
    const host = await mount("free", { current: { q: 1 }, onApply: vi.fn() });
    await saveAs(host, "Only");
    expect(button(host, "Save as new")).toBeUndefined();
    const upgrade = host.querySelector<HTMLAnchorElement>("a[href='/pro']");
    expect(upgrade?.textContent).toContain("Upgrade");
    // Opening in a new tab keeps the user's unsaved options.
    expect(upgrade?.getAttribute("target")).toBe("_blank");
    expect(upgrade?.getAttribute("rel")).toBe("noopener");
  });

  it("free tier export/import link to /pro instead of acting", async () => {
    const host = await mount("free", { current: { q: 1 }, onApply: vi.fn() });
    const links = [...host.querySelectorAll<HTMLAnchorElement>("a[href='/pro']")].map((a) => a.textContent);
    expect(links.join(" ")).toContain("Export");
    expect(links.join(" ")).toContain("Import");
  });

  it("asks before deleting", async () => {
    // happy-dom does not implement window.confirm, so spyOn has nothing to wrap.
    const confirm = vi.fn(() => false);
    window.confirm = confirm;
    const host = await mount("pro", { current: { q: 1 }, onApply: vi.fn() });
    await saveAs(host, "Keep");
    const select = host.querySelector("select")!;
    await act(async () => {
      select.value = select.options[1]!.value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => button(host, "Delete").click());
    expect(confirm).toHaveBeenCalled();
    expect(await STORE.list("ns")).toHaveLength(1);
  });

  it("rename does nothing when the selection vanished, and never creates a preset", async () => {
    const host = await mount("pro", { current: { q: 1 }, onApply: vi.fn() });
    await saveAs(host, "Gone");
    const select = host.querySelector("select")!;
    await act(async () => {
      select.value = select.options[1]!.value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => button(host, "Rename").click());
    await act(async () => void (await LAST_API.remove(LAST_API.presets[0]!.id)));
    await act(async () => host.querySelector<HTMLFormElement>("form")!.requestSubmit());
    expect(await STORE.list("ns")).toHaveLength(0);
    expect(host.querySelector("form")).toBeNull();
  });
});
