import { failure } from "@repo/workflow-core";
import {
  chunkCues,
  formatSubtitles,
  parseBatchTranslationJson,
  parseSubtitles,
  subtitlesToPlainText,
  type SubtitleCue,
} from "../subtitles";
import type { EngineStatus, LocalEngineConfig } from "../types";

export type OllamaCompatDeps = {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

/**
 * Only origins explicitly listed in `config.llmEndpoints` (defaults: Ollama,
 * LM Studio, Strata on loopback) are reachable. Arbitrary loopback ports are
 * NOT allowed, so recipes cannot POST to unrelated local services (SSRF).
 */
export function isAllowlistedLlmEndpoint(
  endpoint: string,
  config: LocalEngineConfig,
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;
  const normalized = parsed.origin;
  return config.llmEndpoints.some((allowed) => {
    try {
      return new URL(allowed).origin === normalized;
    } catch {
      return false;
    }
  });
}

export function isLoopbackHostname(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.toLowerCase());
}

async function fetchJsonWithTimeout(
  url: string,
  fetchFn: typeof fetch,
  timeoutMs: number,
  init?: RequestInit,
): Promise<{ ok: boolean; data: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  init?.signal?.addEventListener("abort", onExternalAbort, { once: true });
  try {
    const res = await fetchFn(url, {
      ...init,
      signal: controller.signal,
      redirect: "error",
    });
    if (!res.ok) return { ok: false, data: null };
    return { ok: true, data: await res.json() };
  } catch {
    return { ok: false, data: null };
  } finally {
    clearTimeout(timer);
    init?.signal?.removeEventListener("abort", onExternalAbort);
  }
}

async function probeEndpointModels(
  endpoint: string,
  fetchFn: typeof fetch,
  timeoutMs: number,
): Promise<string[] | null> {
  const base = endpoint.replace(/\/+$/, "");

  // 1) Ollama native /api/tags
  const ollamaRes = await fetchJsonWithTimeout(
    `${base}/api/tags`,
    fetchFn,
    timeoutMs,
  );
  if (
    ollamaRes.ok &&
    ollamaRes.data &&
    typeof ollamaRes.data === "object" &&
    Array.isArray((ollamaRes.data as { models?: unknown }).models)
  ) {
    return ((ollamaRes.data as { models: { name?: string }[] }).models ?? [])
      .map((m) => m.name)
      .filter(
        (name): name is string => typeof name === "string" && name.length > 0,
      );
  }

  // 2) OpenAI-compatible /v1/models (LM Studio, llama.cpp server, Ollama v1)
  const openaiRes = await fetchJsonWithTimeout(
    `${base}/v1/models`,
    fetchFn,
    timeoutMs,
  );
  if (
    openaiRes.ok &&
    openaiRes.data &&
    typeof openaiRes.data === "object" &&
    Array.isArray((openaiRes.data as { data?: unknown }).data)
  ) {
    return ((openaiRes.data as { data: { id?: string }[] }).data ?? [])
      .map((m) => m.id)
      .filter((id): id is string => typeof id === "string" && id.length > 0);
  }

  return null;
}

export type LocalLlmProviderName =
  | "ollama"
  | "lm-studio"
  | "strata"
  | "openai-compat";

export type LocalLlmProviderStatus = {
  provider: LocalLlmProviderName;
  endpoint: string;
  available: boolean;
  models: string[];
};

export function inferLocalLlmProvider(endpoint: string): LocalLlmProviderName {
  try {
    const parsed = new URL(endpoint);
    if (parsed.port === "11434") return "ollama";
    if (parsed.port === "1234") return "lm-studio";
    if (parsed.port === "8080") return "strata";
  } catch {
    // Fallback below.
  }
  return "openai-compat";
}

export async function detectLocalLlmProviders(
  config: LocalEngineConfig,
  deps: OllamaCompatDeps = {},
): Promise<LocalLlmProviderStatus[]> {
  const fetchFn = deps.fetchImpl ?? fetch;
  const timeoutMs = deps.timeoutMs ?? 1500;
  const results: LocalLlmProviderStatus[] = [];

  for (const endpoint of config.llmEndpoints) {
    if (!isAllowlistedLlmEndpoint(endpoint, config)) continue;
    const normalized = endpoint.replace(/\/+$/, "");
    const models = await probeEndpointModels(normalized, fetchFn, timeoutMs);
    results.push({
      provider: inferLocalLlmProvider(normalized),
      endpoint: normalized,
      available: models !== null,
      models: models ?? [],
    });
  }
  return results;
}

export async function detectOllamaCompat(
  config: LocalEngineConfig,
  deps: OllamaCompatDeps = {},
): Promise<EngineStatus> {
  const providers = await detectLocalLlmProviders(config, deps);
  const active = providers.find((p) => p.available);
  if (active) {
    return {
      id: "ollama-compat",
      kind: "service",
      available: true,
      source: "local-service",
      version: active.provider,
      endpoint: active.endpoint,
      models: active.models,
      installable: false,
      license: "External Local Service",
    };
  }

  return {
    id: "ollama-compat",
    kind: "service",
    available: false,
    source: "missing",
    models: [],
    installable: false,
    installHint:
      "Start Ollama (http://127.0.0.1:11434), LM Studio (http://127.0.0.1:1234), or Strata / llama.cpp (http://127.0.0.1:8080)",
    license: "External Local Service",
    errorCode: "ollama_unreachable",
  };
}

export async function chatCompletionLocal(
  config: LocalEngineConfig,
  params: {
    endpoint?: string;
    model?: string;
    system: string;
    user: string;
    jsonMode?: boolean;
    signal?: AbortSignal;
  },
  deps: OllamaCompatDeps = {},
): Promise<string> {
  const fetchFn = deps.fetchImpl ?? fetch;
  let endpoint = params.endpoint?.replace(/\/+$/, "");
  let model = params.model;

  if (!endpoint || !model) {
    const status = await detectOllamaCompat(config, deps);
    if (!status.available || !status.endpoint) {
      throw failure("ollama_unreachable");
    }
    endpoint ??= status.endpoint;
    model ??= status.models?.[0];
  }

  if (!endpoint || !isAllowlistedLlmEndpoint(endpoint, config)) {
    throw failure("ollama_unreachable");
  }
  if (!model) {
    throw failure("model_not_ready");
  }
  if (params.signal?.aborted) throw failure("cancelled");

  const controller = new AbortController();
  const timeoutMs = deps.timeoutMs ?? 90_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  params.signal?.addEventListener("abort", onExternalAbort, { once: true });

  let response: Response;
  try {
    response = await fetchFn(`${endpoint}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      redirect: "error",
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          { role: "system", content: params.system },
          { role: "user", content: params.user },
        ],
      }),
    });
  } catch (err) {
    if (params.signal?.aborted) {
      throw failure("cancelled");
    }
    if (err instanceof Error && err.name === "AbortError") {
      throw failure("ollama_unreachable");
    }
    throw failure("ollama_unreachable");
  } finally {
    clearTimeout(timer);
    params.signal?.removeEventListener("abort", onExternalAbort);
  }

  if (!response.ok) {
    throw failure("ollama_unreachable");
  }

  const json = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = json.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content.trim().length === 0) {
    throw failure("process_failed");
  }
  return content.trim();
}

export type TranslateSubtitlesOptions = {
  subtitles: string;
  format: "srt" | "vtt";
  targetLanguage: string;
  bilingual?: boolean;
  batchSize?: number;
  endpoint?: string;
  model?: string;
  signal?: AbortSignal;
  onProgress?: (pct: number, detail?: string) => void;
  onLog?: (message: string, level?: "info" | "warn") => void;
};

/**
 * Translates subtitles in ID-keyed JSON chunks so timestamps never drift.
 * Automatically retries malformed batches by splitting them down to smaller chunks.
 */
export async function translateSubtitlesLocal(
  config: LocalEngineConfig,
  options: TranslateSubtitlesOptions,
  deps: OllamaCompatDeps = {},
): Promise<string> {
  const cues = parseSubtitles(options.subtitles);
  if (cues.length === 0) return formatSubtitles([], options.format);

  const translatedById = new Map<number, string>();
  const batchSize = options.batchSize ?? 8;
  const batches = chunkCues(cues, batchSize);
  const totalCues = cues.length;

  options.onLog?.(
    `LLM (${options.model ?? "auto"}): translating ${totalCues} subtitle cue(s) in ${batches.length} batch(es) → ${options.targetLanguage}`,
  );
  options.onProgress?.(0, `0/${totalCues} cues · batch 1/${batches.length}`);

  const translateBatch = async (
    batch: SubtitleCue[],
    label: string,
  ): Promise<void> => {
    if (options.signal?.aborted) throw failure("cancelled");
    const firstId = batch[0]!.id;
    const lastId = batch[batch.length - 1]!.id;
    const batchStart = Date.now();
    options.onLog?.(
      `LLM: ${label} (cues #${firstId}–#${lastId}, ${batch.length} lines) — waiting for local model response…`,
    );

    const payload: Record<string, string> = {};
    for (const cue of batch) payload[String(cue.id)] = cue.text;

    const keyList = batch.map((c) => `"${c.id}"`).join(",");
    const raw = await chatCompletionLocal(
      config,
      {
        endpoint: options.endpoint,
        model: options.model,
        signal: options.signal,
        system: [
          `You are a strict line-by-line subtitle translator. Translate each entry independently into ${options.targetLanguage}.`,
          `Return ONLY a valid JSON object containing EXACTLY these ${batch.length} keys: [${keyList}].`,
          "NEVER merge, split, omit, or renumber keys even when a sentence continues across adjacent keys.",
        ].join(" "),
        user: JSON.stringify(payload),
      },
      deps,
    );

    const parsed = parseBatchTranslationJson(
      raw,
      batch.map((c) => c.id),
    );
    if (parsed) {
      for (const [id, text] of parsed) translatedById.set(id, text);
      const sec = ((Date.now() - batchStart) / 1000).toFixed(1);
      const pct = Math.min(
        100,
        Math.round((translatedById.size / totalCues) * 100),
      );
      options.onLog?.(
        `LLM: ${label} completed in ${sec}s (${translatedById.size}/${totalCues} cues done)`,
      );
      options.onProgress?.(pct, `${translatedById.size}/${totalCues} cues`);
      return;
    }

    // Fallback: split batch in half to recover from small-model JSON hiccups.
    if (batch.length > 1) {
      const mid = Math.ceil(batch.length / 2);
      options.onLog?.(
        `LLM: ${label} returned non-aligned JSON — splitting into ${mid} + ${batch.length - mid} cues to retry`,
        "warn",
      );
      await translateBatch(batch.slice(0, mid), `${label}a`);
      await translateBatch(batch.slice(mid), `${label}b`);
      return;
    }

    // Single-cue plain-text fallback.
    const single = batch[0]!;
    options.onLog?.(
      `LLM: falling back to plain-text translation for cue #${single.id}`,
      "warn",
    );
    const fallbackText = await chatCompletionLocal(
      config,
      {
        endpoint: options.endpoint,
        model: options.model,
        signal: options.signal,
        system: `Translate this single subtitle line into ${options.targetLanguage}. Output ONLY the translation.`,
        user: single.text,
      },
      deps,
    );
    translatedById.set(single.id, fallbackText.trim());
    const pct = Math.min(
      100,
      Math.round((translatedById.size / totalCues) * 100),
    );
    options.onProgress?.(pct, `${translatedById.size}/${totalCues} cues`);
  };

  for (const [idx, batch] of batches.entries()) {
    await translateBatch(batch, `batch ${idx + 1}/${batches.length}`);
  }

  const merged: SubtitleCue[] = cues.map((cue) => {
    const translated = translatedById.get(cue.id) ?? cue.text;
    return {
      ...cue,
      text: options.bilingual ? `${cue.text}\n${translated}` : translated,
    };
  });

  return formatSubtitles(merged, options.format);
}

export async function summarizeTranscriptLocal(
  config: LocalEngineConfig,
  options: {
    subtitles: string;
    language?: string;
    style?: "meeting-notes" | "bullet-summary" | "executive-brief";
    endpoint?: string;
    model?: string;
    signal?: AbortSignal;
    onLog?: (message: string, level?: "info" | "warn") => void;
  },
  deps: OllamaCompatDeps = {},
): Promise<string> {
  const cues = parseSubtitles(options.subtitles);
  const transcript =
    cues.length > 0 ? subtitlesToPlainText(cues) : options.subtitles.trim();

  options.onLog?.(
    `LLM (${options.model ?? "auto"}): summarizing ${transcript.length} chars (${options.style ?? "meeting-notes"})…`,
  );

  const langRule =
    !options.language || options.language === "same"
      ? "Write in the same language as the input."
      : `Write the summary in ${options.language}.`;

  const styleRule =
    options.style === "bullet-summary"
      ? "Produce concise bullet-point highlights in Markdown."
      : options.style === "executive-brief"
        ? "Produce an executive Markdown brief with sections: ## Summary, ## Key Findings, ## Risks & Open Questions, and ## Next Steps."
        : "Produce structured Markdown meeting notes with sections: ## Overview, ## Key Decisions, ## Action Items, and ## Timeline Highlights.";

  return chatCompletionLocal(
    config,
    {
      endpoint: options.endpoint,
      model: options.model,
      signal: options.signal,
      system: `You summarize audio transcripts locally and accurately without fabricating details. ${langRule} ${styleRule}`,
      user: transcript,
    },
    deps,
  );
}
