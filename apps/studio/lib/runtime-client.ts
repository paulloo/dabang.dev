import type { EngineId, JobProgressEvent } from "@repo/workflow-core";

const TOKEN_STORAGE_KEY = "dabang_local_runtime_token";

export type LocalEngineInfo = {
  id: EngineId;
  kind: "binary" | "service";
  available: boolean;
  source: string;
  executablePath?: string;
  version?: string;
  accelerator?: string;
  endpoint?: string;
  models?: readonly string[];
  installable: boolean;
  installHint?: string;
  license: string;
  errorCode?: string;
};

export type WhisperCatalogItem = {
  id: string;
  label: string;
  sizeBytes: number;
  filename: string;
  license: string;
};

export type EngineDownloadSnapshot = {
  engineId: EngineId;
  assetId: string;
  status: "downloading" | "verifying" | "done" | "error" | "cancelled";
  pct: number;
  receivedBytes: number;
  totalBytes: number;
  filename?: string;
  errorCode?: string;
  updatedAt: number;
};

export type RuntimeInfoResponse = {
  version: string;
  mode: "native-local";
  roots: readonly { id: string; label: string }[];
  license: { tier: "free" | "pro"; mode?: string; instanceId?: string };
  whisperCatalog: readonly WhisperCatalogItem[];
};

export type WorkspaceFileItem = {
  rootId: string;
  relPath: string;
  name: string;
  isDirectory: boolean;
  mime: string;
  size: number;
  mtimeMs: number;
};

/**
 * Checks whether Studio is currently hosted by `dabang-local` via the injected
 * `<meta name="dabang-runtime" content="local">` tag. In Browser Mode on
 * `app.dabang.dev`, this returns false with zero network requests.
 */
export function isLocalRuntimeHosted(): boolean {
  if (typeof document === "undefined") return false;
  const meta = document.querySelector('meta[name="dabang-runtime"]');
  return meta?.getAttribute("content") === "local";
}

/**
 * Extracts a one-time `?token=` query param into sessionStorage and scrubs it
 * from the browser URL bar via replaceState.
 */
export function bootstrapLocalSessionToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const url = new URL(window.location.href);
    const fromQuery = url.searchParams.get("token");
    if (fromQuery) {
      window.sessionStorage.setItem(TOKEN_STORAGE_KEY, fromQuery);
      url.searchParams.delete("token");
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
      return fromQuery;
    }
    return window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setLocalSessionToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    const trimmed = token.trim();
    if (trimmed) {
      window.sessionStorage.setItem(TOKEN_STORAGE_KEY, trimmed);
    } else {
      window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage restriction errors.
  }
}

export function getLocalSessionToken(): string | null {
  return bootstrapLocalSessionToken();
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getLocalSessionToken();
  return {
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

export async function fetchRuntimeInfo(
  fetchImpl: typeof fetch = fetch,
): Promise<RuntimeInfoResponse> {
  const res = await fetchImpl("/api/v1/runtime/info", {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(`runtime_info_failed_${res.status}`);
  return (await res.json()) as RuntimeInfoResponse;
}

export async function fetchLocalEngines(
  fetchImpl: typeof fetch = fetch,
): Promise<{
  engines: LocalEngineInfo[];
  whisperCatalog: WhisperCatalogItem[];
  activeDownloads: EngineDownloadSnapshot[];
}> {
  const res = await fetchImpl("/api/v1/engines", {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(`engines_fetch_failed_${res.status}`);
  const data = (await res.json()) as {
    engines: LocalEngineInfo[];
    whisperCatalog: WhisperCatalogItem[];
    activeDownloads?: EngineDownloadSnapshot[];
  };
  return {
    engines: data.engines,
    whisperCatalog: data.whisperCatalog,
    activeDownloads: data.activeDownloads ?? [],
  };
}

export async function fetchWorkspaceFiles(
  params: { rootId?: string; subdir?: string } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<{
  rootId: string;
  subdir: string;
  roots: { id: string; label: string }[];
  files: WorkspaceFileItem[];
}> {
  const query = new URLSearchParams();
  if (params.rootId) query.set("root", params.rootId);
  if (params.subdir) query.set("subdir", params.subdir);
  const res = await fetchImpl(`/api/v1/workspace/files?${query.toString()}`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(`workspace_files_failed_${res.status}`);
  return (await res.json()) as {
    rootId: string;
    subdir: string;
    roots: { id: string; label: string }[];
    files: WorkspaceFileItem[];
  };
}

export function buildWorkspaceDownloadUrl(
  relPath: string,
  rootId = "default",
): string {
  const query = new URLSearchParams({ root: rootId, path: relPath });
  const token = getLocalSessionToken();
  if (token) query.set("token", token);
  return `/api/v1/workspace/download?${query.toString()}`;
}

export async function fetchWorkspaceTextPreview(
  relPath: string,
  rootId = "default",
  maxChars = 4000,
  fetchImpl: typeof fetch = fetch,
): Promise<{ text: string; truncated: boolean }> {
  const query = new URLSearchParams({ root: rootId, path: relPath });
  const res = await fetchImpl(
    `/api/v1/workspace/download?${query.toString()}`,
    {
      headers: authHeaders(),
    },
  );
  if (!res.ok) throw new Error(`preview_failed_${res.status}`);
  const full = await res.text();
  if (full.length <= maxChars) return { text: full, truncated: false };
  return { text: full.slice(0, maxChars), truncated: true };
}

/** Starts a server-managed background download (survives route/tab navigation). */
export async function startLocalEngineDownload(
  engineId: EngineId,
  assetId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<EngineDownloadSnapshot> {
  const res = await fetchImpl(`/api/v1/engines/${engineId}/install`, {
    method: "POST",
    headers: authHeaders({ "content-type": "application/json" }),
    body: JSON.stringify({ assetId }),
  });
  if (!res.ok) throw new Error(`install_failed_${res.status}`);
  const data = (await res.json()) as { download: EngineDownloadSnapshot };
  return data.download;
}

export async function cancelLocalEngineDownload(
  assetId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  await fetchImpl(
    `/api/v1/engines/downloads/${encodeURIComponent(assetId)}/cancel`,
    {
      method: "POST",
      headers: authHeaders(),
    },
  );
}

/**
 * Subscribes to live server-side download snapshots. Closing the returned
 * unsubscribe handle only detaches the UI listener; downloads keep running.
 */
export function subscribeEngineDownloads(
  onSnapshot: (snapshot: EngineDownloadSnapshot) => void,
  fetchImpl: typeof fetch = fetch,
): () => void {
  const controller = new AbortController();
  void (async () => {
    try {
      const res = await fetchImpl("/api/v1/engines/downloads/events", {
        headers: authHeaders(),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) return;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data:")) continue;
          try {
            const parsed = JSON.parse(
              line.slice(5).trim(),
            ) as EngineDownloadSnapshot;
            onSnapshot(parsed);
          } catch {
            // Ignore malformed SSE lines.
          }
        }
      }
    } catch {
      // Aborted on component unmount or transient disconnect.
    }
  })();

  return () => controller.abort();
}

export async function streamLocalLlmChat(
  params: {
    model: string;
    messages: readonly {
      role: "system" | "user" | "assistant";
      content: string;
    }[];
    endpoint?: string;
    temperature?: number;
    maxTokens?: number;
    signal?: AbortSignal;
    onDelta: (chunk: { delta: string; reasoning: string }) => void;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const res = await fetchImpl("/api/v1/llm/chat", {
    method: "POST",
    headers: authHeaders({ "content-type": "application/json" }),
    signal: params.signal,
    body: JSON.stringify({
      model: params.model,
      messages: params.messages,
      endpoint: params.endpoint,
      temperature: params.temperature ?? 0.7,
      maxTokens: params.maxTokens ?? 2048,
    }),
  });
  if (!res.ok || !res.body) {
    const payload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload.error ?? `llm_chat_failed_${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      try {
        const parsed = JSON.parse(line.slice(5).trim()) as {
          delta?: string;
          reasoning?: string;
          done?: boolean;
        };
        if (parsed.done) return;
        if (parsed.delta || parsed.reasoning) {
          params.onDelta({
            delta: parsed.delta ?? "",
            reasoning: parsed.reasoning ?? "",
          });
        }
      } catch {
        // Ignore keepalive chunks.
      }
    }
  }
}

export async function submitLocalJob(
  body: {
    targetType: "template" | "capability";
    targetId: string;
    rootId?: string;
    inputs: readonly { relPath: string }[];
    options?: Record<string, unknown>;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<{ jobId: string }> {
  const res = await fetchImpl("/api/v1/jobs", {
    method: "POST",
    headers: authHeaders({ "content-type": "application/json" }),
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload.error ?? `job_submit_failed_${res.status}`);
  }
  return (await res.json()) as { jobId: string };
}

export async function cancelLocalJob(
  jobId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  await fetchImpl(`/api/v1/jobs/${jobId}/cancel`, {
    method: "POST",
    headers: authHeaders(),
  });
}

export async function streamLocalJobEvents(
  jobId: string,
  onEvent: (event: JobProgressEvent) => void,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const res = await fetchImpl(`/api/v1/jobs/${jobId}/events`, {
    headers: authHeaders(),
  });
  if (!res.ok || !res.body) throw new Error(`job_events_failed_${res.status}`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const parsed = JSON.parse(line.slice(5).trim()) as JobProgressEvent;
      onEvent(parsed);
      if (parsed.type === "job-done") return;
    }
  }
}
