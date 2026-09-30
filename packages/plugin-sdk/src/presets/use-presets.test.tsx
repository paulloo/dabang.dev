// packages/plugin-sdk/src/presets/use-presets.test.tsx
// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { EntitlementProvider, type Tier } from "../entitlement";
import { buildPresetExport } from "./export-format";
import { createMemoryPresetStore } from "./memory-store";
import type { PresetStore } from "./types";
import { usePresets, type PresetsApi } from "./use-presets";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const schema = z.object({ q: z.number().int().min(1).max(100) });
type Opts = z.infer<typeof schema>;

async function mount(tier: Tier, store: PresetStore = createMemoryPresetStore(true)) {
  const ref: { current: PresetsApi<Opts> | null } = { current: null };
  let counter = 0;
  function Probe() {
    ref.current = usePresets({ namespace: "ns", schema, optionsVersion: 1, store, createId: () => `id${++counter}` });
    return null;
  }
  const root = createRoot(document.createElement("div"));
  const render = async (nextTier: Tier) =>
    act(async () => {
      root.render(
        <EntitlementProvider value={{ tier: nextTier, upgradeHref: "/pro" }}>
          <Probe />
        </EntitlementProvider>,
      );
    });
  await render(tier);
  return { api: () => ref.current!, render, store };
}

describe("usePresets", () => {
  it("free tier can create one preset, then canCreate turns false", async () => {
    const { api } = await mount("free");
    expect(api().ready).toBe(true);
    expect(api().limit).toBe(1);
    await act(async () => void (await api().saveAs("A", { q: 50 })));
    expect(api().presets.map((p) => p.name)).toEqual(["A"]);
    expect(api().canCreate).toBe(false);
    let second: unknown;
    await act(async () => { second = await api().saveAs("B", { q: 60 }); });
    expect(second).toBeNull();
    expect(api().presets).toHaveLength(1);
  });

  it("saveAs and importJson do nothing until the first list() resolves", async () => {
    const base = createMemoryPresetStore(true);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const slow: PresetStore = { ...base, list: async (ns) => { await gate; return base.list(ns); } };
    const { api } = await mount("pro", slow);
    expect(api().ready).toBe(false);
    let saved: unknown = "unset";
    let imported: unknown = "unset";
    await act(async () => {
      saved = await api().saveAs("A", { q: 1 });
      imported = await api().importJson(buildPresetExport("ns", 1, [{ name: "B", options: { q: 2 } }]));
    });
    expect(saved).toBeNull();
    expect(imported).toBeNull();
    await act(async () => { release(); await gate; });
    expect(api().ready).toBe(true);
    expect(api().presets).toHaveLength(0);
  });

  it("keeps names within 80 characters when saving identical long names", async () => {
    const { api } = await mount("pro");
    const long = "y".repeat(80);
    await act(async () => void (await api().saveAs(long, { q: 1 })));
    await act(async () => void (await api().saveAs(long, { q: 2 })));
    expect(api().presets).toHaveLength(2);
    expect(api().presets.every((p) => p.name.length <= 80)).toBe(true);
  });

  it("pro tier is unlimited and dedupes names", async () => {
    const { api } = await mount("pro");
    await act(async () => void (await api().saveAs("A", { q: 1 })));
    await act(async () => void (await api().saveAs("A", { q: 2 })));
    expect(api().presets.map((p) => p.name)).toEqual(["A", "A (2)"]);
    expect(api().limit).toBeNull();
  });

  it("after downgrade, existing presets stay usable, renamable, overwritable, deletable", async () => {
    const { api, render } = await mount("pro");
    await act(async () => void (await api().saveAs("A", { q: 1 })));
    await act(async () => void (await api().saveAs("B", { q: 2 })));
    await render("free");
    expect(api().presets).toHaveLength(2);
    expect(api().canCreate).toBe(false);
    const id = api().presets[1]!.id;
    await act(async () => void (await api().overwrite(id, { q: 9 })));
    await act(async () => void (await api().rename(id, "B2")));
    expect(api().presets[1]).toMatchObject({ name: "B2", options: { q: 9 } });
    await act(async () => void (await api().remove(id)));
    expect(api().presets).toHaveLength(1);
  });

  it("skips invalid stored presets without deleting them", async () => {
    const store = createMemoryPresetStore(true);
    await store.put({ id: "bad", namespace: "ns", name: "bad", optionsVersion: 1, options: { q: 999 }, createdAt: 1, updatedAt: 1 });
    const { api } = await mount("free", store);
    expect(api().presets).toEqual([]);
    expect(api().skipped).toBe(1);
    expect(await store.list("ns")).toHaveLength(1);
  });

  it("rejects saving options that fail the schema", async () => {
    const { api } = await mount("pro");
    let result: unknown;
    await act(async () => { result = await api().saveAs("X", { q: 0 }); });
    expect(result).toBeNull();
  });

  it("export/import are pro-only", async () => {
    const { api } = await mount("free");
    expect(api().exportJson()).toBeNull();
    await expect(api().importJson("{}")).resolves.toBeNull();
  });

  it("imports valid entries, skips invalid ones, renames collisions", async () => {
    const { api } = await mount("pro");
    await act(async () => void (await api().saveAs("A", { q: 1 })));
    const file = buildPresetExport("ns", 1, [
      { name: "A", options: { q: 2 } },
      { name: "Bad", options: { q: -5 } },
    ]);
    let summary: unknown;
    await act(async () => { summary = await api().importJson(file); });
    expect(summary).toEqual({ imported: 1, skipped: 1 });
    expect(api().presets.map((p) => p.name)).toEqual(["A", "A (2)"]);
  });

  it("refuses a file from another namespace without writing", async () => {
    const { api, store } = await mount("pro");
    let summary: unknown;
    await act(async () => { summary = await api().importJson(buildPresetExport("other", 1, [{ name: "A", options: { q: 1 } }])); });
    expect(summary).toEqual({ error: "wrong_namespace" });
    expect(await store.list("ns")).toEqual([]);
  });

  it("reports storage failures as a falsy result instead of throwing", async () => {
    const failing: PresetStore = { ...createMemoryPresetStore(true), put: async () => { throw new Error("quota"); } };
    const { api } = await mount("pro", failing);
    let result: unknown;
    await act(async () => { result = await api().saveAs("A", { q: 1 }); });
    expect(result).toBeNull();
  });

  it("serializes concurrent saves on the free tier", async () => {
    const { api } = await mount("free");
    let results: unknown[] = [];
    await act(async () => {
      results = await Promise.all([api().saveAs("A", { q: 1 }), api().saveAs("B", { q: 2 })]);
    });
    expect(api().presets).toHaveLength(1);
    expect(results.filter((r) => r !== null)).toHaveLength(1);
  });

  it("dedupes names across concurrent pro saves", async () => {
    const { api } = await mount("pro");
    await act(async () => {
      await Promise.all([api().saveAs("A", { q: 1 }), api().saveAs("A", { q: 2 })]);
    });
    expect(api().presets.map((p) => p.name).sort()).toEqual(["A", "A (2)"]);
  });

  it("concurrent rename and overwrite both apply", async () => {
    const { api } = await mount("pro");
    await act(async () => void (await api().saveAs("Old", { q: 1 })));
    const id = api().presets[0]!.id;
    await act(async () => {
      await Promise.all([api().rename(id, "New"), api().overwrite(id, { q: 9 })]);
    });
    expect(api().presets[0]).toMatchObject({ name: "New", options: { q: 9 } });
  });

  it("succeeds and stays ready when the follow-up list fails", async () => {
    const base = createMemoryPresetStore(true);
    let calls = 0;
    const flaky: PresetStore = {
      ...base,
      list: async (ns) => {
        calls += 1;
        if (calls > 1) throw new Error("list failed");
        return base.list(ns);
      },
    };
    const { api } = await mount("pro", flaky);
    let result: unknown;
    await act(async () => { result = await api().saveAs("A", { q: 1 }); });
    expect(result).not.toBeNull();
    expect(api().ready).toBe(true);
  });
});
