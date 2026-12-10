import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import type {
  ChatCompletionMessageParam,
  WebWorkerMLCEngine,
} from "@mlc-ai/web-llm";
import { useLocale, useMessages } from "@repo/i18n";
import { trackJobEnd, trackJobStart, usePluginId } from "@repo/plugin-sdk";
import {
  LOCAL_MODELS,
  getModelById,
  loadSavedModelId,
  saveSelectedModelId,
  type LocalModelOption,
} from "./config";
import {
  ArrowRightIcon,
  ArrowUpIcon,
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  CopyIcon,
  CpuIcon,
  DownloadIcon,
  ImageIcon,
  LayersIcon,
  LockIcon,
  PaperclipIcon,
  ReasoningIcon,
  RefreshIcon,
  ShieldCheckIcon,
  SidebarIcon,
  TrashIcon,
  WrenchIcon,
} from "./icons";
import {
  buildInstantReply,
  buildSystemPrompt,
  getToolItem,
  getWorkflowItem,
  matchLocalAction,
  parseLlmActionBlock,
  type DabangAction,
} from "./lib/actions";
import {
  formatElapsed,
  friendlyError,
  splitReasoning,
  translateLoadStatus,
} from "./lib/display";
import { MarkdownContent } from "./lib/markdown";
import {
  aiChatMessages,
  type AiChatMessages,
  type CacheStatusKey,
  type EngineStatusKey,
} from "./messages";
import {
  clearWebLlmError,
  ensureWebGpuChecked,
  getWebLlmEngine,
  getWebLlmSnapshot,
  setWebLlmError,
  startWebLlmModelLoad,
  subscribeWebLlm,
  syncWebLlmNoteForSelection,
  type DeviceInfo,
  type LoadNote,
} from "./lib/webllm-store";

export type ExternalLlmProvider = {
  id: string;
  label: { en: string; zh: string };
  endpoint?: string;
  models: readonly string[];
  streamChat(params: {
    model: string;
    messages: readonly {
      role: "system" | "user" | "assistant";
      content: string;
    }[];
    signal?: AbortSignal;
    onDelta: (chunk: { delta: string; reasoning: string }) => void;
  }): Promise<void>;
};

export interface AiChatPluginProps {
  onNavigate?: (path: string) => void;
  externalLlm?: ExternalLlmProvider | null;
  renderWorkflowAction?: (props: {
    templateId: string;
    initialFiles: readonly File[];
    initialRemoveBackground?: boolean;
    onOpenFullPage: (templateId: string) => void;
  }) => ReactNode;
}

type EngineStatus = EngineStatusKey;
type CacheStatus = CacheStatusKey;

type AttachmentItem = {
  id: string;
  file: File;
  previewUrl: string | null;
  isImage: boolean;
};

type UiMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  thinking?: string;
  isThinking?: boolean;
  isStreaming?: boolean;
  attachments?: readonly AttachmentItem[];
  action?: DabangAction | null;
  actionFiles?: readonly File[];
  needModelPrompt?: boolean;
};

const createId = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

function describeLoadNote(note: LoadNote, m: AiChatMessages): string {
  if ("key" in note) return m.loadNotes[note.key];
  if ("stage" in note) return translateLoadStatus(note.stage, m);
  return friendlyError(note.error, m);
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isImageFile(file: File): boolean {
  return (
    file.type.startsWith("image/") ||
    /\.(?:jpe?g|png|webp|gif|bmp|tiff?|avif|svg)$/i.test(file.name)
  );
}

function safeCreateObjectUrl(file: File): string | null {
  if (typeof URL.createObjectURL !== "function") return null;
  try {
    return URL.createObjectURL(file);
  } catch {
    return null;
  }
}

function safeRevokeObjectUrl(url: string | null | undefined): void {
  if (!url || typeof URL.revokeObjectURL !== "function") return;
  try {
    URL.revokeObjectURL(url);
  } catch {
    // Ignore invalid or already revoked object URLs.
  }
}

function ActionCardView({
  action,
  actionFiles,
  locale,
  m,
  onNavigate,
  renderWorkflowAction,
}: {
  action: DabangAction;
  actionFiles: readonly File[];
  locale: "en" | "zh";
  m: AiChatMessages;
  onNavigate?: (path: string) => void;
  renderWorkflowAction?: AiChatPluginProps["renderWorkflowAction"];
}) {
  if (action.type === "workflow") {
    if (renderWorkflowAction) {
      return (
        <div className="ai-action-wrap">
          {renderWorkflowAction({
            templateId: action.templateId,
            initialFiles: actionFiles,
            initialRemoveBackground: action.removeBackground,
            onOpenFullPage: (templateId) => {
              onNavigate?.(`/workflows/${templateId}`);
            },
          })}
        </div>
      );
    }

    const wf = getWorkflowItem(action.templateId);
    const steps = locale === "zh" ? wf.stepsZh : wf.steps;

    return (
      <section className="ai-action-card" aria-label={wf.title[locale]}>
        <header className="ai-action-head">
          <div className="ai-action-title-group">
            <span className="ai-action-kicker">{m.workflowMatchBadge}</span>
            <h4>{wf.title[locale]}</h4>
          </div>
          <span className="ai-local-pill">
            <LockIcon />
            <span>{m.localOnlyBadge}</span>
          </span>
        </header>
        <p className="ai-action-desc">{wf.description[locale]}</p>
        <ol className="ai-action-steps">
          {steps.map((step, idx) => (
            <li key={step}>
              {idx > 0 && (
                <span className="ai-step-sep" aria-hidden="true">
                  →
                </span>
              )}
              <span className="ai-step-chip">{step}</span>
            </li>
          ))}
        </ol>
        <footer className="ai-action-foot">
          <span className="ai-action-meta">
            {actionFiles.length > 0
              ? m.attachedReady(actionFiles.length)
              : `${wf.aspect} · ${wf.dimensions}`}
          </span>
          <button
            type="button"
            className="ai-btn-primary"
            onClick={() => onNavigate?.(wf.route)}
          >
            <span>{m.openWorkflow}</span>
            <ArrowRightIcon />
          </button>
        </footer>
      </section>
    );
  }

  const tool = getToolItem(action.route);
  return (
    <section
      className="ai-action-card ai-tool-card"
      aria-label={tool.title[locale]}
    >
      <header className="ai-action-head">
        <div className="ai-action-title-group">
          <span className="ai-action-kicker">
            <WrenchIcon />
            <span>{m.toolMatchBadge}</span>
          </span>
          <h4>{tool.title[locale]}</h4>
        </div>
        <span className="ai-local-pill">
          <LockIcon />
          <span>{m.localOnlyBadge}</span>
        </span>
      </header>
      <p className="ai-action-desc">{tool.description[locale]}</p>
      <footer className="ai-action-foot">
        <ul className="ai-tool-caps">
          {tool.capabilities.map((cap) => (
            <li key={cap}>{cap}</li>
          ))}
        </ul>
        <button
          type="button"
          className="ai-btn-primary"
          onClick={() => onNavigate?.(tool.route)}
        >
          <span>{m.openTool}</span>
          <ArrowRightIcon />
        </button>
      </footer>
    </section>
  );
}

function WorkbenchRail({
  railId,
  railOpen,
  status,
  selectedModel,
  loadedModelId,
  loadingModelId,
  cacheMap,
  device,
  progress,
  loadSeconds,
  loadNote,
  isGenerating,
  m,
  locale,
  externalLlm,
  activeExternalModel,
  onSelectExternalModel,
  onSelectModel,
  onLoadModel,
}: {
  railId: string;
  railOpen: boolean;
  status: EngineStatus;
  selectedModel: LocalModelOption;
  loadedModelId: string | null;
  loadingModelId: string | null;
  cacheMap: Record<string, CacheStatus>;
  device: DeviceInfo | null;
  progress: number;
  loadSeconds: number;
  loadNote: LoadNote;
  isGenerating: boolean;
  m: AiChatMessages;
  locale: "en" | "zh";
  externalLlm?: ExternalLlmProvider | null;
  activeExternalModel: string | null;
  onSelectExternalModel: (model: string | null) => void;
  onSelectModel: (id: string) => void;
  onLoadModel: (id: string) => void;
}) {
  const selectedCache = cacheMap[selectedModel.id] ?? "checking";
  const isSelectedLoaded =
    status === "loaded" && loadedModelId === selectedModel.id;
  const isSwitchPending =
    loadedModelId !== null &&
    loadedModelId !== selectedModel.id &&
    status !== "loading";
  const isCacheChecking = selectedCache === "checking";
  const loadText = describeLoadNote(loadNote, m);
  const effectiveProgress = isSelectedLoaded
    ? 100
    : status === "loading" && loadingModelId === selectedModel.id
      ? progress
      : 0;

  const railBadgeLabel =
    status === "loaded"
      ? m.railReadyBadge
      : status === "loading"
        ? m.status.loading
        : status === "unsupported"
          ? m.status.unsupported
          : m.railInstantBadge;

  const railBadgeTone =
    status === "loaded"
      ? "is-ready"
      : status === "unsupported" || status === "error"
        ? "is-warn"
        : "is-instant";

  return (
    <aside
      id={railId}
      className={`ai-rail${railOpen ? "" : " is-collapsed"}`}
      hidden={!railOpen}
      data-open={railOpen ? "true" : "false"}
      aria-label={m.railTitle}
    >
      <div className="ai-rail-scroll">
        <div className="ai-rail-header">
          <div>
            <p className="ai-kicker">{m.railKicker}</p>
            <h1 className="ai-rail-title">{m.railTitle}</h1>
          </div>
          <span className={`ai-rail-pill ${railBadgeTone}`}>
            <span className="ai-pill-dot" aria-hidden="true" />
            <span>{railBadgeLabel}</span>
          </span>
        </div>

        {externalLlm && externalLlm.models.length > 0 && (
          <div
            className="ai-external-llm-box"
            style={{
              padding: "0.75rem",
              borderRadius: "10px",
              border: "1px solid rgba(15, 118, 110, 0.28)",
              background: "rgba(15, 118, 110, 0.06)",
              marginBottom: "0.75rem",
              display: "grid",
              gap: "0.5rem",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "0.5rem",
              }}
            >
              <strong style={{ fontSize: "0.82rem" }}>
                {externalLlm.label[locale]}
              </strong>
              <span
                className="ai-rail-pill is-ready"
                style={{ fontSize: "0.7rem" }}
              >
                {locale === "zh"
                  ? `${externalLlm.models.length} 个模型 · 零下载`
                  : `${externalLlm.models.length} models · Ready`}
              </span>
            </div>
            <select
              aria-label={externalLlm.label[locale]}
              value={activeExternalModel ?? ""}
              disabled={isGenerating}
              onChange={(e) => onSelectExternalModel(e.target.value || null)}
              style={{
                width: "100%",
                padding: "0.4rem 0.5rem",
                borderRadius: "6px",
                fontSize: "0.82rem",
              }}
            >
              <option value="">
                {locale === "zh"
                  ? "切换回浏览器 WebGPU 模型…"
                  : "Use Browser WebGPU model…"}
              </option>
              {externalLlm.models.map((modelName) => (
                <option key={modelName} value={modelName}>
                  {modelName}
                </option>
              ))}
            </select>
          </div>
        )}

        <div
          className="ai-model-list"
          role="radiogroup"
          aria-label={m.selectModel}
        >
          {LOCAL_MODELS.map((model) => {
            const isSelected = model.id === selectedModel.id;
            const isActiveLoaded =
              status === "loaded" && loadedModelId === model.id;
            const modelCache = cacheMap[model.id] ?? "checking";
            const disableSelect = status === "loading" || isGenerating;

            return (
              <button
                key={model.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                className={`ai-model-option${isSelected ? " is-selected" : ""}${isActiveLoaded ? " is-loaded" : ""}`}
                data-model-id={model.id}
                disabled={disableSelect}
                onClick={() => onSelectModel(model.id)}
              >
                <div className="ai-model-row-top">
                  <span className="ai-model-radio-wrap">
                    <span className="ai-radio-dot" aria-hidden="true">
                      {isSelected && <span className="ai-radio-inner" />}
                    </span>
                    <span className="ai-model-name">{model.label}</span>
                  </span>
                  {status === "unsupported" ? (
                    <span className="ai-cache-tag is-neutral">
                      {m.deviceUnavailable}
                    </span>
                  ) : modelCache === "cached" ? (
                    <span className="ai-cache-tag is-cached">
                      {m.cache.cached}
                    </span>
                  ) : modelCache === "missing" ? (
                    <span className="ai-cache-tag is-download">
                      <DownloadIcon />
                      <span>{m.downloadBadge}</span>
                    </span>
                  ) : (
                    <span className="ai-cache-tag is-neutral">
                      {m.cache[modelCache]}
                    </span>
                  )}
                </div>
                <div className="ai-model-row-meta">
                  <span>{m.modelRoles[model.role]}</span>
                  <span aria-hidden="true">·</span>
                  <span>{m.vram(model.vramGb)}</span>
                  {model.recommended && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="ai-rec-tag">{m.recommendedBadge}</span>
                    </>
                  )}
                  {model.hasThinking && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{m.thinkingBadge}</span>
                    </>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        <section className="ai-hardware-card" aria-live="polite">
          <div className="ai-hw-head">
            <div className="ai-hw-title">
              <CpuIcon />
              <span>
                {status === "unsupported"
                  ? m.noWebGpuDetected
                  : device
                    ? m.webgpuReady
                    : m.detectingGpu}
              </span>
            </div>
            <span className="ai-hw-stat">
              {status === "loading"
                ? `${progress}% · ${formatElapsed(loadSeconds, m)}`
                : isSelectedLoaded
                  ? "100%"
                  : `${selectedModel.quantization} · ${m.vram(selectedModel.vramGb)}`}
            </span>
          </div>

          <p className="ai-hw-detail">
            {device
              ? (device.name ?? m.gpuFallback)
              : status === "unsupported"
                ? m.loadNotes.noWebGpu
                : loadText}
          </p>

          {status !== "unsupported" && (
            <>
              <div
                className="ai-progress-track"
                role="progressbar"
                aria-label={m.progressLabel}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={effectiveProgress}
              >
                <div
                  className="ai-progress-fill"
                  style={{ width: `${effectiveProgress}%` }}
                />
              </div>

              {status === "loading" ? (
                <p className="ai-hw-note">
                  {loadText} — {m.elapsed(formatElapsed(loadSeconds, m))}
                </p>
              ) : isSelectedLoaded ? (
                <p className="ai-hw-note is-ok">
                  {selectedModel.label} · {m.modelActive}
                </p>
              ) : (
                <>
                  <button
                    type="button"
                    className="ai-btn-primary ai-hw-btn"
                    disabled={isCacheChecking || isGenerating}
                    onClick={() => onLoadModel(selectedModel.id)}
                  >
                    {isSwitchPending
                      ? m.switchModel
                      : status === "error"
                        ? m.reload
                        : isCacheChecking
                          ? m.checkingLocalCache
                          : m.loadModel}
                  </button>
                  <p className="ai-hw-note">
                    {selectedCache === "cached"
                      ? m.consentCached
                      : selectedCache === "missing"
                        ? m.consentMissing
                        : m.consentPending}
                  </p>
                </>
              )}
            </>
          )}

          {status === "unsupported" && (
            <div className="ai-hw-unsupported">
              <strong>{m.unsupportedTitle}</strong>
              <p>{m.unsupportedBody}</p>
            </div>
          )}
        </section>
      </div>

      <div className="ai-rail-footer">
        <LayersIcon />
        <span>{m.capabilitiesStrip}</span>
      </div>
    </aside>
  );
}

/**
 * Editorial Local AI Workbench combining an instant bilingual workflow & tool
 * router with an optional multi-model WebGPU on-device LLM engine.
 */
export function AiChatPlugin({
  onNavigate,
  externalLlm,
  renderWorkflowAction,
}: AiChatPluginProps = {}) {
  const locale = useLocale();
  const m = useMessages(aiChatMessages);
  const pluginId = usePluginId() ?? "ai-chat";
  const railId = useId();
  const composerId = useId();

  const [selectedModelId, setSelectedModelId] = useState<string>(() =>
    loadSavedModelId(),
  );
  const store = useSyncExternalStore(
    subscribeWebLlm,
    getWebLlmSnapshot,
    getWebLlmSnapshot,
  );
  const {
    loadedModelId,
    loadingModelId,
    cacheMap,
    status,
    device,
    progress,
    loadSeconds,
    loadNote,
    errorState,
  } = store;

  // undefined = auto-prefer first detected local Ollama model when WebLLM is idle;
  // null = user explicitly switched back to browser WebGPU; string = chosen external model.
  const [externalChoice, setExternalChoice] = useState<
    string | null | undefined
  >(undefined);
  const activeExternalModel = useMemo(() => {
    if (!externalLlm || externalLlm.models.length === 0) return null;
    if (externalChoice === null) return null;
    if (
      typeof externalChoice === "string" &&
      externalLlm.models.includes(externalChoice)
    ) {
      return externalChoice;
    }
    if (status === "loaded" || status === "loading") return null;
    return externalLlm.models[0] ?? null;
  }, [externalChoice, externalLlm, status]);

  const [railOpen, setRailOpen] = useState(true);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [attachedFiles, setAttachedFiles] = useState<AttachmentItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [runtimeStats, setRuntimeStats] = useState("");
  const [expandedReasoning, setExpandedReasoning] = useState<
    Record<string, boolean>
  >({});
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [copiedTranscript, setCopiedTranscript] = useState(false);

  const selectedModelIdRef = useRef(selectedModelId);
  const externalAbortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const copyTimerRef = useRef<number | null>(null);
  const transcriptTimerRef = useRef<number | null>(null);

  const selectedModel = useMemo(
    () => getModelById(selectedModelId),
    [selectedModelId],
  );
  const activeLoadedModel = useMemo(
    () => (loadedModelId ? getModelById(loadedModelId) : null),
    [loadedModelId],
  );

  useEffect(() => {
    selectedModelIdRef.current = selectedModelId;
  }, [selectedModelId]);

  useEffect(() => {
    void ensureWebGpuChecked(selectedModelIdRef.current);
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView?.({
      behavior: "smooth",
      block: "end",
    });
  }, [messages]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 136)}px`;
  }, [input]);

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      // Keep the module-level WebLLM worker alive across route switches so
      // downloads and loaded weights persist when returning to /ai-chat.
      externalAbortRef.current?.abort();
      for (const url of urls) {
        safeRevokeObjectUrl(url);
      }
      urls.clear();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (transcriptTimerRef.current !== null) {
        window.clearTimeout(transcriptTimerRef.current);
      }
    };
  }, []);

  const handleSelectModel = useCallback(
    (modelId: string) => {
      if (status === "loading" || isGenerating) return;
      const resolved = getModelById(modelId).id;
      setExternalChoice(null);
      setSelectedModelId(resolved);
      selectedModelIdRef.current = resolved;
      saveSelectedModelId(resolved);
      syncWebLlmNoteForSelection(resolved);
    },
    [isGenerating, status],
  );

  const loadModel = useCallback(
    async (targetId: string = selectedModelId) => {
      if (isGenerating) return;
      setExternalChoice(null);
      setRuntimeStats("");
      const ok = await startWebLlmModelLoad(targetId, pluginId);
      if (ok) {
        window.setTimeout(() => inputRef.current?.focus(), 0);
      }
    },
    [isGenerating, pluginId, selectedModelId],
  );

  const addAttachments = useCallback((files: readonly File[]) => {
    if (files.length === 0) return;
    const nextItems: AttachmentItem[] = files.map((file) => {
      const image = isImageFile(file);
      const previewUrl = image ? safeCreateObjectUrl(file) : null;
      if (previewUrl) {
        objectUrlsRef.current.add(previewUrl);
      }
      return {
        id: createId(),
        file,
        previewUrl,
        isImage: image,
      };
    });
    setAttachedFiles((prev) => [...prev, ...nextItems]);
  }, []);

  const removeAttachment = useCallback((id: string) => {
    setAttachedFiles((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target?.previewUrl) {
        safeRevokeObjectUrl(target.previewUrl);
        objectUrlsRef.current.delete(target.previewUrl);
      }
      return prev.filter((item) => item.id !== id);
    });
  }, []);

  const streamLlmReply = useCallback(
    async (
      baseHistory: UiMessage[],
      prompt: string,
      promptFiles: readonly File[],
      engine: WebWorkerMLCEngine,
      activeModelId: string,
    ) => {
      const assistantId = createId();
      setMessages([
        ...baseHistory,
        { id: assistantId, role: "assistant", content: "", isStreaming: true },
      ]);
      setIsGenerating(true);

      const apiMessages: ChatCompletionMessageParam[] = [
        { role: "system", content: buildSystemPrompt() },
        ...baseHistory.map((msg) => {
          if (
            msg.role === "user" &&
            msg.attachments &&
            msg.attachments.length > 0
          ) {
            const names = msg.attachments.map((a) => a.file.name).join(", ");
            return {
              role: "user" as const,
              content: `${msg.content}\n\n[Attached local files: ${names}]`,
            };
          }
          return {
            role: msg.role,
            content: msg.content,
          };
        }),
      ];

      const startedAt = trackJobStart({
        pluginId,
        jobType: "chat_completion",
      });
      try {
        const chunks = await engine.chat.completions.create({
          messages: apiMessages,
          model: activeModelId,
          stream: true,
          temperature: 0.7,
          top_p: 0.9,
          max_tokens: 1024,
        });

        let rawAnswer = "";
        for await (const chunk of chunks) {
          rawAnswer += chunk.choices[0]?.delta.content ?? "";
          const reasoning = splitReasoning(rawAnswer);
          const parsed = parseLlmActionBlock(reasoning.answer);
          setMessages((current) =>
            current.map((msg) =>
              msg.id === assistantId
                ? {
                    ...msg,
                    content: parsed.cleanText,
                    thinking: reasoning.thinking,
                    isThinking: reasoning.isThinking,
                  }
                : msg,
            ),
          );
        }

        const reasoning = splitReasoning(rawAnswer);
        const parsed = parseLlmActionBlock(reasoning.answer);
        const fallbackAction = matchLocalAction(prompt, promptFiles.length);
        const resolvedAction = parsed.action ?? fallbackAction;
        const finalText =
          parsed.cleanText.trim() ||
          (resolvedAction
            ? buildInstantReply(resolvedAction, promptFiles.length, locale)
            : m.noAnswer);

        setMessages((current) =>
          current.map((msg) =>
            msg.id === assistantId
              ? {
                  ...msg,
                  content: finalText,
                  thinking: reasoning.thinking,
                  isThinking: false,
                  isStreaming: false,
                  action: resolvedAction,
                  actionFiles: resolvedAction ? promptFiles : undefined,
                }
              : msg,
          ),
        );

        try {
          setRuntimeStats(await engine.runtimeStatsText());
        } catch {
          // Non-fatal if stats are unavailable after interruption.
        }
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
        const errorText = friendlyError(error, m);
        setWebLlmError(error);
        setMessages((current) =>
          current.map((item) =>
            item.id === assistantId
              ? {
                  ...item,
                  isThinking: false,
                  isStreaming: false,
                  content: item.content || m.generationFailed(errorText),
                }
              : item,
          ),
        );
      } finally {
        setIsGenerating(false);
        window.setTimeout(() => inputRef.current?.focus(), 0);
      }
    },
    [locale, m, pluginId],
  );

  const streamExternalLlmReply = useCallback(
    async (
      baseHistory: UiMessage[],
      prompt: string,
      promptFiles: readonly File[],
      provider: ExternalLlmProvider,
      modelName: string,
    ) => {
      const assistantId = createId();
      setMessages([
        ...baseHistory,
        { id: assistantId, role: "assistant", content: "", isStreaming: true },
      ]);
      setIsGenerating(true);

      const apiMessages: {
        role: "system" | "user" | "assistant";
        content: string;
      }[] = [
        { role: "system", content: buildSystemPrompt() },
        ...baseHistory.map((msg) => {
          if (
            msg.role === "user" &&
            msg.attachments &&
            msg.attachments.length > 0
          ) {
            const names = msg.attachments.map((a) => a.file.name).join(", ");
            return {
              role: "user" as const,
              content: `${msg.content}\n\n[Attached local files: ${names}]`,
            };
          }
          return { role: msg.role, content: msg.content };
        }),
      ];

      const controller = new AbortController();
      externalAbortRef.current = controller;
      const startedAt = trackJobStart({
        pluginId,
        jobType: "chat_completion_ollama",
      });
      let rawAnswer = "";
      let extraReasoning = "";

      try {
        await provider.streamChat({
          model: modelName,
          messages: apiMessages,
          signal: controller.signal,
          onDelta: ({ delta, reasoning }) => {
            rawAnswer += delta;
            extraReasoning += reasoning;
            const split = splitReasoning(rawAnswer);
            const combinedThinking = [extraReasoning, split.thinking]
              .filter(Boolean)
              .join("\n");
            const parsed = parseLlmActionBlock(split.answer);
            setMessages((current) =>
              current.map((msg) =>
                msg.id === assistantId
                  ? {
                      ...msg,
                      content: parsed.cleanText,
                      thinking: combinedThinking || undefined,
                      isThinking:
                        split.isThinking ||
                        (Boolean(extraReasoning) && !rawAnswer),
                    }
                  : msg,
              ),
            );
          },
        });

        const split = splitReasoning(rawAnswer);
        const combinedThinking = [extraReasoning, split.thinking]
          .filter(Boolean)
          .join("\n");
        const parsed = parseLlmActionBlock(split.answer);
        const fallbackAction = matchLocalAction(prompt, promptFiles.length);
        const resolvedAction = parsed.action ?? fallbackAction;
        const finalText =
          parsed.cleanText.trim() ||
          (resolvedAction
            ? buildInstantReply(resolvedAction, promptFiles.length, locale)
            : m.noAnswer);

        setMessages((current) =>
          current.map((msg) =>
            msg.id === assistantId
              ? {
                  ...msg,
                  content: finalText,
                  thinking: combinedThinking || undefined,
                  isThinking: false,
                  isStreaming: false,
                  action: resolvedAction,
                  actionFiles: resolvedAction ? promptFiles : undefined,
                }
              : msg,
          ),
        );
        trackJobEnd({
          pluginId,
          jobType: "chat_completion_ollama",
          outcome: "done",
          durationMs: Date.now() - startedAt,
        });
      } catch (error) {
        trackJobEnd({
          pluginId,
          jobType: "chat_completion_ollama",
          outcome: "error",
          durationMs: Date.now() - startedAt,
          error,
        });
        const errorText = friendlyError(error, m);
        setWebLlmError(error);
        setMessages((current) =>
          current.map((item) =>
            item.id === assistantId
              ? {
                  ...item,
                  isThinking: false,
                  isStreaming: false,
                  content: item.content || m.generationFailed(errorText),
                }
              : item,
          ),
        );
      } finally {
        externalAbortRef.current = null;
        setIsGenerating(false);
        window.setTimeout(() => inputRef.current?.focus(), 0);
      }
    },
    [locale, m, pluginId],
  );

  const sendMessage = useCallback(
    async (rawText: string) => {
      const prompt = rawText.trim();
      if (!prompt || isGenerating) return;

      const currentAttachments = attachedFiles;
      const promptFiles = currentAttachments.map((item) => item.file);
      const userMessage: UiMessage = {
        id: createId(),
        role: "user",
        content: prompt,
        attachments:
          currentAttachments.length > 0 ? currentAttachments : undefined,
      };

      setInput("");
      setAttachedFiles([]);
      clearWebLlmError();
      setRuntimeStats("");

      if (externalLlm && activeExternalModel) {
        const history = [...messages, userMessage];
        await streamExternalLlmReply(
          history,
          prompt,
          promptFiles,
          externalLlm,
          activeExternalModel,
        );
        return;
      }

      const engine = getWebLlmEngine();
      const activeModelId = loadedModelId;

      if (!engine || status !== "loaded" || !activeModelId) {
        const matched = matchLocalAction(prompt, promptFiles.length);
        const assistantMessage: UiMessage = matched
          ? {
              id: createId(),
              role: "assistant",
              content: buildInstantReply(matched, promptFiles.length, locale),
              action: matched,
              actionFiles: promptFiles,
            }
          : {
              id: createId(),
              role: "assistant",
              content:
                status === "unsupported"
                  ? m.instantChatUnsupported
                  : m.instantChatLoadHint(selectedModel.label),
              needModelPrompt: status !== "unsupported",
            };

        setMessages((prev) => [...prev, userMessage, assistantMessage]);
        window.setTimeout(() => inputRef.current?.focus(), 0);
        return;
      }

      const history = [...messages, userMessage];
      await streamLlmReply(history, prompt, promptFiles, engine, activeModelId);
    },
    [
      activeExternalModel,
      attachedFiles,
      externalLlm,
      isGenerating,
      loadedModelId,
      locale,
      m,
      messages,
      selectedModel.label,
      status,
      streamExternalLlmReply,
      streamLlmReply,
    ],
  );

  const handleRegenerate = useCallback(
    async (assistantId: string) => {
      if (isGenerating) return;
      const assistantIdx = messages.findIndex((msg) => msg.id === assistantId);
      if (assistantIdx <= 0) return;
      const precedingUser = messages[assistantIdx - 1];
      if (!precedingUser || precedingUser.role !== "user") return;

      const baseHistory = messages.slice(0, assistantIdx);
      const promptFiles = (precedingUser.attachments ?? []).map(
        (item) => item.file,
      );
      clearWebLlmError();
      setRuntimeStats("");

      if (externalLlm && activeExternalModel) {
        await streamExternalLlmReply(
          baseHistory,
          precedingUser.content,
          promptFiles,
          externalLlm,
          activeExternalModel,
        );
        return;
      }

      const engine = getWebLlmEngine();
      if (!engine || status !== "loaded" || !loadedModelId) {
        return;
      }
      await streamLlmReply(
        baseHistory,
        precedingUser.content,
        promptFiles,
        engine,
        loadedModelId,
      );
    },
    [
      activeExternalModel,
      externalLlm,
      isGenerating,
      loadedModelId,
      messages,
      status,
      streamExternalLlmReply,
      streamLlmReply,
    ],
  );

  function clearConversation() {
    if (isGenerating) return;
    for (const msg of messages) {
      for (const att of msg.attachments ?? []) {
        if (att.previewUrl) {
          safeRevokeObjectUrl(att.previewUrl);
          objectUrlsRef.current.delete(att.previewUrl);
        }
      }
    }
    setMessages([]);
    setExpandedReasoning({});
    setRuntimeStats("");
    clearWebLlmError();
    void getWebLlmEngine()?.resetChat();
    inputRef.current?.focus();
  }

  async function handleCopyText(text: string, messageId?: string) {
    if (!navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(text);
      if (messageId) {
        setCopiedMessageId(messageId);
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = window.setTimeout(() => {
          setCopiedMessageId(null);
          copyTimerRef.current = null;
        }, 1800);
      } else {
        setCopiedTranscript(true);
        if (transcriptTimerRef.current !== null) {
          window.clearTimeout(transcriptTimerRef.current);
        }
        transcriptTimerRef.current = window.setTimeout(() => {
          setCopiedTranscript(false);
          transcriptTimerRef.current = null;
        }, 1800);
      }
    } catch {
      // Clipboard write can fail in restricted browser contexts.
    }
  }

  function copyConversationTranscript() {
    if (messages.length === 0) return;
    const transcript = messages
      .map((msg) => {
        const speaker = msg.role === "user" ? m.you : "Dabang Local AI";
        return `${speaker}:\n${msg.content}`;
      })
      .join("\n\n---\n\n");
    void handleCopyText(transcript);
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

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const files = event.currentTarget.files
      ? Array.from(event.currentTarget.files)
      : [];
    addAttachments(files);
    event.currentTarget.value = "";
  }

  function handleDragEnter(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer?.types?.includes("Files")) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  }

  function handleDragOver(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer?.types?.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }

  function handleDragLeave(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer?.types?.includes("Files")) return;
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDragging(false);
    const files = Array.from(event.dataTransfer?.files ?? []);
    addAttachments(files);
  }

  const usingExternalLlm = Boolean(externalLlm && activeExternalModel);
  const canChatWithLlm =
    usingExternalLlm || (status === "loaded" && loadedModelId !== null);
  const errorMessage = errorState ? friendlyError(errorState.error, m) : "";
  const activeModeLabel = usingExternalLlm
    ? `${externalLlm!.label[locale]} · ${activeExternalModel} + ${m.routerSuffix}`
    : activeLoadedModel
      ? `${activeLoadedModel.label} + ${m.routerSuffix}`
      : `${selectedModel.label} · ${m.instantRouterBadge}`;

  return (
    <div className="tool-page ai-tool">
      <div
        className={`ai-workbench${railOpen ? "" : " is-rail-collapsed"}`}
        data-rail-open={railOpen ? "true" : "false"}
      >
        <WorkbenchRail
          railId={railId}
          railOpen={railOpen}
          status={status}
          selectedModel={selectedModel}
          loadedModelId={loadedModelId}
          loadingModelId={loadingModelId}
          cacheMap={cacheMap}
          device={device}
          progress={progress}
          loadSeconds={loadSeconds}
          loadNote={loadNote}
          isGenerating={isGenerating}
          m={m}
          locale={locale}
          externalLlm={externalLlm}
          activeExternalModel={activeExternalModel}
          onSelectExternalModel={(modelName) => {
            setExternalChoice(modelName);
            clearWebLlmError();
          }}
          onSelectModel={handleSelectModel}
          onLoadModel={(id) => void loadModel(id)}
        />

        <section
          className="ai-stage"
          aria-label={m.chatLabel}
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {isDragging && (
            <div className="ai-drop-overlay" role="status">
              <div className="ai-drop-frame">
                <ImageIcon />
                <strong>{m.dropFilesTitle}</strong>
                <p>{m.dropFilesBody}</p>
              </div>
            </div>
          )}

          <header className="ai-session-header">
            <div className="ai-session-left">
              <span className="ai-mode-badge">
                <span
                  className={`ai-mode-dot${canChatWithLlm ? " is-live" : ""}`}
                  aria-hidden="true"
                />
                <span>{activeModeLabel}</span>
              </span>
              <span className="ai-sandbox-note">
                <ShieldCheckIcon />
                <span>{m.zeroUploadBadge}</span>
              </span>
            </div>

            <div className="ai-session-actions">
              <button
                type="button"
                className="ai-header-btn"
                aria-expanded={railOpen}
                aria-controls={railId}
                aria-label={m.toggleSidebar}
                onClick={() => setRailOpen((open) => !open)}
              >
                <SidebarIcon />
                <span className="ai-btn-text">
                  {railOpen ? m.hideSidebar : m.showSidebar}
                </span>
              </button>
              <button
                type="button"
                className="ai-header-btn"
                disabled={messages.length === 0}
                onClick={copyConversationTranscript}
              >
                {copiedTranscript ? <CheckIcon /> : <CopyIcon />}
                <span className="ai-btn-text">
                  {copiedTranscript ? m.copiedTranscript : m.copyTranscript}
                </span>
              </button>
              <button
                type="button"
                className="ai-header-btn"
                disabled={messages.length === 0 || isGenerating}
                onClick={clearConversation}
              >
                <TrashIcon />
                <span className="ai-btn-text">{m.clearChat}</span>
              </button>
            </div>
          </header>

          <div className="ai-thread" aria-live="polite">
            <div className="ai-thread-inner">
              {messages.length === 0 ? (
                <div className="ai-empty-state">
                  <div className="ai-empty-hero">
                    <span className="ai-local-pill">
                      <LockIcon />
                      <span>
                        {canChatWithLlm ? m.status.loaded : m.instantModeHint}
                      </span>
                    </span>
                    <h2>{canChatWithLlm ? m.emptyReady : m.emptyIdle}</h2>
                    <p>{canChatWithLlm ? m.emptyReadyBody : m.emptyIdleBody}</p>
                  </div>

                  <div className="ai-starter-section">
                    <p className="ai-starter-heading">
                      {m.instantActionsHeading}
                    </p>
                    <div className="ai-starter-grid">
                      {m.quickStarters.map((starter) => (
                        <button
                          key={starter}
                          type="button"
                          className="ai-starter-btn"
                          onClick={() => void sendMessage(starter)}
                        >
                          <span>{starter}</span>
                          <ArrowRightIcon />
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="ai-starter-section">
                    <p className="ai-starter-heading">
                      {m.chatStartersHeading}
                    </p>
                    <div className="ai-starter-grid is-compact">
                      {m.starters.map((starter) => (
                        <button
                          key={starter}
                          type="button"
                          className="ai-starter-btn is-llm"
                          disabled={!canChatWithLlm}
                          onClick={() => void sendMessage(starter)}
                        >
                          <span>{starter}</span>
                          <ArrowRightIcon />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="ai-message-list">
                  {messages.map((message) => {
                    if (message.role === "user") {
                      return (
                        <article
                          key={message.id}
                          className="ai-message ai-message-user"
                        >
                          {message.attachments &&
                            message.attachments.length > 0 && (
                              <div className="ai-msg-attachments">
                                {message.attachments.map((att) => (
                                  <div
                                    key={att.id}
                                    className="ai-file-chip is-sent"
                                  >
                                    {att.previewUrl ? (
                                      <img
                                        src={att.previewUrl}
                                        alt={att.file.name}
                                        className="ai-file-thumb"
                                        onError={(e) => {
                                          e.currentTarget.hidden = true;
                                        }}
                                      />
                                    ) : (
                                      <span className="ai-file-icon">
                                        <ImageIcon />
                                      </span>
                                    )}
                                    <span className="ai-file-name">
                                      {att.file.name}
                                    </span>
                                    <span className="ai-file-size">
                                      {formatFileSize(att.file.size)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          <div className="ai-user-bubble">
                            {message.content}
                          </div>
                        </article>
                      );
                    }

                    const hasReasoning = Boolean(
                      message.thinking && message.thinking.trim(),
                    );
                    const isReasoningOpen =
                      Boolean(expandedReasoning[message.id]) ||
                      (Boolean(message.isThinking) && !message.content);
                    const isCopied = copiedMessageId === message.id;

                    return (
                      <article
                        key={message.id}
                        className="ai-message ai-message-assistant"
                      >
                        {(hasReasoning || message.isThinking) && (
                          <div className="ai-reasoning-block">
                            <button
                              type="button"
                              className="ai-reasoning-toggle"
                              aria-expanded={isReasoningOpen}
                              onClick={() =>
                                setExpandedReasoning((prev) => ({
                                  ...prev,
                                  [message.id]: !prev[message.id],
                                }))
                              }
                            >
                              <ReasoningIcon />
                              <span>
                                {message.isThinking && !message.content
                                  ? m.thinkingInProgress
                                  : isReasoningOpen
                                    ? m.hideReasoning
                                    : m.showReasoning}
                              </span>
                              <span
                                className={`ai-chevron${isReasoningOpen ? " is-open" : ""}`}
                              >
                                <ChevronDownIcon />
                              </span>
                            </button>
                            {isReasoningOpen && hasReasoning && (
                              <div className="ai-reasoning-panel">
                                {message.thinking}
                              </div>
                            )}
                          </div>
                        )}

                        <div className="ai-assistant-prose">
                          {message.content ? (
                            <MarkdownContent
                              content={message.content}
                              copyLabel={m.copyCode}
                              copiedLabel={m.copiedCode}
                            />
                          ) : message.isStreaming ? (
                            <div className="ai-shimmer-lines" aria-label="...">
                              <span />
                              <span />
                            </div>
                          ) : null}
                        </div>

                        {message.needModelPrompt && status !== "loaded" && (
                          <div className="ai-inline-load-cta">
                            <button
                              type="button"
                              className="ai-btn-secondary"
                              disabled={status === "loading"}
                              onClick={() => void loadModel(selectedModel.id)}
                            >
                              <CpuIcon />
                              <span>
                                {status === "loading"
                                  ? m.status.loading
                                  : m.loadModelInline(selectedModel.label)}
                              </span>
                            </button>
                          </div>
                        )}

                        {message.action && !message.isStreaming && (
                          <ActionCardView
                            action={message.action}
                            actionFiles={message.actionFiles ?? []}
                            locale={locale}
                            m={m}
                            onNavigate={onNavigate}
                            renderWorkflowAction={renderWorkflowAction}
                          />
                        )}

                        {!message.isStreaming && message.content && (
                          <div className="ai-msg-actions">
                            <button
                              type="button"
                              className="ai-msg-action-btn"
                              onClick={() =>
                                void handleCopyText(message.content, message.id)
                              }
                            >
                              {isCopied ? <CheckIcon /> : <CopyIcon />}
                              <span>
                                {isCopied ? m.copiedMessage : m.copyMessage}
                              </span>
                            </button>
                            {canChatWithLlm && !isGenerating && (
                              <button
                                type="button"
                                className="ai-msg-action-btn"
                                onClick={() =>
                                  void handleRegenerate(message.id)
                                }
                              >
                                <RefreshIcon />
                                <span>{m.regenerate}</span>
                              </button>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>
          </div>

          <div className="ai-composer-dock">
            <div className="ai-composer-inner">
              {errorMessage && (
                <div className="ai-inline-error" role="alert">
                  {errorMessage}
                </div>
              )}
              {runtimeStats && (
                <div className="ai-runtime-stats">
                  {m.runtimeStats(runtimeStats)}
                </div>
              )}

              {(attachedFiles.length > 0 || m.quickIntents.length > 0) && (
                <div className="ai-composer-toolbar">
                  {attachedFiles.length > 0 && (
                    <div
                      className="ai-attached-strip"
                      aria-label={m.attachedCount(attachedFiles.length)}
                    >
                      {attachedFiles.map((att) => (
                        <div key={att.id} className="ai-file-chip">
                          {att.previewUrl ? (
                            <img
                              src={att.previewUrl}
                              alt={att.file.name}
                              className="ai-file-thumb"
                              onError={(e) => {
                                e.currentTarget.hidden = true;
                              }}
                            />
                          ) : (
                            <span className="ai-file-icon">
                              <ImageIcon />
                            </span>
                          )}
                          <span className="ai-file-name">{att.file.name}</span>
                          <span className="ai-file-size">
                            {formatFileSize(att.file.size)}
                          </span>
                          <button
                            type="button"
                            className="ai-chip-remove"
                            aria-label={`${m.removeFile} ${att.file.name}`}
                            onClick={() => removeAttachment(att.id)}
                          >
                            <CloseIcon />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="ai-intent-pills">
                    {m.quickIntents.map((intent) => (
                      <button
                        key={intent.label}
                        type="button"
                        className="ai-intent-pill"
                        onClick={() => {
                          setInput(intent.prompt);
                          inputRef.current?.focus();
                        }}
                      >
                        {intent.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <form className="ai-composer-box" onSubmit={handleSubmit}>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  hidden
                  onChange={handleFileChange}
                />
                <button
                  type="button"
                  className="ai-attach-btn"
                  aria-label={m.attachImages}
                  title={m.attachImages}
                  disabled={isGenerating}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <PaperclipIcon />
                </button>
                <textarea
                  id={composerId}
                  ref={inputRef}
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={handleInputKeyDown}
                  placeholder={
                    canChatWithLlm
                      ? m.inputPlaceholder
                      : m.instantModePlaceholder
                  }
                  rows={1}
                  disabled={isGenerating}
                  aria-label={m.inputLabel}
                />
                {isGenerating ? (
                  <button
                    type="button"
                    className="ai-send-btn is-stop"
                    aria-label={m.stop}
                    onClick={() => {
                      externalAbortRef.current?.abort();
                      getWebLlmEngine()?.interruptGenerate();
                    }}
                  >
                    <span className="ai-stop-square" aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="ai-send-btn"
                    disabled={!input.trim()}
                    aria-label={m.send}
                  >
                    <ArrowUpIcon />
                  </button>
                )}
              </form>

              <div className="ai-composer-meta">
                <span>{m.shortcuts}</span>
                <span>{m.filesStayNote}</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
