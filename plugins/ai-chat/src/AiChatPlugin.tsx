import { useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import type {
  ChatCompletionMessageParam,
  InitProgressReport,
  WebWorkerMLCEngine,
} from "@mlc-ai/web-llm";
import { useMessages } from "@repo/i18n";
import {
  trackJobEnd,
  trackJobStart,
  usePluginId,
} from "@repo/plugin-sdk";
import { MODEL_ID, MODEL_LABEL, MODEL_VRAM_GB } from "./config";
import {
  formatElapsed,
  friendlyError,
  stripReasoning,
  translateLoadStatus,
} from "./lib/display";
import {
  aiChatMessages,
  type AiChatMessages,
  type LoadNoteKey,
} from "./messages";

type EngineStatus =
  | "checking"
  | "unsupported"
  | "ready"
  | "loading"
  | "loaded"
  | "error";
type CacheStatus = "checking" | "cached" | "missing" | "unknown";
type UiMessage = { id: string; role: "user" | "assistant"; content: string };
type DeviceInfo = { name: string | null; detail: string };
// Stored as data, rendered at paint time so a locale switch re-translates it.
type LoadNote = { key: LoadNoteKey } | { stage: string } | { error: unknown };
type ErrorState = { error: unknown } | null;

function describeLoadNote(note: LoadNote, m: AiChatMessages): string {
  if ("key" in note) return m.loadNotes[note.key];
  if ("stage" in note) return translateLoadStatus(note.stage, m);
  return friendlyError(note.error, m);
}

// LLM instruction, never rendered in the UI. It mirrors the user's language
// rather than the UI locale, so it serves both English and Chinese users.
const SYSTEM_PROMPT =
  "You are Dabang Local AI, an assistant running locally in the user's browser. Always reply in the same language the user writes in. Be accurate, concise and practical. If information is insufficient, say so clearly and never make up facts.";
const createId = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export function AiChatPlugin() {
  const m = useMessages(aiChatMessages);
  const pluginId = usePluginId() ?? "ai-chat";
  const [status, setStatus] = useState<EngineStatus>("checking");
  const [cacheStatus, setCacheStatus] = useState<CacheStatus>("checking");
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [progress, setProgress] = useState(0);
  const [loadNote, setLoadNote] = useState<LoadNote>({
    key: "checkingDevice",
  });
  const [loadSeconds, setLoadSeconds] = useState(0);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [runtimeStats, setRuntimeStats] = useState("");
  const [errorState, setErrorState] = useState<ErrorState>(null);
  const engineRef = useRef<WebWorkerMLCEngine | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function checkWebGpu() {
      if (!navigator.gpu) {
        if (!cancelled) {
          setStatus("unsupported");
          setLoadNote({ key: "noWebGpu" });
        }
        return;
      }
      try {
        const adapter = await navigator.gpu.requestAdapter({
          powerPreference: "high-performance",
        });
        if (!adapter) throw new Error("No GPU adapter found");
        const description =
          adapter.info.description || adapter.info.device || null;
        const vendor = adapter.info.vendor || "WebGPU";
        if (!cancelled) {
          setDevice({ name: description, detail: vendor });
          setStatus("ready");
          setLoadNote({ key: "checkingCache" });
        }

        try {
          const { hasModelInCache } = await import("@mlc-ai/web-llm");
          const cached = await hasModelInCache(MODEL_ID);
          if (!cancelled) {
            setCacheStatus(cached ? "cached" : "missing");
            setLoadNote({ key: cached ? "cached" : "firstDownload" });
          }
        } catch {
          if (!cancelled) {
            setCacheStatus("unknown");
            setLoadNote({ key: "cacheUnknown" });
          }
        }
      } catch (error) {
        if (!cancelled) {
          setStatus("unsupported");
          setLoadNote({ error });
        }
      }
    }
    void checkWebGpu();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "end",
    });
  }, [messages]);
  useEffect(() => () => workerRef.current?.terminate(), []);

  async function loadModel() {
    if (status === "loading" || status === "loaded") return;
    setStatus("loading");
    setProgress(0);
    setLoadSeconds(0);
    setErrorState(null);
    setRuntimeStats("");
    setLoadNote({ key: "preparing" });
    const worker = new Worker(new URL("./llm.worker.ts", import.meta.url), {
      type: "module",
    });
    workerRef.current?.terminate();
    workerRef.current = worker;
    const onProgress = (report: InitProgressReport) => {
      setProgress(Math.round(Math.min(1, Math.max(0, report.progress)) * 100));
      setLoadSeconds(report.timeElapsed);
      setLoadNote({ stage: report.text });
    };
    const startedAt = trackJobStart({ pluginId, jobType: "model_load" });
    try {
      const { CreateWebWorkerMLCEngine } = await import("@mlc-ai/web-llm");
      const engine = await CreateWebWorkerMLCEngine(worker, MODEL_ID, {
        initProgressCallback: onProgress,
        logLevel: "WARN",
      });
      engineRef.current = engine;
      setProgress(100);
      setStatus("loaded");
      setCacheStatus("cached");
      setLoadNote({ key: "ready" });
      trackJobEnd({
        pluginId,
        jobType: "model_load",
        outcome: "done",
        durationMs: Date.now() - startedAt,
      });
      window.setTimeout(() => inputRef.current?.focus(), 0);
    } catch (error) {
      trackJobEnd({
        pluginId,
        jobType: "model_load",
        outcome: "error",
        durationMs: Date.now() - startedAt,
        error,
      });
      worker.terminate();
      workerRef.current = null;
      engineRef.current = null;
      setStatus("error");
      setErrorState({ error });
      setLoadNote({ key: "failed" });
    }
  }

  async function sendMessage(text: string) {
    const prompt = text.trim();
    const engine = engineRef.current;
    if (!prompt || !engine || status !== "loaded" || isGenerating) return;
    const userMessage: UiMessage = {
      id: createId(),
      role: "user",
      content: prompt,
    };
    const assistantId = createId();
    const history = [...messages, userMessage];
    setInput("");
    setErrorState(null);
    setRuntimeStats("");
    setMessages([
      ...history,
      { id: assistantId, role: "assistant", content: "" },
    ]);
    setIsGenerating(true);
    const apiMessages: ChatCompletionMessageParam[] = [
      { role: "system", content: SYSTEM_PROMPT },
      ...history.map((message) => ({
        role: message.role,
        content: message.content,
      })),
    ];
    const startedAt = trackJobStart({ pluginId, jobType: "chat_completion" });
    try {
      const chunks = await engine.chat.completions.create({
        messages: apiMessages,
        model: MODEL_ID,
        stream: true,
        temperature: 0.7,
        top_p: 0.9,
        max_tokens: 768,
      });
      let answer = "";
      for await (const chunk of chunks) {
        answer += chunk.choices[0]?.delta.content ?? "";
        const visibleAnswer = stripReasoning(answer);
        setMessages((current) =>
          current.map((message) =>
            message.id === assistantId
              ? { ...message, content: visibleAnswer }
              : message,
          ),
        );
      }
      if (!stripReasoning(answer).trim()) {
        setMessages((current) =>
          current.map((message) =>
            message.id === assistantId
              ? {
                  ...message,
                  content: m.noAnswer,
                }
              : message,
          ),
        );
      }
      setRuntimeStats(await engine.runtimeStatsText());
      trackJobEnd({
        pluginId,
        jobType: "chat_completion",
        outcome: "done",
        durationMs: Date.now() - startedAt,
      });
    } catch (error) {
      trackJobEnd({
        pluginId,
        jobType: "chat_completion",
        outcome: "error",
        durationMs: Date.now() - startedAt,
        error,
      });
      const message = friendlyError(error, m);
      setErrorState({ error });
      setMessages((current) =>
        current.map((item) =>
          item.id === assistantId && !item.content
            ? { ...item, content: m.generationFailed(message) }
            : item,
        ),
      );
    } finally {
      setIsGenerating(false);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void sendMessage(input);
  }
  function handleInputKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendMessage(input);
    }
  }
  function clearConversation() {
    if (isGenerating) return;
    setMessages([]);
    setRuntimeStats("");
    setErrorState(null);
    void engineRef.current?.resetChat();
    inputRef.current?.focus();
  }

  const canChat = status === "loaded";
  const isCacheChecking = cacheStatus === "checking";
  const cacheLabel = m.cache[cacheStatus];
  const statusLabel = m.status[status];
  const loadText = describeLoadNote(loadNote, m);
  const errorMessage = errorState ? friendlyError(errorState.error, m) : "";

  return (
    <div className="app-shell tool-page ai-tool">
      <div className="ai-page-status">
        <span>LOCAL-FIRST AI</span>
        <div className={`status-pill status-${status}`}>
          <span className="status-dot" />
          {statusLabel}
        </div>
      </div>
      <main className="workspace">
        <aside className="control-panel">
          <div className="eyebrow">LOCAL-FIRST AI</div>
          <h1>
            {m.titleLine1}
            <br />
            {m.titleLine2}
          </h1>
          <p className="intro">{m.intro}</p>

          <section className="model-card" aria-label={m.modelInfo}>
            <div className="model-card-head">
              <div className="model-icon" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
              <div>
                <span className="caption">{m.currentModel}</span>
                <strong>{MODEL_LABEL}</strong>
              </div>
              <span className={`cache-badge cache-${cacheStatus}`}>
                {cacheLabel}
              </span>
            </div>
            <dl className="model-specs">
              <div>
                <dt>{m.quantization}</dt>
                <dd>4-bit</dd>
              </div>
              <div>
                <dt>{m.context}</dt>
                <dd>4,096</dd>
              </div>
              <div>
                <dt>{m.vramLabel}</dt>
                <dd>{m.vram(MODEL_VRAM_GB)}</dd>
              </div>
            </dl>
          </section>

          <section className="device-card">
            <div className="section-title-row">
              <span className="caption">{m.deviceCheck}</span>
              <span
                className={
                  status === "unsupported" ? "check-badge bad" : "check-badge"
                }
              >
                {status === "checking"
                  ? m.deviceChecking
                  : status === "unsupported"
                    ? m.deviceUnavailable
                    : m.devicePassed}
              </span>
            </div>
            <strong>
              {device
                ? (device.name ?? m.gpuFallback)
                : status === "unsupported"
                  ? m.noWebGpuDetected
                  : m.detectingGpu}
            </strong>
            <p>{device ? m.webGpuAvailable(device.detail) : loadText}</p>
          </section>

          {(status === "ready" ||
            status === "loading" ||
            status === "error") && (
            <section className="loader-card" aria-live="polite">
              <div className="load-copy">
                <strong>
                  {status === "loading"
                    ? `${progress}%`
                    : status === "error"
                      ? m.loadInterrupted
                      : isCacheChecking
                        ? m.checkCache
                        : cacheStatus === "cached"
                          ? m.modelCached
                          : m.readyToLoad}
                </strong>
                <span>{loadText}</span>
              </div>
              <div className="progress-track" aria-label={m.progressLabel}>
                <div
                  className="progress-fill"
                  style={{ width: `${progress}%` }}
                />
              </div>
              {status === "loading" && (
                <small>{m.elapsed(formatElapsed(loadSeconds, m))}</small>
              )}
              {status !== "loading" && (
                <button
                  className="primary-button"
                  type="button"
                  onClick={() => void loadModel()}
                  disabled={isCacheChecking}
                >
                  {status === "error"
                    ? m.reload
                    : isCacheChecking
                      ? m.checkingLocalCache
                      : cacheStatus === "cached"
                        ? m.loadFromCache
                        : m.downloadAndLoad}
                </button>
              )}
              {status === "ready" && (
                <p className="consent-note">
                  {cacheStatus === "cached"
                    ? m.consentCached
                    : cacheStatus === "missing"
                      ? m.consentMissing
                      : m.consentPending}
                </p>
              )}
            </section>
          )}

          {status === "unsupported" && (
            <section className="compatibility-warning">
              <strong>{m.unsupportedTitle}</strong>
              <p>{m.unsupportedBody}</p>
            </section>
          )}
          <div className="privacy-line">
            <span className="lock-icon" aria-hidden="true" />
            <span>
              <strong>{m.privacyTitle}</strong> {m.privacyBody}
            </span>
          </div>
        </aside>

        <section className="chat-panel" aria-label={m.chatLabel}>
          <div className="chat-header">
            <div>
              <span className="caption">{m.session}</span>
              <h2>{m.assistantTitle}</h2>
            </div>
            <button
              className="ghost-button"
              type="button"
              onClick={clearConversation}
              disabled={!messages.length || isGenerating}
            >
              {m.clearChat}
            </button>
          </div>
          <div className="messages" aria-live="polite">
            {messages.length === 0 ? (
              <div className="empty-state">
                <div className="orb" aria-hidden="true">
                  <span />
                </div>
                <p className="empty-kicker">100% ON-DEVICE</p>
                <h2>{canChat ? m.emptyReady : m.emptyIdle}</h2>
                <p>{canChat ? m.emptyReadyBody : m.emptyIdleBody}</p>
                <div className="starter-grid">
                  {m.starters.map((starter) => (
                    <button
                      key={starter}
                      type="button"
                      onClick={() => void sendMessage(starter)}
                      disabled={!canChat}
                    >
                      <span>{starter}</span>
                      <span aria-hidden="true">↗</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="message-list">
                {messages.map((message) => (
                  <article
                    className={`message message-${message.role}`}
                    key={message.id}
                  >
                    <div className="avatar" aria-hidden="true">
                      {message.role === "user" ? m.youAvatar : "D"}
                    </div>
                    <div className="message-body">
                      <span className="message-author">
                        {message.role === "user" ? m.you : "Dabang Local AI"}
                      </span>
                      <div className="message-content">
                        {message.content || (
                          <span className="typing">
                            <i />
                            <i />
                            <i />
                          </span>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
                <div ref={messagesEndRef} />
              </div>
            )}
          </div>
          <div className="composer-area">
            {errorMessage && (
              <div className="inline-error" role="alert">
                {errorMessage}
              </div>
            )}
            {runtimeStats && (
              <div className="runtime-stats">
                {m.runtimeStats(runtimeStats)}
              </div>
            )}
            <form className="composer" onSubmit={handleSubmit}>
              <textarea
                ref={inputRef}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder={
                  canChat ? m.inputPlaceholder : m.inputDisabledPlaceholder
                }
                rows={1}
                disabled={!canChat || isGenerating}
                aria-label={m.inputLabel}
              />
              {isGenerating ? (
                <button
                  className="send-button stop-button"
                  type="button"
                  onClick={() => engineRef.current?.interruptGenerate()}
                  aria-label={m.stop}
                >
                  <span />
                </button>
              ) : (
                <button
                  className="send-button"
                  type="submit"
                  disabled={!canChat || !input.trim()}
                  aria-label={m.send}
                >
                  <span aria-hidden="true">↑</span>
                </button>
              )}
            </form>
            <div className="composer-meta">
              <span>{m.shortcuts}</span>
              <span>{MODEL_LABEL}</span>
            </div>
          </div>
        </section>
      </main>
      <footer>
        <span>DABANG LAB · LOCAL AI MVP</span>
        <span>{m.disclaimer}</span>
      </footer>
    </div>
  );
}
