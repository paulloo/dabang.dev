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
    noOllamaTitle: "Local LLM (Ollama / LM Studio / Strata) not detected",
    noOllamaHint:
      "Start Ollama, LM Studio, or Strata on your machine to run translation/summary, or switch to the pure offline subtitles template.",
    switchToPureSubtitles: "Switch to Video Subtitles (Whisper only)",
    targetLanguage: "Target language",
    whisperModel: "Whisper model",
    noWhisperModels: "No Whisper model installed — download in Local Engines",
    llmModel: "Local LLM model",
    bilingual: "Bilingual subtitles",
    muxMode: "Video output",
    muxNone: "Subtitles only (.srt)",
    muxSoft:
      "Soft subtitle track (VLC/PotPlayer only; hidden in WeChat/mobile)",
    muxBurn:
      "Burn hardcoded subtitles (recommended for sharing / WeChat / mobile)",
    start: "Run locally",
    cancel: "Cancel",
    running: "Running…",
    outputs: "Outputs",
    download: "Download",
    preview: "Preview",
    hidePreview: "Hide preview",
    loadingPreview: "Loading preview…",
    previewTruncated: "Showing first portion — download full file to view all.",
    openReview: "Open Interactive Review",
    elapsed: "Elapsed",
    eta: "Est. remaining",
    waitingFirstBatch: "Waiting for local model response…",
    logsTitle: "Live backend logs",
    showLogs: "Show logs",
    hideLogs: "Hide logs",
    noLogsYet: "Waiting for engine events…",
    statusQueued: "Queued",
    statusRunning: "Running",
    statusDone: "Completed",
    statusFailed: "Failed",
    stepNames: {
      "ffmpeg.extract-audio": "Extract Audio",
      "whisper.transcribe": "Whisper Transcribe",
      "llm.translate-subtitles": "Local LLM Translate",
      "llm.summarize-transcript": "Local LLM Summary",
      "ffmpeg.mux-subtitles": "Mux Subtitles",
      "ffmpeg.transcode": "FFmpeg Transcode",
    } as Record<string, string>,
  },
  zh: {
    missingEngines: "缺少所需的本机引擎：",
    checkEngines: "前往「本地引擎」",
    noOllamaTitle: "未检测到运行中的本机 Ollama / LM Studio / Strata",
    noOllamaHint:
      "请先在本机启动 Ollama、LM Studio 或 Strata 后再运行翻译/纪要，或者先使用不依赖大模型的纯本地字幕模板。",
    switchToPureSubtitles: "改跑纯本地字幕模板（仅 Whisper）",
    targetLanguage: "目标语言",
    whisperModel: "Whisper 模型",
    noWhisperModels: "未检测到 Whisper 模型，请先在「本地引擎」下载",
    llmModel: "本机 LLM 模型",
    bilingual: "双语对照字幕",
    muxMode: "视频字幕封装",
    muxNone: "仅导出字幕文件（.srt）",
    muxSoft: "软封装字幕轨（仅 VLC/PotPlayer 可开关，微信/手机默认不显示）",
    muxBurn: "烧录硬字幕到画面（推荐：发微信/手机/任意播放器都直接显示）",
    start: "开始本地运行",
    cancel: "取消",
    running: "运行中…",
    outputs: "输出文件",
    download: "下载",
    preview: "预览",
    hidePreview: "收起预览",
    loadingPreview: "正在加载预览…",
    previewTruncated: "仅展示前段内容，完整内容请点击下载查看。",
    openReview: "打开交互验收页",
    elapsed: "已耗时",
    eta: "预计剩余",
    waitingFirstBatch: "正在等待本机模型返回首个批次…",
    logsTitle: "后端实时运行日志",
    showLogs: "展开日志",
    hideLogs: "收起日志",
    noLogsYet: "等待本地引擎上报进度…",
    statusQueued: "排队中",
    statusRunning: "处理中",
    statusDone: "已完成",
    statusFailed: "失败",
    stepNames: {
      "ffmpeg.extract-audio": "抽取音频",
      "whisper.transcribe": "Whisper 语音识别",
      "llm.translate-subtitles": "本地大模型翻译",
      "llm.summarize-transcript": "本地大模型纪要",
      "ffmpeg.mux-subtitles": "字幕封装回视频",
      "ffmpeg.transcode": "视频转码",
    } as Record<string, string>,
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

type StepProgressState = {
  id: string;
  capabilityId: string;
  status: "pending" | "running" | "done" | "failed";
  pct: number;
  detail?: string;
  startedAt?: number;
  finishedAt?: number;
};

type LogEntry = {
  id: number;
  ts: number;
  level: "info" | "warn" | "error";
  message: string;
  stepIndex?: number;
};

type ItemRunState = {
  item: WorkspaceFileItem;
  status: "pending" | "running" | "done" | "failed";
  activeStepIndex: number;
  steps: StepProgressState[];
  logs: LogEntry[];
  startedAt?: number;
  finishedAt?: number;
  lastUpdateAt?: number;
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

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

function formatClock(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

function buildInitialSteps(
  template: WorkflowTemplate,
  muxMode: MuxModeOption,
): StepProgressState[] {
  const ids = template.workflow.steps.map((s) => s.capability);
  if (template.id === "video-subtitles-translate" && muxMode !== "none") {
    ids.push("ffmpeg.mux-subtitles");
  }
  return ids.map((capabilityId, n) => ({
    id: `step-${n + 1}-${capabilityId}`,
    capabilityId,
    status: "pending",
    pct: 0,
  }));
}

function computeOverallPct(row: ItemRunState): number {
  if (row.status === "done") return 100;
  if (row.steps.length === 0) return 0;
  let sum = 0;
  for (const step of row.steps) {
    if (step.status === "done") sum += 100;
    else if (step.status === "running") sum += Math.max(2, step.pct);
  }
  return Math.min(99, Math.round(sum / row.steps.length));
}

function estimateStepEtaMs(
  step: StepProgressState | undefined,
  now: number,
): number | null {
  if (!step || step.status !== "running" || !step.startedAt) return null;
  if (step.pct <= 0 || step.pct >= 100) return null;
  const elapsed = now - step.startedAt;
  if (elapsed < 1000) return null;
  const remaining = (elapsed / step.pct) * (100 - step.pct);
  return Number.isFinite(remaining) && remaining > 0 ? remaining : null;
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
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [items, setItems] = useState<ItemRunState[]>([]);
  const [showLogs, setShowLogs] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [previews, setPreviews] = useState<Record<string, PreviewState>>({});
  const handleRef = useRef<JobHandle | null>(null);
  const logSeqRef = useRef(0);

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

  // Tick every second while running so elapsed time and ETA stay visibly alive.
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);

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
    setActiveJobId(null);
    setShowLogs(true);
    setPreviews({});
    setNowMs(Date.now());
    const initialSteps = buildInitialSteps(template, muxMode);
    setItems(
      selected.map((item) => ({
        item,
        status: "pending",
        activeStepIndex: -1,
        steps: initialSteps.map((s) => ({ ...s })),
        logs: [],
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
          const ts = Date.now();
          setItems((prev) => {
            if (ev.type === "job-done") return prev;
            const next = [...prev];
            const cur = next[ev.index];
            if (!cur) return prev;

            if (ev.type === "item-start") {
              next[ev.index] = {
                ...cur,
                status: "running",
                startedAt: ts,
                lastUpdateAt: ts,
              };
            } else if (ev.type === "step-start") {
              const steps = cur.steps.map((s) => ({ ...s }));
              while (steps.length < ev.stepCount) {
                steps.push({
                  id: `step-${steps.length + 1}-${ev.capabilityId}`,
                  capabilityId: ev.capabilityId,
                  status: "pending",
                  pct: 0,
                });
              }
              for (let i = 0; i < ev.stepIndex; i++) {
                if (steps[i] && steps[i]!.status !== "done") {
                  steps[i] = {
                    ...steps[i]!,
                    status: "done",
                    pct: 100,
                    finishedAt: steps[i]!.finishedAt ?? ts,
                  };
                }
              }
              steps[ev.stepIndex] = {
                id:
                  steps[ev.stepIndex]?.id ??
                  `step-${ev.stepIndex + 1}-${ev.capabilityId}`,
                capabilityId: ev.capabilityId,
                status: "running",
                pct: 0,
                startedAt: ts,
              };
              next[ev.index] = {
                ...cur,
                status: "running",
                activeStepIndex: ev.stepIndex,
                steps,
                lastUpdateAt: ts,
              };
            } else if (ev.type === "step-progress") {
              const steps = cur.steps.map((s, idx) =>
                idx === ev.stepIndex
                  ? {
                      ...s,
                      pct: ev.pct,
                      detail: ev.detail ?? s.detail,
                      ...(ev.pct >= 100
                        ? { status: "done" as const, finishedAt: ts }
                        : {}),
                    }
                  : s,
              );
              next[ev.index] = { ...cur, steps, lastUpdateAt: ts };
            } else if (ev.type === "log") {
              const logs = [
                ...cur.logs,
                {
                  id: ++logSeqRef.current,
                  ts: ev.ts || ts,
                  level: ev.level,
                  message: ev.message,
                  stepIndex: ev.stepIndex,
                },
              ].slice(-200);
              next[ev.index] = { ...cur, logs, lastUpdateAt: ts };
            } else if (ev.type === "item-done") {
              const steps = cur.steps.map((s) => ({
                ...s,
                status: "done" as const,
                pct: 100,
                finishedAt: s.finishedAt ?? ts,
              }));
              next[ev.index] = {
                ...cur,
                status: "done",
                steps,
                finishedAt: ts,
                lastUpdateAt: ts,
                outputs: ev.outputs,
              };
            } else if (ev.type === "item-error") {
              const steps = cur.steps.map((s, idx) =>
                idx === cur.activeStepIndex
                  ? { ...s, status: "failed" as const, finishedAt: ts }
                  : s,
              );
              const logs = ev.message
                ? [
                    ...cur.logs,
                    {
                      id: ++logSeqRef.current,
                      ts,
                      level: "error" as const,
                      message: `${ev.errorCode}: ${ev.message}`,
                    },
                  ]
                : cur.logs;
              next[ev.index] = {
                ...cur,
                status: "failed",
                steps,
                logs,
                finishedAt: ts,
                lastUpdateAt: ts,
                errorCode: ev.errorCode,
              };
            }
            return next;
          });
        },
      );
      handleRef.current = handle;
      setActiveJobId(handle.jobId);
      await handle.done;
    } finally {
      handleRef.current = null;
      setRunning(false);
    }
  };

  const labelForStep = (capId: string) => m.stepNames[capId] ?? capId;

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

      <div
        style={{
          display: "flex",
          gap: "0.75rem",
          flexWrap: "wrap",
          alignItems: "center",
        }}
      >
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
        {!running && activeJobId && items.some((i) => i.status === "done") && (
          <Link
            className="wf-btn-secondary"
            to="/review/$jobId"
            params={{ jobId: activeJobId }}
          >
            {m.openReview} →
          </Link>
        )}
      </div>

      {items.length > 0 && (
        <section
          className="wf-panel"
          style={{ padding: "1rem", display: "grid", gap: "0.9rem" }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "0.5rem",
            }}
          >
            <strong>{template.name[locale]}</strong>
            <button
              type="button"
              className="wf-btn-secondary"
              onClick={() => setShowLogs((prev) => !prev)}
              style={{ fontSize: "0.8rem", padding: "0.25rem 0.6rem" }}
            >
              {showLogs ? m.hideLogs : m.showLogs}
            </button>
          </div>

          {items.map((row) => {
            const overallPct = computeOverallPct(row);
            const activeStep =
              row.activeStepIndex >= 0
                ? row.steps[row.activeStepIndex]
                : undefined;
            const elapsedMs = row.startedAt
              ? (row.finishedAt ?? nowMs) - row.startedAt
              : 0;
            const etaMs = estimateStepEtaMs(activeStep, nowMs);
            const statusLabel =
              row.status === "done"
                ? m.statusDone
                : row.status === "failed"
                  ? m.statusFailed
                  : row.status === "running"
                    ? m.statusRunning
                    : m.statusQueued;

            return (
              <div
                key={row.item.relPath}
                style={{
                  display: "grid",
                  gap: "0.65rem",
                  padding: "0.75rem",
                  borderRadius: "10px",
                  border: "1px solid rgba(0,0,0,0.08)",
                  background: "rgba(255,255,255,0.45)",
                }}
              >
                {/* Header: filename, overall %, elapsed & ETA */}
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "baseline",
                    flexWrap: "wrap",
                    gap: "0.5rem",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      gap: "0.5rem",
                      alignItems: "center",
                    }}
                  >
                    <strong>{row.item.name}</strong>
                    <span
                      style={{
                        fontSize: "0.75rem",
                        padding: "0.1rem 0.45rem",
                        borderRadius: "99px",
                        background:
                          row.status === "done"
                            ? "rgba(22, 163, 74, 0.14)"
                            : row.status === "failed"
                              ? "rgba(220, 38, 38, 0.14)"
                              : "rgba(21, 128, 61, 0.10)",
                        color: row.status === "failed" ? "#b91c1c" : "#166534",
                      }}
                    >
                      {statusLabel}
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: "0.82rem",
                      opacity: 0.85,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    <strong>{overallPct}%</strong>
                    {row.startedAt && (
                      <>
                        {" · "}
                        {m.elapsed} {formatDuration(elapsedMs)}
                      </>
                    )}
                    {row.status === "running" && etaMs !== null && (
                      <>
                        {" · "}
                        {m.eta} ~{formatDuration(etaMs)}
                      </>
                    )}
                  </div>
                </div>

                {/* Overall progress bar */}
                <div
                  role="progressbar"
                  aria-valuenow={overallPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  style={{
                    height: "8px",
                    borderRadius: "99px",
                    background: "rgba(0,0,0,0.08)",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: `${overallPct}%`,
                      height: "100%",
                      borderRadius: "99px",
                      background:
                        row.status === "failed"
                          ? "#dc2626"
                          : "linear-gradient(90deg, #15803d, #22c55e)",
                      transition: "width 300ms ease",
                    }}
                  />
                </div>

                {/* Step-by-step pipeline timeline */}
                <ol
                  style={{
                    listStyle: "none",
                    margin: 0,
                    padding: 0,
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))",
                    gap: "0.45rem",
                  }}
                >
                  {row.steps.map((step, sIdx) => {
                    const stepElapsed =
                      step.startedAt && step.finishedAt
                        ? formatDuration(step.finishedAt - step.startedAt)
                        : step.startedAt && step.status === "running"
                          ? formatDuration(nowMs - step.startedAt)
                          : null;
                    const icon =
                      step.status === "done"
                        ? "✓"
                        : step.status === "failed"
                          ? "✕"
                          : step.status === "running"
                            ? "●"
                            : "○";
                    return (
                      <li
                        key={step.id}
                        style={{
                          padding: "0.45rem 0.6rem",
                          borderRadius: "8px",
                          fontSize: "0.8rem",
                          border:
                            step.status === "running"
                              ? "1px solid rgba(21, 128, 61, 0.45)"
                              : "1px solid rgba(0,0,0,0.07)",
                          background:
                            step.status === "running"
                              ? "rgba(22, 163, 74, 0.07)"
                              : step.status === "done"
                                ? "rgba(0,0,0,0.025)"
                                : "transparent",
                          opacity: step.status === "pending" ? 0.6 : 1,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            gap: "0.35rem",
                            fontWeight: step.status === "running" ? 600 : 500,
                          }}
                        >
                          <span>
                            {icon} {sIdx + 1}. {labelForStep(step.capabilityId)}
                          </span>
                          {stepElapsed && (
                            <span style={{ opacity: 0.75 }}>{stepElapsed}</span>
                          )}
                        </div>
                        {step.status === "running" && (
                          <div
                            style={{
                              marginTop: "0.2rem",
                              fontSize: "0.75rem",
                              opacity: 0.85,
                            }}
                          >
                            {step.detail
                              ? `${step.pct}% · ${step.detail}`
                              : step.pct > 0
                                ? `${step.pct}%`
                                : m.waitingFirstBatch}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>

                {/* Live backend log console */}
                {showLogs && (
                  <div
                    style={{
                      background: "#111827",
                      color: "#e5e7eb",
                      borderRadius: "8px",
                      padding: "0.6rem 0.75rem",
                      fontFamily:
                        "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
                      fontSize: "0.76rem",
                      lineHeight: 1.55,
                      maxHeight: "170px",
                      overflowY: "auto",
                    }}
                  >
                    <div
                      style={{
                        fontSize: "0.72rem",
                        color: "#9ca3af",
                        marginBottom: "0.25rem",
                      }}
                    >
                      {m.logsTitle} ({row.logs.length})
                    </div>
                    {row.logs.length === 0 ? (
                      <div style={{ color: "#9ca3af" }}>{m.noLogsYet}</div>
                    ) : (
                      row.logs.map((entry) => (
                        <div
                          key={entry.id}
                          style={{
                            color:
                              entry.level === "error"
                                ? "#fca5a5"
                                : entry.level === "warn"
                                  ? "#fcd34d"
                                  : "#e5e7eb",
                            whiteSpace: "pre-wrap",
                            wordBreak: "break-word",
                          }}
                        >
                          <span style={{ color: "#6b7280" }}>
                            [{formatClock(entry.ts)}]
                          </span>{" "}
                          {entry.message}
                        </div>
                      ))
                    )}
                  </div>
                )}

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
            );
          })}
        </section>
      )}
    </div>
  );
}
