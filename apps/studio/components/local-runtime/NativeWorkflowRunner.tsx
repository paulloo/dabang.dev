import { defineMessages, useLocale, useMessages } from "@repo/i18n";
import type {
  JobHandle,
  JobOutputRef,
  JobProgressEvent,
  WorkflowErrorCode,
  WorkflowTemplate,
} from "@repo/workflow-core";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { createLocalRuntimeBackend } from "../../lib/backends/local-runtime-backend";
import {
  buildWorkspaceDownloadUrl,
  fetchLocalEngines,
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
    llmModel: "Local LLM model",
    start: "Run locally",
    cancel: "Cancel",
    running: "Running…",
    outputs: "Outputs",
    download: "Download",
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
    llmModel: "本机 LLM 模型",
    start: "开始本地运行",
    cancel: "取消",
    running: "运行中…",
    outputs: "输出文件",
    download: "下载",
  },
});

type ItemRunState = {
  item: WorkspaceFileItem;
  status: "pending" | "running" | "done" | "failed";
  stepText?: string;
  pct?: number;
  outputs: readonly JobOutputRef[];
  errorCode?: WorkflowErrorCode;
};

export function NativeWorkflowRunner({
  template,
}: {
  template: WorkflowTemplate;
}) {
  const locale = useLocale();
  const wm = useMessages(workflowMessages);
  const m = useMessages(runnerMessages);
  const [engines, setEngines] = useState<LocalEngineInfo[]>([]);
  const [selected, setSelected] = useState<WorkspaceFileItem[]>([]);
  const [targetLanguage, setTargetLanguage] = useState("English");
  const [whisperModel, setWhisperModel] = useState("ggml-small");
  const [llmModel, setLlmModel] = useState("");
  const [running, setRunning] = useState(false);
  const [items, setItems] = useState<ItemRunState[]>([]);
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

  const required = template.requiredEngines ?? [];
  const missing = required.filter(
    (id) => !engines.find((e) => e.id === id && e.available),
  );
  const needsOllama = required.includes("ollama-compat");
  const ollamaMissing = needsOllama && missing.includes("ollama-compat");
  const canStart = !running && selected.length > 0 && missing.length === 0;

  const startJob = async () => {
    if (!canStart) return;
    setRunning(true);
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
            targetLanguage,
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
        }}
      >
        <label style={{ display: "grid", gap: "0.25rem" }}>
          <span>{m.whisperModel}</span>
          <input
            value={whisperModel}
            disabled={running}
            onChange={(e) => setWhisperModel(e.target.value)}
          />
        </label>
        {template.id === "video-subtitles-translate" && (
          <label style={{ display: "grid", gap: "0.25rem" }}>
            <span>{m.targetLanguage}</span>
            <input
              value={targetLanguage}
              disabled={running}
              onChange={(e) => setTargetLanguage(e.target.value)}
            />
          </label>
        )}
        {needsOllama && (
          <label style={{ display: "grid", gap: "0.25rem" }}>
            <span>{m.llmModel}</span>
            <input
              value={llmModel}
              disabled={running}
              placeholder="auto"
              onChange={(e) => setLlmModel(e.target.value)}
            />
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
                gap: "0.35rem",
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
                <div
                  style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}
                >
                  {row.outputs.map((out) => (
                    <a
                      key={out.relPath ?? out.name}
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
                  ))}
                </div>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
