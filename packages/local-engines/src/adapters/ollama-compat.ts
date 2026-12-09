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
  const normalized = parsed.origin;
  if (LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) return true;
  return config.llmEndpoints.some((allowed) => {
    try {
      return new URL(allowed).origin === normalized;
    } catch {
      return false;
    }
  });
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

export async function detectOllamaCompat(
  config: LocalEngineConfig,
  deps: OllamaCompatDeps = {},
): Promise<EngineStatus> {
  const fetchFn = deps.fetchImpl ?? fetch;
  const timeoutMs = deps.timeoutMs ?? 1500;

  for (const endpoint of config.llmEndpoints) {
    if (!isAllowlistedLlmEndpoint(endpoint, config)) continue;
    const models = await probeEndpointModels(endpoint, fetchFn, timeoutMs);
    if (models !== null) {
      return {
        id: "ollama-compat",
        kind: "service",
        available: true,
        source: "local-service",
        endpoint: endpoint.replace(/\/+$/, ""),
        models,
        installable: false,
        license: "External Local Service",
      };
    }
  }

  return {
    id: "ollama-compat",
    kind: "service",
    available: false,
    source: "missing",
    models: [],
    installable: false,
    installHint:
      "Start Ollama (http://127.0.0.1:11434) or LM Studio local server (http://127.0.0.1:1234)",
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

  const response = await fetchFn(`${endpoint}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    redirect: "error",
    signal: params.signal,
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        { role: "system", content: params.system },
        { role: "user", content: params.user },
      ],
    }),
  }).catch((err) => {
    if (
      params.signal?.aborted ||
      (err instanceof Error && err.name === "AbortError")
    ) {
      throw failure("cancelled");
    }
    throw failure("ollama_unreachable");
  });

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
  onProgress?: (pct: number) => void;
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
  const batches = chunkCues(cues, options.batchSize ?? 20);

  const translateBatch = async (batch: SubtitleCue[]): Promise<void> => {
    if (options.signal?.aborted) throw failure("cancelled");
    const payload: Record<string, string> = {};
    for (const cue of batch) payload[String(cue.id)] = cue.text;

    const raw = await chatCompletionLocal(
      config,
      {
        endpoint: options.endpoint,
        model: options.model,
        signal: options.signal,
        system: [
          `You are a subtitle translator. Translate every entry into ${options.targetLanguage}.`,
          "Return ONLY a valid JSON object mapping each numeric string key to its translated text.",
          "Do not omit, merge, or rename any keys.",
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
      return;
    }

    // Fallback: split batch in half to recover from small-model JSON hiccups.
    if (batch.length > 1) {
      const mid = Math.ceil(batch.length / 2);
      await translateBatch(batch.slice(0, mid));
      await translateBatch(batch.slice(mid));
      return;
    }

    // Single-cue plain-text fallback.
    const single = batch[0]!;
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
  };

  for (const [idx, batch] of batches.entries()) {
    await translateBatch(batch);
    options.onProgress?.(Math.round(((idx + 1) / batches.length) * 100));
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
    style?: "meeting-notes" | "bullet-summary";
    endpoint?: string;
    model?: string;
    signal?: AbortSignal;
  },
  deps: OllamaCompatDeps = {},
): Promise<string> {
  const cues = parseSubtitles(options.subtitles);
  const transcript =
    cues.length > 0 ? subtitlesToPlainText(cues) : options.subtitles.trim();

  const langRule =
    !options.language || options.language === "same"
      ? "Write in the same language as the transcript."
      : `Write the summary in ${options.language}.`;

  const styleRule =
    options.style === "bullet-summary"
      ? "Produce concise bullet-point highlights in Markdown."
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
