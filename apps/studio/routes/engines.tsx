import { defineMessages, useMessages } from "@repo/i18n";
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { NativeOnlyBanner } from "../components/local-runtime/NativeOnlyBanner";
import {
  cancelLocalEngineDownload,
  fetchLocalAdapters,
  fetchLocalEngines,
  isLocalRuntimeHosted,
  setLocalSessionToken,
  startLocalEngineDownload,
  subscribeEngineDownloads,
  trustLocalAdapter,
  type EngineDownloadSnapshot,
  type HardwareProfileInfo,
  type LocalAdapterSummary,
  type LocalEngineInfo,
  type LocalLlmProviderInfo,
  type WhisperCatalogItem,
} from "../lib/runtime-client";

const enginesMessages = defineMessages({
  en: {
    title: "Local Engines",
    lead: "Inspect native binaries, local LLM services, and opt-in offline models managed by Dabang Local Runtime.",
    refresh: "Re-scan engines",
    ready: "Ready",
    missing: "Missing",
    models: "Detected models",
    downloadModels:
      "Download official Whisper GGML models (background download, SHA-256 verified)",
    download: "Download",
    cancel: "Cancel",
    installed: "Installed",
    downloading: (pct: number) => `Downloading (${pct}%)…`,
    verifying: "Verifying SHA-256…",
    downloadError: (code: string) => `Download failed (${code})`,
    installHint: "Install hint",
    license: "License",
    browserLead:
      "You are currently in zero-install Browser Mode. Start Dabang Local Runtime on your device to connect FFmpeg, whisper.cpp, Ollama, and MCP.",
    authRequiredTitle: "Local Runtime session token required",
    authRequiredLead:
      "Open the tokenized URL printed in your terminal, or paste the Session Token below to connect.",
    tokenPlaceholder: "Paste Session Token from terminal…",
    connect: "Connect",
    hardwareTitle: "Hardware Advisor",
    recommendedWhisper: "Recommended Whisper",
    recommendedLlm: "Recommended Local LLM",
    adaptersTitle: "Declarative & Local Adapters",
    approveTrust: "Approve & Trust",
    llmProviders: "Local LLM Providers",
  },
  zh: {
    title: "本地引擎",
    lead: "查看由 Dabang Local Runtime 探测到的本机原生二进制、本地大模型服务及按需离线模型。",
    refresh: "重新探测",
    ready: "已就绪",
    missing: "未安装",
    models: "已发现模型",
    downloadModels:
      "按需下载官方 Whisper GGML 模型（服务端后台异步下载，切页不中断，SHA-256 校验）",
    download: "下载模型",
    cancel: "取消",
    installed: "已安装",
    downloading: (pct: number) => `后台下载中（${pct}%）…`,
    verifying: "校验 SHA-256…",
    downloadError: (code: string) => `下载失败（${code}）`,
    installHint: "安装建议",
    license: "许可证",
    browserLead:
      "当前处于零安装浏览器模式。在本机启动 Dabang Local Runtime 后，即可连接原生 FFmpeg、whisper.cpp、Ollama 与内置 MCP。",
    authRequiredTitle: "需要 Local Runtime 会话 Token",
    authRequiredLead:
      "请直接打开终端打印的「Open Studio」带 Token 链接，或把终端里的 Session Token 粘贴到下方连接。",
    tokenPlaceholder: "粘贴终端输出的 Session Token…",
    connect: "连接",
    hardwareTitle: "硬件与模型档位建议",
    recommendedWhisper: "推荐 Whisper 模型",
    recommendedLlm: "推荐本地 LLM 档位",
    adaptersTitle: "声明式与本地适配器（Adapters）",
    approveTrust: "确认并信任",
    llmProviders: "本地大模型服务探测",
  },
});

export function EnginesPage() {
  const m = useMessages(enginesMessages);
  const localHosted = isLocalRuntimeHosted();
  const [engines, setEngines] = useState<LocalEngineInfo[]>([]);
  const [llmProviders, setLlmProviders] = useState<LocalLlmProviderInfo[]>([]);
  const [hardware, setHardware] = useState<HardwareProfileInfo | null>(null);
  const [adapters, setAdapters] = useState<LocalAdapterSummary[]>([]);
  const [catalog, setCatalog] = useState<WhisperCatalogItem[]>([]);
  const [downloads, setDownloads] = useState<
    Record<string, EngineDownloadSnapshot>
  >({});
  const [error, setError] = useState<string | null>(null);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [tokenInput, setTokenInput] = useState("");

  const load = useCallback(async () => {
    if (!localHosted) return;
    setError(null);
    try {
      const [res, adaptersRes] = await Promise.all([
        fetchLocalEngines(),
        fetchLocalAdapters().catch(() => ({ adapters: [], loadErrors: [] })),
      ]);
      setNeedsAuth(false);
      setEngines(res.engines);
      setLlmProviders(res.llmProviders);
      setHardware(res.hardware);
      setAdapters(adaptersRes.adapters);
      setCatalog(res.whisperCatalog);
      setDownloads(
        Object.fromEntries(res.activeDownloads.map((d) => [d.assetId, d])),
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : "load_failed";
      if (msg.includes("_401")) {
        setNeedsAuth(true);
      } else {
        setError(msg);
      }
    }
  }, [localHosted]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!localHosted || needsAuth) return;
    const unsubscribe = subscribeEngineDownloads((snapshot) => {
      setDownloads((prev) => ({ ...prev, [snapshot.assetId]: snapshot }));
      if (snapshot.status === "done") {
        void load();
      }
    });
    return unsubscribe;
  }, [load, localHosted, needsAuth]);

  const handleDownloadModel = async (assetId: string) => {
    setError(null);
    try {
      const snapshot = await startLocalEngineDownload("whisper-cpp", assetId);
      setDownloads((prev) => ({ ...prev, [assetId]: snapshot }));
    } catch (e) {
      const msg = e instanceof Error ? e.message : "download_failed";
      if (msg.includes("_401")) {
        setNeedsAuth(true);
      } else {
        setError(msg);
      }
    }
  };

  const handleCancelDownload = async (assetId: string) => {
    await cancelLocalEngineDownload(assetId);
  };

  const handleConnectToken = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenInput.trim()) return;
    setLocalSessionToken(tokenInput.trim());
    setTokenInput("");
    void load();
  };

  const installedWhisperModels = new Set(
    engines.find((e) => e.id === "whisper-cpp")?.models ?? [],
  );

  return (
    <main className="wf-page" style={{ display: "grid", gap: "1.25rem" }}>
      <header
        className="wf-header"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: "1rem",
        }}
      >
        <div>
          <h1>{m.title}</h1>
          <p className="wf-lead">{localHosted ? m.lead : m.browserLead}</p>
        </div>
        {localHosted && (
          <button
            type="button"
            className="wf-btn-secondary"
            onClick={() => void load()}
          >
            {m.refresh}
          </button>
        )}
      </header>

      {!localHosted ? (
        <NativeOnlyBanner />
      ) : needsAuth ? (
        <section
          className="wf-panel"
          role="alert"
          style={{ padding: "1.25rem", display: "grid", gap: "0.75rem" }}
        >
          <strong>{m.authRequiredTitle}</strong>
          <p style={{ margin: 0, opacity: 0.85 }}>{m.authRequiredLead}</p>
          <form
            onSubmit={handleConnectToken}
            style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}
          >
            <input
              type="password"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder={m.tokenPlaceholder}
              style={{ flex: 1, minWidth: "240px", padding: "0.45rem 0.65rem" }}
            />
            <button type="submit" className="wf-btn-primary">
              {m.connect}
            </button>
          </form>
        </section>
      ) : (
        <>
          {error && <p role="alert">{error}</p>}
          {hardware && (
            <section
              className="wf-panel"
              style={{ padding: "1rem", display: "grid", gap: "0.4rem" }}
            >
              <strong>{m.hardwareTitle}</strong>
              <div style={{ fontSize: "0.85rem", opacity: 0.85 }}>
                {hardware.platform}/{hardware.arch} · {hardware.totalMemoryGb}{" "}
                GB RAM · {hardware.accelerator.toUpperCase()}
              </div>
              <div style={{ fontSize: "0.85rem" }}>
                {m.recommendedWhisper}:{" "}
                <code>{hardware.recommendedWhisperModel}</code> ·{" "}
                {m.recommendedLlm}: <code>{hardware.recommendedLlmTier}</code>
              </div>
              {llmProviders.length > 0 && (
                <div style={{ fontSize: "0.8rem", opacity: 0.8 }}>
                  {m.llmProviders}:{" "}
                  {llmProviders
                    .map(
                      (p) =>
                        `${p.provider} (${p.available ? m.ready : m.missing})`,
                    )
                    .join(" · ")}
                </div>
              )}
            </section>
          )}
          <div style={{ display: "grid", gap: "1rem" }}>
            {engines.map((engine) => (
              <article
                key={engine.id}
                className="wf-panel"
                style={{ padding: "1rem", display: "grid", gap: "0.4rem" }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <strong>{engine.id}</strong>
                  <span className="studio-tag-soon">
                    {engine.available ? m.ready : m.missing}
                  </span>
                </div>
                <div style={{ fontSize: "0.85rem", opacity: 0.8 }}>
                  {m.license}: {engine.license}
                  {engine.version ? ` · v${engine.version}` : ""}
                  {engine.accelerator ? ` · ${engine.accelerator}` : ""}
                  {engine.endpoint ? ` · ${engine.endpoint}` : ""}
                </div>
                {engine.models && engine.models.length > 0 && (
                  <div style={{ fontSize: "0.85rem" }}>
                    {m.models}: <code>{engine.models.join(", ")}</code>
                  </div>
                )}
                {!engine.available && engine.installHint && (
                  <div style={{ fontSize: "0.85rem" }}>
                    {m.installHint}: <code>{engine.installHint}</code>
                  </div>
                )}
              </article>
            ))}
          </div>

          {catalog.length > 0 && (
            <section
              className="wf-panel"
              style={{ padding: "1rem", display: "grid", gap: "0.75rem" }}
            >
              <h2>{m.downloadModels}</h2>
              {catalog.map((asset) => {
                const isInstalled = installedWhisperModels.has(asset.id);
                const dl = downloads[asset.id];
                const isActive =
                  dl?.status === "downloading" || dl?.status === "verifying";
                return (
                  <div
                    key={asset.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "1rem",
                      flexWrap: "wrap",
                    }}
                  >
                    <div>
                      <strong>{asset.label}</strong>
                      <div style={{ fontSize: "0.8rem", opacity: 0.75 }}>
                        {asset.filename} · {asset.license}
                      </div>
                      {dl?.status === "error" && dl.errorCode && (
                        <div style={{ fontSize: "0.8rem", color: "crimson" }}>
                          {m.downloadError(dl.errorCode)}
                        </div>
                      )}
                    </div>
                    {isInstalled ? (
                      <span className="studio-tag-soon">{m.installed}</span>
                    ) : isActive ? (
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "0.5rem",
                        }}
                      >
                        <span style={{ fontSize: "0.85rem" }}>
                          {dl.status === "verifying"
                            ? m.verifying
                            : m.downloading(dl.pct)}
                        </span>
                        <button
                          type="button"
                          className="wf-btn-secondary"
                          onClick={() => void handleCancelDownload(asset.id)}
                        >
                          {m.cancel}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="wf-btn-secondary"
                        onClick={() => void handleDownloadModel(asset.id)}
                      >
                        {m.download}
                      </button>
                    )}
                  </div>
                );
              })}
            </section>
          )}
          {adapters.length > 0 && (
            <section
              className="wf-panel"
              style={{ padding: "1rem", display: "grid", gap: "0.65rem" }}
            >
              <h2>{m.adaptersTitle}</h2>
              {adapters.map((adapter) => (
                <div
                  key={adapter.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "0.75rem",
                    flexWrap: "wrap",
                  }}
                >
                  <div>
                    <strong>{adapter.id}</strong>{" "}
                    <small style={{ opacity: 0.75 }}>
                      ({adapter.transport} · {adapter.trust})
                    </small>
                    <div style={{ fontSize: "0.8rem", opacity: 0.75 }}>
                      fs={adapter.permissions.filesystem} · net=
                      {adapter.permissions.network} ·{" "}
                      {adapter.capabilities.map((c) => c.id).join(", ")}
                    </div>
                  </div>
                  {(adapter.trust === "untrusted" ||
                    adapter.trust === "hash-mismatch") && (
                    <button
                      type="button"
                      className="wf-btn-primary"
                      onClick={() => {
                        void trustLocalAdapter(adapter.id).then(() => load());
                      }}
                    >
                      {m.approveTrust}
                    </button>
                  )}
                </div>
              ))}
            </section>
          )}
        </>
      )}
    </main>
  );
}

export const Route = createFileRoute("/engines")({
  component: EnginesPage,
});
