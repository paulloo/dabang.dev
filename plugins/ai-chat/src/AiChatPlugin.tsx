import { useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import type {
  ChatCompletionMessageParam,
  InitProgressReport,
  WebWorkerMLCEngine,
} from "@mlc-ai/web-llm";
import { MODEL_ID, MODEL_LABEL, MODEL_VRAM } from "./config";
import {
  formatElapsed,
  friendlyError,
  stripReasoning,
  translateLoadStatus,
} from "./lib/display";

type EngineStatus =
  | "checking"
  | "unsupported"
  | "ready"
  | "loading"
  | "loaded"
  | "error";
type CacheStatus = "checking" | "cached" | "missing" | "unknown";
type UiMessage = { id: string; role: "user" | "assistant"; content: string };
type DeviceInfo = { name: string; detail: string };

const SYSTEM_PROMPT =
  "你是 Dabang Local AI，一个运行在用户浏览器本地的中文助手。回答应准确、简洁、实用。当信息不足时明确说明，不编造事实。";
const STARTERS = [
  "用简单的话解释 WebGPU 是什么",
  "帮我制定今天的工作计划",
  "写一段产品发布介绍",
];
const createId = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export function AiChatPlugin() {
  const [status, setStatus] = useState<EngineStatus>("checking");
  const [cacheStatus, setCacheStatus] = useState<CacheStatus>("checking");
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [progress, setProgress] = useState(0);
  const [loadText, setLoadText] = useState("正在检查浏览器与显卡能力…");
  const [loadSeconds, setLoadSeconds] = useState(0);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [runtimeStats, setRuntimeStats] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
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
          setLoadText("当前浏览器未提供 WebGPU");
        }
        return;
      }
      try {
        const adapter = await navigator.gpu.requestAdapter({
          powerPreference: "high-performance",
        });
        if (!adapter) throw new Error("未找到可用的 GPU 适配器");
        const description =
          adapter.info.description || adapter.info.device || "可用 GPU";
        const vendor = adapter.info.vendor || "WebGPU";
        if (!cancelled) {
          setDevice({ name: description, detail: vendor });
          setStatus("ready");
          setLoadText("正在检查浏览器模型缓存…");
        }

        try {
          const { hasModelInCache } = await import("@mlc-ai/web-llm");
          const cached = await hasModelInCache(MODEL_ID);
          if (!cancelled) {
            setCacheStatus(cached ? "cached" : "missing");
            setLoadText(
              cached ? "模型已保存在当前浏览器" : "首次使用需要下载模型",
            );
          }
        } catch {
          if (!cancelled) {
            setCacheStatus("unknown");
            setLoadText("无法确认缓存状态，加载时将自动检查");
          }
        }
      } catch (error) {
        if (!cancelled) {
          setStatus("unsupported");
          setLoadText(friendlyError(error));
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
    setErrorMessage("");
    setRuntimeStats("");
    setLoadText("正在准备本地推理环境…");
    const worker = new Worker(new URL("./llm.worker.ts", import.meta.url), {
      type: "module",
    });
    workerRef.current?.terminate();
    workerRef.current = worker;
    const onProgress = (report: InitProgressReport) => {
      setProgress(Math.round(Math.min(1, Math.max(0, report.progress)) * 100));
      setLoadSeconds(report.timeElapsed);
      setLoadText(translateLoadStatus(report.text));
    };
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
      setLoadText("模型已就绪，对话将在本机运行");
      window.setTimeout(() => inputRef.current?.focus(), 0);
    } catch (error) {
      worker.terminate();
      workerRef.current = null;
      engineRef.current = null;
      setStatus("error");
      setErrorMessage(friendlyError(error));
      setLoadText("模型加载失败");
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
    setErrorMessage("");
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
                  content: "本次没有生成有效内容，请换一种问法重试。",
                }
              : message,
          ),
        );
      }
      setRuntimeStats(await engine.runtimeStatsText());
    } catch (error) {
      const message = friendlyError(error);
      setErrorMessage(message);
      setMessages((current) =>
        current.map((item) =>
          item.id === assistantId && !item.content
            ? { ...item, content: `生成失败：${message}` }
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
    setErrorMessage("");
    void engineRef.current?.resetChat();
    inputRef.current?.focus();
  }

  const canChat = status === "loaded";
  const isCacheChecking = cacheStatus === "checking";
  const cacheLabel =
    cacheStatus === "cached"
      ? "已缓存"
      : cacheStatus === "missing"
        ? "未缓存"
        : cacheStatus === "unknown"
          ? "状态未知"
          : "检查中";
  const statusLabel =
    status === "loaded"
      ? "本地运行中"
      : status === "loading"
        ? "正在加载"
        : status === "unsupported"
          ? "设备不兼容"
          : status === "error"
            ? "需要重试"
            : status === "ready"
              ? "等待加载"
              : "正在检测";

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
            你的浏览器，
            <br />
            就是 AI 运行环境。
          </h1>
          <p className="intro">
            模型下载到本地后，问题与回答都留在当前设备。无需账号、无需 API
            Key、无需推理服务器。
          </p>

          <section className="model-card" aria-label="模型信息">
            <div className="model-card-head">
              <div className="model-icon" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
              <div>
                <span className="caption">当前模型</span>
                <strong>{MODEL_LABEL}</strong>
              </div>
              <span className={`cache-badge cache-${cacheStatus}`}>
                {cacheLabel}
              </span>
            </div>
            <dl className="model-specs">
              <div>
                <dt>量化</dt>
                <dd>4-bit</dd>
              </div>
              <div>
                <dt>上下文</dt>
                <dd>4,096</dd>
              </div>
              <div>
                <dt>显存需求</dt>
                <dd>{MODEL_VRAM}</dd>
              </div>
            </dl>
          </section>

          <section className="device-card">
            <div className="section-title-row">
              <span className="caption">设备检查</span>
              <span
                className={
                  status === "unsupported" ? "check-badge bad" : "check-badge"
                }
              >
                {status === "checking"
                  ? "检测中"
                  : status === "unsupported"
                    ? "不可用"
                    : "通过"}
              </span>
            </div>
            <strong>
              {device?.name ??
                (status === "unsupported" ? "未检测到 WebGPU" : "正在识别 GPU")}
            </strong>
            <p>{device ? `${device.detail} · WebGPU 可用` : loadText}</p>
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
                      ? "加载中断"
                      : isCacheChecking
                        ? "检查缓存"
                        : cacheStatus === "cached"
                          ? "模型已缓存"
                          : "准备就绪"}
                </strong>
                <span>{loadText}</span>
              </div>
              <div className="progress-track" aria-label="模型加载进度">
                <div
                  className="progress-fill"
                  style={{ width: `${progress}%` }}
                />
              </div>
              {status === "loading" && (
                <small>
                  已用时 {formatElapsed(loadSeconds)}，请保持页面开启
                </small>
              )}
              {status !== "loading" && (
                <button
                  className="primary-button"
                  type="button"
                  onClick={() => void loadModel()}
                  disabled={isCacheChecking}
                >
                  {status === "error"
                    ? "重新加载模型"
                    : isCacheChecking
                      ? "正在检查本地缓存…"
                      : cacheStatus === "cached"
                        ? "从本地缓存加载"
                        : "下载并加载模型"}
                </button>
              )}
              {status === "ready" && (
                <p className="consent-note">
                  {cacheStatus === "cached"
                    ? "点击后只初始化模型并占用 GPU，不会重新下载模型参数。"
                    : cacheStatus === "missing"
                      ? "点击后会下载模型文件，并保存在当前网站的浏览器缓存中。"
                      : "缓存检查完成后即可加载模型。"}
                </p>
              )}
            </section>
          )}

          {status === "unsupported" && (
            <section className="compatibility-warning">
              <strong>此设备暂时无法运行</strong>
              <p>
                请使用启用了硬件加速的最新版 Chrome 或 Edge，并通过 HTTPS 或
                localhost 访问。
              </p>
            </section>
          )}
          <div className="privacy-line">
            <span className="lock-icon" aria-hidden="true" />
            <span>
              <strong>本地隐私</strong> 对话不会发送到 Dabang 服务器
            </span>
          </div>
        </aside>

        <section className="chat-panel" aria-label="本地 AI 对话">
          <div className="chat-header">
            <div>
              <span className="caption">会话</span>
              <h2>本地助手</h2>
            </div>
            <button
              className="ghost-button"
              type="button"
              onClick={clearConversation}
              disabled={!messages.length || isGenerating}
            >
              清空对话
            </button>
          </div>
          <div className="messages" aria-live="polite">
            {messages.length === 0 ? (
              <div className="empty-state">
                <div className="orb" aria-hidden="true">
                  <span />
                </div>
                <p className="empty-kicker">100% ON-DEVICE</p>
                <h2>{canChat ? "模型已准备好" : "一次下载，之后本地使用"}</h2>
                <p>
                  {canChat
                    ? "现在可以开始提问。回答速度取决于本机 GPU 性能。"
                    : "首次加载需要下载模型。完成后，推理过程不依赖云端 AI 服务。"}
                </p>
                <div className="starter-grid">
                  {STARTERS.map((starter) => (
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
                      {message.role === "user" ? "你" : "D"}
                    </div>
                    <div className="message-body">
                      <span className="message-author">
                        {message.role === "user" ? "你" : "Dabang Local AI"}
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
              <div className="runtime-stats">本次运行：{runtimeStats}</div>
            )}
            <form className="composer" onSubmit={handleSubmit}>
              <textarea
                ref={inputRef}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder={
                  canChat ? "输入你的问题…" : "模型加载完成后即可对话"
                }
                rows={1}
                disabled={!canChat || isGenerating}
                aria-label="对话输入"
              />
              {isGenerating ? (
                <button
                  className="send-button stop-button"
                  type="button"
                  onClick={() => engineRef.current?.interruptGenerate()}
                  aria-label="停止生成"
                >
                  <span />
                </button>
              ) : (
                <button
                  className="send-button"
                  type="submit"
                  disabled={!canChat || !input.trim()}
                  aria-label="发送消息"
                >
                  <span aria-hidden="true">↑</span>
                </button>
              )}
            </form>
            <div className="composer-meta">
              <span>Enter 发送 · Shift + Enter 换行</span>
              <span>{MODEL_LABEL}</span>
            </div>
          </div>
        </section>
      </main>
      <footer>
        <span>DABANG LAB · LOCAL AI MVP</span>
        <span>模型可能产生不准确内容，请核实重要信息</span>
      </footer>
    </div>
  );
}
