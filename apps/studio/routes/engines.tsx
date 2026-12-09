import { defineMessages, useMessages } from "@repo/i18n";
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { NativeOnlyBanner } from "../components/local-runtime/NativeOnlyBanner";
import {
  fetchLocalEngines,
  installLocalEngineAsset,
  isLocalRuntimeHosted,
  type LocalEngineInfo,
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
      "Download official Whisper GGML models (opt-in, SHA-256 verified)",
    download: "Download",
    installed: "Installed",
    downloading: (pct: number) => `Downloading (${pct}%)…`,
    installHint: "Install hint",
    license: "License",
    browserLead:
      "You are currently in zero-install Browser Mode. Start Dabang Local Runtime on your device to connect FFmpeg, whisper.cpp, Ollama, and MCP.",
  },
  zh: {
    title: "本地引擎",
    lead: "查看由 Dabang Local Runtime 探测到的本机原生二进制、本地大模型服务及按需离线模型。",
    refresh: "重新探测",
    ready: "已就绪",
    missing: "未安装",
    models: "已发现模型",
    downloadModels:
      "按需下载官方 Whisper GGML 模型（仅主动点击后下载，SHA-256 校验）",
    download: "下载模型",
    installed: "已安装",
    downloading: (pct: number) => `下载中（${pct}%）…`,
    installHint: "安装建议",
    license: "许可证",
    browserLead:
      "当前处于零安装浏览器模式。在本机启动 Dabang Local Runtime 后，即可连接原生 FFmpeg、whisper.cpp、Ollama 与内置 MCP。",
  },
});

export function EnginesPage() {
  const m = useMessages(enginesMessages);
  const localHosted = isLocalRuntimeHosted();
  const [engines, setEngines] = useState<LocalEngineInfo[]>([]);
  const [catalog, setCatalog] = useState<WhisperCatalogItem[]>([]);
  const [downloading, setDownloading] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!localHosted) return;
    setError(null);
    try {
      const res = await fetchLocalEngines();
      setEngines(res.engines);
      setCatalog(res.whisperCatalog);
    } catch (e) {
      setError(e instanceof Error ? e.message : "load_failed");
    }
  }, [localHosted]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleDownloadModel = async (assetId: string) => {
    setError(null);
    setDownloading((prev) => ({ ...prev, [assetId]: 0 }));
    try {
      await installLocalEngineAsset("whisper-cpp", assetId, (p) => {
        setDownloading((prev) => ({ ...prev, [assetId]: p.pct }));
      });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "download_failed");
    } finally {
      setDownloading((prev) => {
        const next = { ...prev };
        delete next[assetId];
        return next;
      });
    }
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
      ) : (
        <>
          {error && <p role="alert">{error}</p>}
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
                const pct = downloading[asset.id];
                return (
                  <div
                    key={asset.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "1rem",
                    }}
                  >
                    <div>
                      <strong>{asset.label}</strong>
                      <div style={{ fontSize: "0.8rem", opacity: 0.75 }}>
                        {asset.filename} · {asset.license}
                      </div>
                    </div>
                    {isInstalled ? (
                      <span className="studio-tag-soon">{m.installed}</span>
                    ) : (
                      <button
                        type="button"
                        className="wf-btn-secondary"
                        disabled={pct !== undefined}
                        onClick={() => void handleDownloadModel(asset.id)}
                      >
                        {pct !== undefined ? m.downloading(pct) : m.download}
                      </button>
                    )}
                  </div>
                );
              })}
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
