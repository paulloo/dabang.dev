import { defineMessages, useLocale, useMessages } from "@repo/i18n";
import type {
  JobHandle,
  JobOutputRef,
  JobProgressEvent,
  WorkflowErrorCode,
  WorkflowTemplate,
} from "@repo/workflow-core";
import { Link } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import { createLocalRuntimeBackend } from "../../lib/backends/local-runtime-backend";
import {
  buildWorkspaceDownloadUrl,
  fetchLocalEngines,
  fetchWorkspaceTextPreview,
  type LocalEngineInfo,
  type WorkspaceFileItem,
} from "../../lib/runtime-client";
import { workflowMessages } from "../../lib/workflows/messages";
import { WorkspaceFilePicker } from "./WorkspaceFilePicker";

const runnerMessages = defineMessages({
  en: {
    missingEngines: "Required local engines are missing:",
    checkEngines: "Open Local Engines",
    noOllamaTitle: "Local LLM (Ollama / LM Studio) not detected",
    noOllamaHint:
      "Start Ollama or LM Studio on your machine to run translation/summary, or switch to the pure offline subtitles template.",
    switchToPureSubtitles: "Switch to Video Subtitles (Whisper only)",
    targetLanguage: "Target language",
    whisperModel: "Whisper model",
    noWhisperModels: "No Whisper model installed — download in Local Engines",
    llmModel: "Local LLM model",
    bilingual: "Bilingual subtitles",
    muxMode: "Video output",
    muxNone: "Subtitles only (.srt)",
    muxSoft: "Soft-mux into MP4 (fast, lossless)",
    muxBurn: "Burn hardcoded subtitles into MP4",
    start: "Run locally",
    cancel: "Cancel",
    running: "Running…",
    outputs: "Outputs",
    download: "Download",
    preview: "Preview",
    hidePreview: "Hide preview",
    loadingPreview: "Loading preview…",
    previewTruncated: "Showing first portion — download full file to view all.",
  },
  zh: {
    missingEngines: "缺少所需的本机引擎：",
    checkEngines: "前往「本地引擎」",
    noOllamaTitle: "未检测到运行中的本机 Ollama / LM Studio",
    noOllamaHint:
      "请先在本机启动 Ollama 或 LM Studio 后再运行翻译/纪要，或者先使用不依赖大模型的纯本地字幕模板。",
    switchToPureSubtitles: "改跑纯本地字幕模板（仅 Whisper）",
    targetLanguage: "目标语言",
    whisperModel: "Whisper 模型",
    noWhisperModels: "未检测到 Whisper 模型，请先在「本地引擎」下载",
    llmModel: "本机 LLM 模型",
    bilingual: "双语对照字幕",
    muxMode: "视频字幕封装",
    muxNone: "仅导出字幕文件（.srt）",
    muxSoft: "软封装回 MP4（不重编码，秒出）",
    muxBurn: "烧录硬字幕到 MP4（画面内嵌）",
    start: "开始本地运行",
    cancel: "取消",
    running: "运行中…",
    outputs: "输出文件",
    download: "下载",
    preview: "预览",
    hidePreview: "收起预览",
    loadingPreview: "正在加载预览…",
    previewTruncated: "仅展示前段内容，完整内容请点击下载查看。",
  },
});

const TARGET_LANGUAGE_PRESETS = [
  "Simplified Chinese",
  "English",
  "Japanese",
  "Korean",
  "Spanish",
  "French",
  "German",
] as const;

type MuxModeOption = "none" | "soft" | "burn";

type ItemRunState = {
  item: WorkspaceFileItem;
  status: "pending" | "running" | "done" | "failed";
  stepText?: string;
  pct?: number;
  outputs: readonly JobOutputRef[];
  errorCode?: WorkflowErrorCode;
};

type PreviewState = {
  loading: boolean;
  text?: string;
  truncated?: boolean;
  error?: string;
};

function isPreviewableTextOutput(out: JobOutputRef): boolean {
  const lower = out.name.toLowerCase();
  return (
    lower.endsWith(".srt") ||
    lower.endsWith(".vtt") ||
    lower.endsWith(".md") ||
    lower.endsWith(".txt")
  );
}

export function NativeWorkflowRunner({
  template,
}: {
  template: WorkflowTemplate;
}) {
  const locale = useLocale();
  const wm = useMessages(workflowMessages);
  const m = useMessages(runnerMessages);
  const langListId = useId();
  const [engines, setEngines] = useState<LocalEngineInfo[]>([]);
  const [selected, setSelected] = useState<WorkspaceFileItem[]>([]);
  const [targetLanguage, setTargetLanguage] = useState(
    locale === "zh" ? "Simplified Chinese" : "English",
  );
  const [whisperModel, setWhisperModel] = useState("ggml-small");
  const [llmModel, setLlmModel] = useState("");
  const [bilingual, setBilingual] = useState(true);
  const [muxMode, setMuxMode] = useState<MuxModeOption>("none");
  const [running, setRunning] = useState(false);
  const [items, setItems] = useState<ItemRunState[]>([]);
  const [previews, setPreviews] = useState<Record<string, PreviewState>>({});
  const handleRef = useRef<JobHandle | null>(null);

  useEffect(() => {
    void fetchLocalEngines()
      .then((res) => {
        setEngines(res.engines);
        const whisper = res.engines.find((e) => e.id === "whisper-cpp");
        if (whisper?.models?.[0]) setWhisperModel(whisper.models[0]);
        const llm = res.engines.find((e) => e.id === "ollama-compat");
        if (llm?.models?.[0]) setLlmModel(llm.models[0]);
      })
      .catch(() => {});
  }, []);

  const whisperModels =
    engines.find((e) => e.id === "whisper-cpp")?.models ?? [];
  const llmModels = engines.find((e) => e.id === "ollama-compat")?.models ?? [];

  const required = template.requiredEngines ?? [];
  const missing = required.filter(
    (id) => !engines.find((e) => e.id === id && e.available),
  );
  const needsOllama = required.includes("ollama-compat");
  const ollamaMissing = needsOllama && missing.includes("ollama-compat");
  const isTranslate = template.id === "video-subtitles-translate";
  const canStart = !running && selected.length > 0 && missing.length === 0;

  const togglePreview = async (relPath: string, rootId: string) => {
    const key = `${rootId}:${relPath}`;
    if (previews[key]) {
      setPreviews((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      return;
    }
    setPreviews((prev) => ({ ...prev, [key]: { loading: true } }));
    try {
      const res = await fetchWorkspaceTextPreview(relPath, rootId);
      setPreviews((prev) => ({
        ...prev,
        [key]: { loading: false, text: res.text, truncated: res.truncated },
      }));
    } catch (e) {
      setPreviews((prev) => ({
        ...prev,
        [key]: {
          loading: false,
          error: e instanceof Error ? e.message : "preview_failed",
        },
      }));
    }
  };

  const startJob = async () => {
    if (!canStart) return;
    setRunning(true);
    setPreviews({});
    setItems(
      selected.map((item) => ({
        item,
        status: "pending",
        outputs: [],
      })),
    );
    const backend = createLocalRuntimeBackend();
    try {
      const handle = await backend.runTemplate(
        {
          templateId: template.id,
          rootId: selected[0]?.rootId ?? "default",
          inputs: selected.map((f) => ({
            relPath: f.relPath,
            name: f.name,
            mime: f.mime,
          })),
          options: {
            whisperModel,
            ...(isTranslate
              ? {
                  targetLanguage,
                  bilingual,
                  ...(muxMode !== "none" ? { muxMode } : {}),
                }
              : {}),
            ...(llmModel ? { llmModel } : {}),
          },
        },
        (ev: JobProgressEvent) => {
          setItems((prev) => {
            if (ev.type === "job-done") return prev;
            const next = [...prev];
            const cur = next[ev.index];
            if (!cur) return prev;
            if (ev.type === "item-start") {
              next[ev.index] = { ...cur, status: "running" };
            } else if (ev.type === "step-start") {
              next[ev.index] = {
                ...cur,
                status: "running",
                stepText: `${ev.stepIndex + 1}/${ev.stepCount} · ${ev.capabilityId}`,
                pct: 0,
              };
            } else if (ev.type === "step-progress") {
              next[ev.index] = { ...cur, pct: ev.pct };
            } else if (ev.type === "item-done") {
              next[ev.index] = {
                ...cur,
                status: "done",
                pct: 100,
                outputs: ev.outputs,
              };
            } else if (ev.type === "item-error") {
              next[ev.index] = {
                ...cur,
                status: "failed",
                errorCode: ev.errorCode,
              };
            }
            return next;
          });
        },
      );
      handleRef.current = handle;
      await handle.done;
    } finally {
      handleRef.current = null;
      setRunning(false);
    }
  };

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      {ollamaMissing && (
        <section
          className="wf-panel"
          role="alert"
          style={{ padding: "1rem", display: "grid", gap: "0.5rem" }}
        >
          <strong>{m.noOllamaTitle}</strong>
          <p style={{ margin: 0 }}>{m.noOllamaHint}</p>
          <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
            <Link
              className="wf-btn-secondary"
              to="/workflows/$templateId"
              params={{ templateId: "video-subtitles-local" }}
            >
              {m.switchToPureSubtitles}
            </Link>
            <Link className="wf-back-link" to="/engines">
              {m.checkEngines} →
            </Link>
          </div>
        </section>
      )}

      {missing.length > 0 && !ollamaMissing && (
        <section className="wf-panel" role="alert" style={{ padding: "1rem" }}>
          <span>
            {m.missingEngines} <code>{missing.join(", ")}</code>{" "}
          </span>
          <Link className="wf-back-link" to="/engines">
            {m.checkEngines} →
          </Link>
        </section>
      )}

      <section
        className="wf-panel"
        style={{
          padding: "1rem",
          display: "flex",
          gap: "1rem",
          flexWrap: "wrap",
          alignItems: "flex-end",
        }}
      >
        <label style={{ display: "grid", gap: "0.25rem", minWidth: "170px" }}>
          <span>{m.whisperModel}</span>
          {whisperModels.length > 0 ? (
            <select
              aria-label={m.whisperModel}
              value={whisperModel}
              disabled={running}
              onChange={(e) => setWhisperModel(e.target.value)}
            >
              {whisperModels.map((modelName) => (
                <option key={modelName} value={modelName}>
                  {modelName}
                </option>
              ))}
            </select>
          ) : (
            <input
              aria-label={m.whisperModel}
              value={whisperModel}
              disabled={running}
              placeholder={m.noWhisperModels}
              onChange={(e) => setWhisperModel(e.target.value)}
            />
          )}
        </label>

        {isTranslate && (
          <label style={{ display: "grid", gap: "0.25rem", minWidth: "170px" }}>
            <span>{m.targetLanguage}</span>
            <input
              aria-label={m.targetLanguage}
              list={langListId}
              value={targetLanguage}
              disabled={running}
              onChange={(e) => setTargetLanguage(e.target.value)}
            />
            <datalist id={langListId}>
              {TARGET_LANGUAGE_PRESETS.map((lang) => (
                <option key={lang} value={lang} />
              ))}
            </datalist>
          </label>
        )}

        {needsOllama && (
          <label style={{ display: "grid", gap: "0.25rem", minWidth: "220px" }}>
            <span>{m.llmModel}</span>
            {llmModels.length > 0 ? (
              <select
                aria-label={m.llmModel}
                value={llmModel}
                disabled={running}
                onChange={(e) => setLlmModel(e.target.value)}
              >
                {llmModels.map((modelName) => (
                  <option key={modelName} value={modelName}>
                    {modelName}
                  </option>
                ))}
              </select>
            ) : (
              <input
                aria-label={m.llmModel}
                value={llmModel}
                disabled={running}
                placeholder="auto"
                onChange={(e) => setLlmModel(e.target.value)}
              />
            )}
          </label>
        )}

        {isTranslate && (
          <label style={{ display: "grid", gap: "0.25rem", minWidth: "210px" }}>
            <span>{m.muxMode}</span>
            <select
              aria-label={m.muxMode}
              value={muxMode}
              disabled={running}
              onChange={(e) => setMuxMode(e.target.value as MuxModeOption)}
            >
              <option value="none">{m.muxNone}</option>
              <option value="soft">{m.muxSoft}</option>
              <option value="burn">{m.muxBurn}</option>
            </select>
          </label>
        )}

        {isTranslate && (
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.4rem",
              paddingBottom: "0.3rem",
              cursor: running ? "not-allowed" : "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={bilingual}
              disabled={running}
              onChange={(e) => setBilingual(e.target.checked)}
            />
            <span>{m.bilingual}</span>
          </label>
        )}
      </section>

      <WorkspaceFilePicker
        acceptedExtensions={template.acceptedExtensions}
        selected={selected}
        onChangeSelected={setSelected}
        disabled={running}
      />

      <div style={{ display: "flex", gap: "0.75rem" }}>
        <button
          type="button"
          className="wf-btn-primary"
          disabled={!canStart}
          onClick={() => void startJob()}
        >
          {running ? m.running : m.start}
        </button>
        {running && (
          <button
            type="button"
            className="wf-btn-secondary"
            onClick={() => void handleRef.current?.cancel()}
          >
            {m.cancel}
          </button>
        )}
      </div>

      {items.length > 0 && (
        <section
          className="wf-panel"
          style={{ padding: "1rem", display: "grid", gap: "0.75rem" }}
        >
          <strong>{template.name[locale]}</strong>
          {items.map((row) => (
            <div
              key={row.item.relPath}
              style={{
                display: "grid",
                gap: "0.5rem",
                padding: "0.5rem",
                borderBottom: "1px solid rgba(0,0,0,0.08)",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>{row.item.name}</span>
                <span>
                  {row.stepText ? `${row.stepText} ` : ""}
                  {row.pct !== undefined ? `${row.pct}%` : row.status}
                </span>
              </div>
              {row.errorCode && (
                <div
                  role="alert"
                  style={{ color: "crimson", fontSize: "0.85rem" }}
                >
                  {wm.errors[row.errorCode]}
                </div>
              )}
              {row.outputs.length > 0 && (
                <div style={{ display: "grid", gap: "0.5rem" }}>
                  <div
                    style={{
                      display: "flex",
                      gap: "0.5rem",
                      flexWrap: "wrap",
                    }}
                  >
                    {row.outputs.map((out) => {
                      const previewKey = out.relPath
                        ? `${row.item.rootId}:${out.relPath}`
                        : null;
                      const previewOpen = Boolean(
                        previewKey && previews[previewKey],
                      );
                      return (
                        <div
                          key={out.relPath ?? out.name}
                          style={{
                            display: "inline-flex",
                            gap: "0.35rem",
                            alignItems: "center",
                          }}
                        >
                          <a
                            className="wf-btn-secondary"
                            href={
                              out.relPath
                                ? buildWorkspaceDownloadUrl(
                                    out.relPath,
                                    row.item.rootId,
                                  )
                                : "#"
                            }
                          >
                            {m.download}: {out.name}
                          </a>
                          {out.relPath && isPreviewableTextOutput(out) && (
                            <button
                              type="button"
                              className="wf-btn-secondary"
                              onClick={() =>
                                void togglePreview(
                                  out.relPath!,
                                  row.item.rootId,
                                )
                              }
                            >
                              {previewOpen ? m.hidePreview : m.preview}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {row.outputs.map((out) => {
                    if (!out.relPath) return null;
                    const key = `${row.item.rootId}:${out.relPath}`;
                    const state = previews[key];
                    if (!state) return null;
                    return (
                      <div
                        key={`preview-${key}`}
                        style={{
                          padding: "0.75rem",
                          borderRadius: "8px",
                          background: "rgba(0,0,0,0.04)",
                          display: "grid",
                          gap: "0.35rem",
                        }}
                      >
                        <strong style={{ fontSize: "0.82rem" }}>
                          {out.name}
                        </strong>
                        {state.loading && (
                          <div style={{ fontSize: "0.82rem" }}>
                            {m.loadingPreview}
                          </div>
                        )}
                        {state.error && (
                          <div
                            style={{ fontSize: "0.82rem", color: "crimson" }}
                          >
                            {state.error}
                          </div>
                        )}
                        {state.text !== undefined && (
                          <pre
                            style={{
                              margin: 0,
                              maxHeight: "260px",
                              overflow: "auto",
                              whiteSpace: "pre-wrap",
                              fontSize: "0.8rem",
                              lineHeight: 1.5,
                            }}
                          >
                            {state.text}
                          </pre>
                        )}
                        {state.truncated && (
                          <div style={{ fontSize: "0.78rem", opacity: 0.75 }}>
                            {m.previewTruncated}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
