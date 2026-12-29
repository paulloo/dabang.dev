import { defineMessages, useMessages } from "@repo/i18n";
import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { NativeOnlyBanner } from "../local-runtime/NativeOnlyBanner";
import { useProLicense } from "../../lib/pro/pro-license";
import {
  clearLocalLicenseToken,
  deleteAutomationRule,
  dryRunAutomationRule,
  fetchAutomations,
  fetchRecipesLibrary,
  isLocalAuthError,
  isLocalRuntimeHosted,
  saveAutomationRule,
  setLocalSessionToken,
  subscribeLocalSessionToken,
  syncLocalLicenseToken,
  triggerAutomationRule,
  type AutomationDryRunPayload,
  type AutomationRulePayload,
  type AutomationRunHistoryItem,
  type LocalProLicense,
  type SavedRecipeSummary,
} from "../../lib/runtime-client";

const automationMessages = defineMessages({
  en: {
    title: "Automations (Watch Folder & Cron)",
    lead: "Automatically trigger validated Recipes whenever new files settle in a workspace folder or on a 5-field Cron schedule.",
    browserLead:
      "Watch Folder & Cron automations run locally inside Dabang Local Runtime.",
    licenseFree:
      "Local Runtime License: Free (Dry-run previews unlimited · Active triggers require Pro)",
    licensePro: (key?: string) =>
      `Local Runtime License: Pro Active${key ? ` (${key})` : ""}`,
    syncBrowserPro: "Sync Browser Pro License to Local Runtime",
    pasteTokenPlaceholder:
      "Paste offline ES256 Pro token from app.dabang.dev/pro…",
    activateLocalPro: "Activate Local Pro",
    clearLicense: "Clear Local License",
    createHeading: "New Automation Rule",
    ruleName: "Rule name",
    triggerType: "Trigger type",
    watchType: "Watch Folder (on file settle)",
    scheduleType: "Cron Schedule (incremental)",
    recipeLabel: "Recipe",
    relDirLabel: "Workspace subdirectory (empty = root)",
    globLabel: "File glob",
    cronLabel: "5-field Cron (min hr dom mon dow)",
    enableNow: "Enable immediately (Pro)",
    dryRunBtn: "Dry-Run Preview (Free)",
    saveRuleBtn: "Save Rule",
    rulesHeading: "Configured Rules",
    emptyRules: "No automation rules yet.",
    historyHeading: "Recent Automation Runs",
    emptyHistory: "No automation triggers recorded yet.",
    enable: "Enable",
    disable: "Pause",
    triggerNow: "Run Now",
    delete: "Delete",
    reviewLink: "Review →",
    previewTitle: "Dry-Run Preview",
    matchedSummary: (total: number, fresh: number, skipped: number) =>
      `Matched ${total} file(s): ${fresh} new/changed, ${skipped} already processed.`,
    nextRuns: "Next scheduled runs",
    proRequiredHint:
      "Active background Watch / Cron triggers require Dabang Local Pro. Use Dry-Run Preview freely or sync your Pro license above.",
    tokenTitle: "Local Runtime session token required",
    tokenHint:
      "Open Studio via the ?token=... URL printed by `dabang serve`, or paste the Session Token below to connect.",
    tokenPlaceholder: "Paste Session Token from `dabang serve`…",
    connect: "Connect",
  },
  zh: {
    title: "本地自动化（Watch Folder 与 Cron 定时）",
    lead: "监听授权工作目录的新文件落盘，或按 5 段 Cron 定时增量触发已校验 Recipe，输出隔离且防递归死循环。",
    browserLead: "文件夹监听与定时任务运行在本机 Dabang Local Runtime 中。",
    licenseFree:
      "本机 Runtime 许可：免费版（Dry-run 命中预览不限次 · 后台持续自动触发需 Pro）",
    licensePro: (key?: string) =>
      `本机 Runtime 许可：Pro 已离线激活${key ? `（${key}）` : ""}`,
    syncBrowserPro: "一键同步浏览器 Pro 凭证到本机 Runtime",
    pasteTokenPlaceholder: "粘贴从 app.dabang.dev/pro 复制的离线 Pro 凭证…",
    activateLocalPro: "导入激活本机 Pro",
    clearLicense: "清除本机凭证",
    createHeading: "新建自动化规则",
    ruleName: "规则名称",
    triggerType: "触发方式",
    watchType: "Watch Folder（新文件落盘稳定后触发）",
    scheduleType: "Cron 定时增量扫描",
    recipeLabel: "绑定 Recipe",
    relDirLabel: "工作区子目录（留空为根目录）",
    globLabel: "文件匹配模式 (Glob)",
    cronLabel: "5 段 Cron 表达式（分 时 日 月 周）",
    enableNow: "创建后立即启用（Pro）",
    dryRunBtn: "Dry-Run 命中预览（免费）",
    saveRuleBtn: "保存规则",
    rulesHeading: "已配置规则",
    emptyRules: "暂无自动化规则。",
    historyHeading: "最近触发记录",
    emptyHistory: "暂无触发记录。",
    enable: "启用",
    disable: "暂停",
    triggerNow: "立即执行",
    delete: "删除",
    reviewLink: "验收 →",
    previewTitle: "Dry-Run 预览结果",
    matchedSummary: (total: number, fresh: number, skipped: number) =>
      `共匹配 ${total} 个文件：${fresh} 个新增/已变更，${skipped} 个已在幂等账本中跳过。`,
    nextRuns: "未来 3 次预计触发",
    proRequiredHint:
      "启用持续后台 Watch / Cron 需要 Dabang Local Pro。免费版可无限次使用 Dry-Run 预览，或在上方一键同步 Pro 凭证。",
    tokenTitle: "需要连接本机 Local Runtime",
    tokenHint:
      "请通过 `dabang serve` 输出的带 `?token=...` 链接打开，或在下方粘贴终端输出的 Session Token。",
    tokenPlaceholder: "粘贴终端输出的 Session Token…",
    connect: "连接",
  },
});

export function AutomationsView({
  fetchImpl = fetch,
  forceLocalHosted,
}: {
  fetchImpl?: typeof fetch;
  forceLocalHosted?: boolean;
}) {
  const m = useMessages(automationMessages);
  const browserPro = useProLicense();
  const localHosted = forceLocalHosted ?? isLocalRuntimeHosted();

  const [rules, setRules] = useState<AutomationRulePayload[]>([]);
  const [history, setHistory] = useState<AutomationRunHistoryItem[]>([]);
  const [license, setLicense] = useState<LocalProLicense>({ tier: "free" });
  const [recipes, setRecipes] = useState<SavedRecipeSummary[]>([]);
  const [preview, setPreview] = useState<AutomationDryRunPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [tokenInput, setTokenInput] = useState("");
  const [pasteToken, setPasteToken] = useState("");
  const [importingToken, setImportingToken] = useState(false);

  const [name, setName] = useState("Inbox Auto-Process");
  const [triggerType, setTriggerType] = useState<"watch" | "schedule">("watch");
  const [recipeId, setRecipeId] = useState("video-subtitles-translate-burn");
  const [relDir, setRelDir] = useState("");
  const [glob, setGlob] = useState("*.mp4");
  const [cron, setCron] = useState("0 21 * * *");
  const [enabled, setEnabled] = useState(false);

  const load = useCallback(async () => {
    if (!localHosted) return;
    setError(null);
    try {
      const [autoData, recData] = await Promise.all([
        fetchAutomations(fetchImpl),
        fetchRecipesLibrary(fetchImpl),
      ]);
      setRules(autoData.rules);
      setHistory(autoData.history);
      setLicense(autoData.license);
      setNeedsAuth(false);
      const allRecipes = [...recData.saved, ...recData.builtins];
      setRecipes(allRecipes);
      if (allRecipes.length > 0) {
        setRecipeId((prev) =>
          allRecipes.some((r) => r.id === prev) ? prev : allRecipes[0]!.id,
        );
      }
    } catch (e) {
      if (isLocalAuthError(e)) {
        setNeedsAuth(true);
      } else {
        setError(e instanceof Error ? e.message : "load_failed");
      }
    }
  }, [fetchImpl, localHosted]);

  useEffect(() => {
    void load();
    if (!localHosted) return;
    return subscribeLocalSessionToken(() => {
      void load();
    });
  }, [load, localHosted]);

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

  if (needsAuth) {
    return (
      <main className="wf-page" style={{ display: "grid", gap: "1rem" }}>
        <header className="wf-header">
          <h1>{m.title}</h1>
          <p className="wf-lead">{m.lead}</p>
        </header>
        <form
          className="wf-panel"
          style={{ padding: "1rem", display: "grid", gap: "0.65rem" }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!tokenInput.trim()) return;
            setLocalSessionToken(tokenInput.trim());
            setTokenInput("");
            void load();
          }}
        >
          <strong>{m.tokenTitle}</strong>
          <p className="field-help" style={{ margin: 0 }}>
            {m.tokenHint}
          </p>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <input
              type="password"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder={m.tokenPlaceholder}
              aria-label={m.tokenTitle}
              style={{ flex: 1, padding: "0.45rem 0.65rem" }}
            />
            <button type="submit" className="wf-btn-primary">
              {m.connect}
            </button>
          </div>
        </form>
      </main>
    );
  }

  const buildDraftTrigger = () =>
    triggerType === "watch"
      ? {
          type: "watch" as const,
          rootId: "default",
          relDir: relDir.trim(),
          glob: glob.trim() || "*",
          recursive: false,
          debounceMs: 500,
          settleMs: 1500,
        }
      : {
          type: "schedule" as const,
          cron: cron.trim(),
          rootId: "default",
          relDir: relDir.trim(),
          glob: glob.trim() || "*",
          recursive: false,
        };

  const handleDryRunDraft = async () => {
    setError(null);
    setPreview(null);
    try {
      const res = await dryRunAutomationRule(
        {
          name: name.trim() || "Draft",
          enabled: false,
          recipeId,
          params: {},
          trigger: buildDraftTrigger(),
        },
        fetchImpl,
      );
      setPreview(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "dry_run_failed");
    }
  };

  const handleSaveRule = async () => {
    setError(null);
    try {
      await saveAutomationRule(
        {
          name: name.trim() || "Automation",
          enabled,
          recipeId,
          params: {},
          trigger: buildDraftTrigger(),
        },
        fetchImpl,
      );
      await load();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "save_failed";
      setError(msg === "pro_required" ? m.proRequiredHint : msg);
    }
  };

  const handleToggleRule = async (rule: AutomationRulePayload) => {
    setError(null);
    try {
      await saveAutomationRule({ ...rule, enabled: !rule.enabled }, fetchImpl);
      await load();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "toggle_failed";
      setError(msg === "pro_required" ? m.proRequiredHint : msg);
    }
  };

  const handleTriggerNow = async (id: string) => {
    setError(null);
    try {
      await triggerAutomationRule(id, fetchImpl);
      await load();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "trigger_failed";
      setError(msg === "pro_required" ? m.proRequiredHint : msg);
    }
  };

  const handleSyncBrowserPro = async () => {
    if (!browserPro.info?.token) return;
    setError(null);
    try {
      await syncLocalLicenseToken(browserPro.info.token, fetchImpl);
      await load();
    } catch (e) {
      if (isLocalAuthError(e)) {
        setNeedsAuth(true);
      } else {
        setError(e instanceof Error ? e.message : "license_sync_failed");
      }
    }
  };

  const handleImportPastedToken = async () => {
    const trimmed = pasteToken.trim();
    if (!trimmed) return;
    setImportingToken(true);
    setError(null);
    try {
      await syncLocalLicenseToken(trimmed, fetchImpl);
      setPasteToken("");
      await load();
    } catch (e) {
      if (isLocalAuthError(e)) {
        setNeedsAuth(true);
      } else {
        setError(e instanceof Error ? e.message : "invalid_token");
      }
    } finally {
      setImportingToken(false);
    }
  };

  return (
    <main className="wf-page" style={{ display: "grid", gap: "1.25rem" }}>
      <header className="wf-header">
        <h1>{m.title}</h1>
        <p className="wf-lead">{m.lead}</p>
      </header>

      <section
        className="wf-panel"
        style={{
          padding: "0.85rem 1rem",
          display: "grid",
          gap: "0.65rem",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.65rem",
          }}
        >
          <strong style={{ fontSize: "0.9rem" }}>
            {license.tier === "pro"
              ? m.licensePro(license.maskedKey)
              : m.licenseFree}
          </strong>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            {license.tier !== "pro" && browserPro.info?.token && (
              <button
                type="button"
                className="wf-btn-primary"
                onClick={() => void handleSyncBrowserPro()}
              >
                {m.syncBrowserPro}
              </button>
            )}
            {license.tier === "pro" && (
              <button
                type="button"
                className="wf-btn-secondary"
                onClick={() =>
                  void clearLocalLicenseToken(fetchImpl).then(() => load())
                }
              >
                {m.clearLicense}
              </button>
            )}
          </div>
        </div>
        {license.tier !== "pro" && (
          <div className="pro-input-row">
            <input
              type="text"
              aria-label={m.activateLocalPro}
              placeholder={m.pasteTokenPlaceholder}
              value={pasteToken}
              onChange={(e) => setPasteToken(e.target.value)}
            />
            <button
              type="button"
              className="pro-btn-secondary"
              disabled={importingToken || !pasteToken.trim()}
              onClick={() => void handleImportPastedToken()}
            >
              {m.activateLocalPro}
            </button>
          </div>
        )}
      </section>

      {error && <p role="alert">{error}</p>}

      <section
        className="wf-panel"
        style={{ padding: "1rem", display: "grid", gap: "0.75rem" }}
      >
        <strong>{m.createHeading}</strong>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
            gap: "0.75rem",
          }}
        >
          <label
            style={{ display: "grid", gap: "0.25rem", fontSize: "0.84rem" }}
          >
            <span>{m.ruleName}</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label
            style={{ display: "grid", gap: "0.25rem", fontSize: "0.84rem" }}
          >
            <span>{m.triggerType}</span>
            <select
              value={triggerType}
              onChange={(e) =>
                setTriggerType(e.target.value as "watch" | "schedule")
              }
            >
              <option value="watch">{m.watchType}</option>
              <option value="schedule">{m.scheduleType}</option>
            </select>
          </label>
          <label
            style={{ display: "grid", gap: "0.25rem", fontSize: "0.84rem" }}
          >
            <span>{m.recipeLabel}</span>
            <select
              value={recipeId}
              onChange={(e) => setRecipeId(e.target.value)}
            >
              {recipes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.id})
                </option>
              ))}
            </select>
          </label>
          <label
            style={{ display: "grid", gap: "0.25rem", fontSize: "0.84rem" }}
          >
            <span>{m.relDirLabel}</span>
            <input
              type="text"
              placeholder="inbox"
              value={relDir}
              onChange={(e) => setRelDir(e.target.value)}
            />
          </label>
          <label
            style={{ display: "grid", gap: "0.25rem", fontSize: "0.84rem" }}
          >
            <span>{m.globLabel}</span>
            <input
              type="text"
              value={glob}
              onChange={(e) => setGlob(e.target.value)}
            />
          </label>
          {triggerType === "schedule" && (
            <label
              style={{ display: "grid", gap: "0.25rem", fontSize: "0.84rem" }}
            >
              <span>{m.cronLabel}</span>
              <input
                type="text"
                value={cron}
                onChange={(e) => setCron(e.target.value)}
              />
            </label>
          )}
        </div>
        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.45rem",
            fontSize: "0.85rem",
          }}
        >
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          <span>{m.enableNow}</span>
        </label>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className="wf-btn-secondary"
            onClick={() => void handleDryRunDraft()}
          >
            {m.dryRunBtn}
          </button>
          <button
            type="button"
            className="wf-btn-primary"
            onClick={() => void handleSaveRule()}
          >
            {m.saveRuleBtn}
          </button>
        </div>

        {preview && (
          <div
            style={{
              padding: "0.75rem",
              borderRadius: "8px",
              border: "1px solid var(--border, #d6d3d1)",
              display: "grid",
              gap: "0.4rem",
              fontSize: "0.84rem",
            }}
          >
            <strong>{m.previewTitle}</strong>
            <div>
              {m.matchedSummary(
                preview.matchedFiles.length,
                preview.newOrChangedFiles.length,
                preview.skippedAlreadyProcessed.length,
              )}
            </div>
            {preview.newOrChangedFiles.length > 0 && (
              <code>{preview.newOrChangedFiles.slice(0, 10).join(", ")}</code>
            )}
            {preview.nextRuns.length > 0 && (
              <div>
                {m.nextRuns}: <code>{preview.nextRuns.join(" · ")}</code>
              </div>
            )}
          </div>
        )}
      </section>

      <section style={{ display: "grid", gap: "0.65rem" }}>
        <h2 style={{ margin: 0, fontSize: "1.05rem" }}>{m.rulesHeading}</h2>
        {rules.length === 0 ? (
          <div className="wf-panel" style={{ padding: "0.9rem", opacity: 0.8 }}>
            {m.emptyRules}
          </div>
        ) : (
          <div style={{ display: "grid", gap: "0.65rem" }}>
            {rules.map((r) => (
              <article
                key={r.id}
                className="wf-panel"
                style={{
                  padding: "0.85rem 1rem",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "0.65rem",
                }}
              >
                <div>
                  <strong>
                    [{r.enabled ? "ON" : "OFF"}] {r.name}
                  </strong>
                  <div style={{ fontSize: "0.82rem", opacity: 0.8 }}>
                    <code>{r.trigger.type}</code>
                    {r.trigger.type === "schedule"
                      ? ` (${r.trigger.cron})`
                      : ""}{" "}
                    ·{" "}
                    <code>
                      {r.trigger.relDir || "."}/{r.trigger.glob}
                    </code>{" "}
                    → <code>{r.recipeId}</code>
                  </div>
                  {r.pausedReason && (
                    <div style={{ fontSize: "0.8rem", color: "#b91c1c" }}>
                      {r.pausedReason}
                    </div>
                  )}
                </div>
                <div
                  style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}
                >
                  <button
                    type="button"
                    className="wf-btn-secondary"
                    onClick={() =>
                      void dryRunAutomationRule(r.id, fetchImpl).then(
                        setPreview,
                      )
                    }
                  >
                    Dry-Run
                  </button>
                  <button
                    type="button"
                    className="wf-btn-secondary"
                    onClick={() => void handleToggleRule(r)}
                  >
                    {r.enabled ? m.disable : m.enable}
                  </button>
                  <button
                    type="button"
                    className="wf-btn-primary"
                    onClick={() => void handleTriggerNow(r.id)}
                  >
                    {m.triggerNow}
                  </button>
                  <button
                    type="button"
                    className="wf-btn-secondary"
                    onClick={() =>
                      void deleteAutomationRule(r.id, fetchImpl).then(() =>
                        load(),
                      )
                    }
                  >
                    {m.delete}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section style={{ display: "grid", gap: "0.65rem" }}>
        <h2 style={{ margin: 0, fontSize: "1.05rem" }}>{m.historyHeading}</h2>
        {history.length === 0 ? (
          <div className="wf-panel" style={{ padding: "0.9rem", opacity: 0.8 }}>
            {m.emptyHistory}
          </div>
        ) : (
          <div
            className="wf-panel"
            style={{ padding: "0.85rem", display: "grid", gap: "0.45rem" }}
          >
            {history.slice(0, 20).map((h) => (
              <div
                key={h.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "0.5rem",
                  fontSize: "0.84rem",
                }}
              >
                <span>
                  <code>[{h.status.toUpperCase()}]</code>{" "}
                  <strong>{h.ruleName}</strong> ({h.fileCount} files)
                  {h.message ? ` — ${h.message}` : ""}
                </span>
                <span
                  style={{
                    display: "flex",
                    gap: "0.5rem",
                    alignItems: "center",
                  }}
                >
                  <small style={{ opacity: 0.7 }}>{h.timestamp}</small>
                  {h.jobId && (
                    <Link to="/review/$jobId" params={{ jobId: h.jobId }}>
                      {m.reviewLink}
                    </Link>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
