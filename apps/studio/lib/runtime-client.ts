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

export type HardwareProfileInfo = {
  platform: string;
  arch: string;
  totalMemoryGb: number;
  cpuCount: number;
  accelerator: string;
  recommendedWhisperModel: string;
  recommendedLlmTier: string;
  reason: string;
};

export type LocalLlmProviderInfo = {
  provider: string;
  endpoint: string;
  available: boolean;
  models: readonly string[];
};

export type LocalAdapterSummary = {
  id: string;
  name: string;
  transport: "builtin-ts" | "cli" | "local-http" | "external-mcp";
  source: "builtin" | "workspace" | "user";
  trust: "builtin" | "trusted" | "untrusted" | "hash-mismatch";
  sha256?: string;
  filePath?: string;
  available: boolean;
  version?: string;
  installHint?: string;
  permissions: { filesystem: string; network: string };
  capabilities: readonly {
    id: string;
    description: string;
    input?: string;
    inputs?: Readonly<Record<string, string>>;
    output: string;
  }[];
};

export type JobReviewArtifact = {
  name: string;
  relPath: string;
  mime: string;
  kind: string;
  size: number;
  role: "review-primary" | "artifact";
  fromStepId?: string;
};

export type JobReviewItem = {
  itemId: string;
  inputRelPath: string;
  inputName: string;
  inputMime: string;
  inputSize: number;
  status: "queued" | "running" | "done" | "error";
  errorCode?: string;
  errorMessage?: string;
  durationMs: number;
  steps: readonly {
    stepId: string;
    capabilityId: string;
    status: "done" | "skipped" | "reused" | "error";
    durationMs: number;
  }[];
  outputs: readonly JobReviewArtifact[];
};

export type JobReviewManifest = {
  version: 1;
  jobId: string;
  createdAt: string;
  updatedAt: string;
  status: "queued" | "running" | "done" | "cancelled";
  rootId: string;
  outputDirRel: string;
  targetType: "template" | "capability" | "recipe";
  targetId: string;
  recipeSnapshot?: {
    id: string;
    version: 2;
    name: string;
    params?: Record<
      string,
      {
        type: "string" | "number" | "boolean";
        enum?: (string | number)[];
        default?: string | number | boolean;
        description?: string;
      }
    >;
    steps: readonly { id: string; uses: string }[];
  };
  params?: Record<string, unknown>;
  items: readonly JobReviewItem[];
};

export async function fetchLocalEngines(
  fetchImpl: typeof fetch = fetch,
): Promise<{
  engines: LocalEngineInfo[];
  llmProviders: LocalLlmProviderInfo[];
  hardware: HardwareProfileInfo | null;
  whisperCatalog: WhisperCatalogItem[];
  activeDownloads: EngineDownloadSnapshot[];
}> {
  const res = await fetchImpl("/api/v1/engines", {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(`engines_fetch_failed_${res.status}`);
  const data = (await res.json()) as {
    engines: LocalEngineInfo[];
    llmProviders?: LocalLlmProviderInfo[];
    hardware?: HardwareProfileInfo;
    whisperCatalog: WhisperCatalogItem[];
    activeDownloads?: EngineDownloadSnapshot[];
  };
  return {
    engines: data.engines,
    llmProviders: data.llmProviders ?? [],
    hardware: data.hardware ?? null,
    whisperCatalog: data.whisperCatalog,
    activeDownloads: data.activeDownloads ?? [],
  };
}

export async function fetchLocalAdapters(
  fetchImpl: typeof fetch = fetch,
): Promise<{
  adapters: LocalAdapterSummary[];
  loadErrors: { filePath: string; message: string }[];
}> {
  const res = await fetchImpl("/api/v1/adapters", {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(`adapters_fetch_failed_${res.status}`);
  const data = (await res.json()) as {
    adapters?: LocalAdapterSummary[];
    loadErrors?: { filePath: string; message: string }[];
  };
  return {
    adapters: data.adapters ?? [],
    loadErrors: data.loadErrors ?? [],
  };
}

export async function trustLocalAdapter(
  adapterId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const res = await fetchImpl(
    `/api/v1/adapters/${encodeURIComponent(adapterId)}/trust`,
    {
      method: "POST",
      headers: authHeaders(),
    },
  );
  if (!res.ok) throw new Error(`trust_adapter_failed_${res.status}`);
}

export async function fetchJobReview(
  jobId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<JobReviewManifest> {
  const res = await fetchImpl(
    `/api/v1/jobs/${encodeURIComponent(jobId)}/review`,
    { headers: authHeaders() },
  );
  if (!res.ok) throw new Error(`job_review_failed_${res.status}`);
  const data = (await res.json()) as { manifest: JobReviewManifest };
  return data.manifest;
}

export function buildJobArtifactUrl(jobId: string, relPath: string): string {
  const query = new URLSearchParams({ path: relPath });
  const token = getLocalSessionToken();
  if (token) query.set("token", token);
  return `/api/v1/jobs/${encodeURIComponent(jobId)}/artifact?${query.toString()}`;
}

export async function fetchJobArtifactText(
  jobId: string,
  relPath: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const query = new URLSearchParams({ path: relPath });
  const res = await fetchImpl(
    `/api/v1/jobs/${encodeURIComponent(jobId)}/artifact?${query.toString()}`,
    { headers: authHeaders() },
  );
  if (!res.ok) throw new Error(`job_artifact_failed_${res.status}`);
  return res.text();
}

export async function saveJobArtifactText(
  jobId: string,
  itemId: string,
  relPath: string,
  content: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; relPath: string; size: number }> {
  const res = await fetchImpl(
    `/api/v1/jobs/${encodeURIComponent(jobId)}/items/${encodeURIComponent(itemId)}/artifact`,
    {
      method: "PUT",
      headers: authHeaders({ "content-type": "application/json" }),
      body: JSON.stringify({ relPath, content }),
    },
  );
  if (!res.ok) throw new Error(`save_artifact_failed_${res.status}`);
  return (await res.json()) as { ok: boolean; relPath: string; size: number };
}

export async function rerunJobItem(
  jobId: string,
  itemId: string,
  body: {
    overrideOptions?: Record<string, unknown>;
    fromStepId?: string;
  } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<JobReviewItem> {
  const res = await fetchImpl(
    `/api/v1/jobs/${encodeURIComponent(jobId)}/items/${encodeURIComponent(itemId)}/rerun`,
    {
      method: "POST",
      headers: authHeaders({ "content-type": "application/json" }),
      body: JSON.stringify(body),
    },
  );
  if (!res.ok) throw new Error(`rerun_item_failed_${res.status}`);
  const data = (await res.json()) as { item: JobReviewItem };
  return data.item;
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
