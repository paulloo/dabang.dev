import { defineMessages, useMessages } from "@repo/i18n";
import { Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { NativeOnlyBanner } from "../local-runtime/NativeOnlyBanner";
import {
  deleteSavedRecipe,
  exportRecipesPack,
  fetchRecipesLibrary,
  importRecipesPack,
  isLocalRuntimeHosted,
  type LocalProLicense,
  type SavedRecipeSummary,
} from "../../lib/runtime-client";

const recipesMessages = defineMessages({
  en: {
    title: "Recipe Library",
    lead: "Save, inspect, edit, and deterministically re-run Recipe v2 DAGs across CLI, MCP, and Studio with zero tokens.",
    browserLead:
      "Local Recipe Library & visual DAG editing require Dabang Local Runtime on your device.",
    tierFree: (count: number, limit: number) =>
      `Free · ${count} / ${limit} saved recipes (running external YAML files is always unlimited)`,
    tierPro: (count: number) => `Pro · ${count} saved recipes (Unlimited)`,
    newRecipe: "New Recipe",
    exportPack: "Export Pack (Pro)",
    importPack: "Import Pack (Pro)",
    savedHeading: "Saved Recipes",
    builtinsHeading: "Built-in Templates",
    emptySaved:
      "No saved recipes yet. Save one from a /review/<jobId> page, via MCP, or create one here.",
    steps: (n: number) => `${n} step(s)`,
    openEditor: "Inspect / Edit",
    delete: "Delete",
    filterAll: "All",
    proRequiredHint:
      "Portable pack export/import requires Dabang Local Pro. Activate or sync your license in Automations.",
    importedSummary: (imp: number, skip: number) =>
      `Imported ${imp} recipe(s), skipped ${skip}.`,
  },
  zh: {
    title: "Recipe 编排库",
    lead: "保存、可视化编排、校验并 0-Token 确定性复跑声明式 Recipe v2 DAG（CLI / MCP / Studio 共享同一份库）。",
    browserLead:
      "本地 Recipe 编排库与可视化调试需要连接本机 Dabang Local Runtime。",
    tierFree: (count: number, limit: number) =>
      `免费版 · 已保存 ${count} / ${limit} 条（运行任意外部 YAML 文件永久不限）`,
    tierPro: (count: number) => `Pro · 已保存 ${count} 条（无限保存）`,
    newRecipe: "新建 Recipe",
    exportPack: "导出便携包 (Pro)",
    importPack: "导入便携包 (Pro)",
    savedHeading: "已保存的 Recipe",
    builtinsHeading: "内置官方模板",
    emptySaved:
      "还没有保存的 Recipe。可在任务结果页 /review/<jobId> 一键保存、让 AI 调用 dabang_save_recipe，或点击右上角新建。",
    steps: (n: number) => `${n} 个步骤`,
    openEditor: "查看 / 编辑",
    delete: "删除",
    filterAll: "全部",
    proRequiredHint:
      "便携同步包导出/导入为 Pro 能力，请前往「自动化」或 Pro 页面激活并同步离线凭证。",
    importedSummary: (imp: number, skip: number) =>
      `已导入 ${imp} 条 Recipe，跳过 ${skip} 条。`,
  },
});

export function RecipeLibraryView({
  fetchImpl = fetch,
  forceLocalHosted,
}: {
  fetchImpl?: typeof fetch;
  forceLocalHosted?: boolean;
}) {
  const m = useMessages(recipesMessages);
  const navigate = useNavigate();
  const localHosted = forceLocalHosted ?? isLocalRuntimeHosted();
  const [saved, setSaved] = useState<SavedRecipeSummary[]>([]);
  const [builtins, setBuiltins] = useState<SavedRecipeSummary[]>([]);
  const [freeLimit, setFreeLimit] = useState(3);
  const [license, setLicense] = useState<LocalProLicense>({ tier: "free" });
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!localHosted) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchRecipesLibrary(fetchImpl);
      setSaved(data.saved);
      setBuiltins(data.builtins);
      setFreeLimit(data.freeLimit);
      setLicense(data.license);
    } catch (e) {
      setError(e instanceof Error ? e.message : "load_failed");
    } finally {
      setLoading(false);
    }
  }, [fetchImpl, localHosted]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!localHosted) {
    return (
      <main className="wf-page">
        <header className="wf-header">
          <h1>{m.title}</h1>
          <p className="wf-lead">{m.browserLead}</p>
        </header>
        <NativeOnlyBanner />
      </main>
    );
  }

  const allTags = Array.from(new Set(saved.flatMap((r) => r.tags))).sort();
  const visibleSaved = activeTag
    ? saved.filter((r) => r.tags.includes(activeTag))
    : saved;

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await deleteSavedRecipe(id, fetchImpl);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "delete_failed");
    }
  };

  const handleExportPack = async () => {
    setError(null);
    setNotice(null);
    try {
      const pack = await exportRecipesPack(undefined, fetchImpl);
      const blob = new Blob([JSON.stringify(pack, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "dabang-recipes-pack.json";
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "export_failed";
      setError(msg === "pro_required" ? m.proRequiredHint : msg);
    }
  };

  const handleImportPackFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setNotice(null);
    try {
      const pack = JSON.parse(await file.text()) as unknown;
      const res = await importRecipesPack(pack, "skip", fetchImpl);
      setNotice(m.importedSummary(res.imported.length, res.skipped.length));
      await load();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "import_failed";
      setError(msg === "pro_required" ? m.proRequiredHint : msg);
    }
  };

  return (
    <main className="wf-page" style={{ display: "grid", gap: "1.25rem" }}>
      <header
        className="wf-header"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: "0.75rem",
        }}
      >
        <div>
          <h1>{m.title}</h1>
          <p className="wf-lead">{m.lead}</p>
          <p
            style={{ fontSize: "0.85rem", opacity: 0.85, marginTop: "0.35rem" }}
          >
            {license.tier === "pro"
              ? m.tierPro(saved.length)
              : m.tierFree(saved.length, freeLimit)}
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className="wf-btn-primary"
            onClick={() =>
              void navigate({
                to: "/recipes/$recipeId",
                params: { recipeId: "new" },
              })
            }
          >
            {m.newRecipe}
          </button>
          <button
            type="button"
            className="wf-btn-secondary"
            onClick={() => void handleExportPack()}
          >
            {m.exportPack}
          </button>
          <label
            className="wf-btn-secondary"
            style={{
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
            }}
          >
            {m.importPack}
            <input
              type="file"
              accept=".json,application/json"
              style={{ display: "none" }}
              onChange={(e) => {
                void handleImportPackFile(e.target.files?.[0]);
                e.currentTarget.value = "";
              }}
            />
          </label>
        </div>
      </header>

      {error && <p role="alert">{error}</p>}
      {notice && (
        <div className="wf-panel" style={{ padding: "0.75rem 1rem" }}>
          {notice}
        </div>
      )}

      {!loading && (
        <>
          <section style={{ display: "grid", gap: "0.75rem" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "0.5rem",
              }}
            >
              <h2 style={{ margin: 0, fontSize: "1.05rem" }}>
                {m.savedHeading}
              </h2>
              {allTags.length > 0 && (
                <div
                  style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}
                >
                  <button
                    type="button"
                    className={
                      activeTag === null ? "wf-btn-primary" : "wf-btn-secondary"
                    }
                    style={{ fontSize: "0.78rem", padding: "0.2rem 0.55rem" }}
                    onClick={() => setActiveTag(null)}
                  >
                    {m.filterAll}
                  </button>
                  {allTags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      className={
                        activeTag === tag
                          ? "wf-btn-primary"
                          : "wf-btn-secondary"
                      }
                      style={{ fontSize: "0.78rem", padding: "0.2rem 0.55rem" }}
                      onClick={() => setActiveTag(tag)}
                    >
                      #{tag}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {visibleSaved.length === 0 ? (
              <div
                className="wf-panel"
                style={{ padding: "1rem", opacity: 0.8 }}
              >
                {m.emptySaved}
              </div>
            ) : (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
                  gap: "0.85rem",
                }}
              >
                {visibleSaved.map((r) => (
                  <article
                    key={r.id}
                    className="wf-panel"
                    style={{ padding: "1rem", display: "grid", gap: "0.5rem" }}
                  >
                    <div>
                      <strong>{r.name}</strong>
                      <div style={{ fontSize: "0.8rem", opacity: 0.75 }}>
                        <code>{r.id}</code> · {m.steps(r.stepCount)}
                      </div>
                    </div>
                    {r.description && (
                      <p
                        style={{
                          margin: 0,
                          fontSize: "0.85rem",
                          opacity: 0.85,
                        }}
                      >
                        {r.description}
                      </p>
                    )}
                    {r.tags.length > 0 && (
                      <div
                        style={{
                          display: "flex",
                          gap: "0.3rem",
                          flexWrap: "wrap",
                        }}
                      >
                        {r.tags.map((t) => (
                          <span
                            key={t}
                            style={{
                              fontSize: "0.72rem",
                              padding: "0.1rem 0.45rem",
                              borderRadius: "999px",
                              border: "1px solid var(--border, #d6d3d1)",
                            }}
                          >
                            #{t}
                          </span>
                        ))}
                      </div>
                    )}
                    <div
                      style={{
                        display: "flex",
                        gap: "0.5rem",
                        marginTop: "0.25rem",
                      }}
                    >
                      <Link
                        to="/recipes/$recipeId"
                        params={{ recipeId: r.id }}
                        className="wf-btn-primary"
                        style={{ textDecoration: "none", fontSize: "0.82rem" }}
                      >
                        {m.openEditor}
                      </Link>
                      <button
                        type="button"
                        className="wf-btn-secondary"
                        style={{ fontSize: "0.82rem" }}
                        onClick={() => void handleDelete(r.id)}
                      >
                        {m.delete}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section style={{ display: "grid", gap: "0.75rem" }}>
            <h2 style={{ margin: 0, fontSize: "1.05rem" }}>
              {m.builtinsHeading}
            </h2>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
                gap: "0.85rem",
              }}
            >
              {builtins.map((b) => (
                <article
                  key={b.id}
                  className="wf-panel"
                  style={{ padding: "1rem", display: "grid", gap: "0.5rem" }}
                >
                  <div>
                    <strong>{b.name}</strong>
                    <div style={{ fontSize: "0.8rem", opacity: 0.75 }}>
                      <code>{b.id}</code> · {m.steps(b.stepCount)}
                    </div>
                  </div>
                  {b.description && (
                    <p
                      style={{ margin: 0, fontSize: "0.85rem", opacity: 0.85 }}
                    >
                      {b.description}
                    </p>
                  )}
                  <Link
                    to="/recipes/$recipeId"
                    params={{ recipeId: b.id }}
                    className="wf-btn-secondary"
                    style={{
                      textDecoration: "none",
                      fontSize: "0.82rem",
                      justifySelf: "start",
                    }}
                  >
                    {m.openEditor}
                  </Link>
                </article>
              ))}
            </div>
          </section>
        </>
      )}
    </main>
  );
}
