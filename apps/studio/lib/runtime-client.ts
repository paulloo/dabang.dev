import type { EngineId, JobProgressEvent } from "@repo/workflow-core";

const TOKEN_STORAGE_KEY = "dabang_local_runtime_token";
const tokenListeners = new Set<() => void>();
const licenseListeners = new Set<() => void>();

function notifyTokenListeners(): void {
  tokenListeners.forEach((listener) => listener());
}

export function notifyLocalLicenseChanged(): void {
  licenseListeners.forEach((listener) => listener());
}

export function subscribeLocalSessionToken(listener: () => void): () => void {
  tokenListeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      tokenListeners.delete(listener);
    };
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === TOKEN_STORAGE_KEY || event.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    tokenListeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function subscribeLocalLicenseChanged(listener: () => void): () => void {
  licenseListeners.add(listener);
  return () => {
    licenseListeners.delete(listener);
  };
}

export function isLocalAuthError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return msg === "unauthorized" || msg.includes("_401");
}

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
 * Checks whether Studio is currently hosted by `dabang` via the injected
 * `<meta name="dabang-runtime" content="local">` tag. In Browser Mode on
 * `app.dabang.dev`, this returns false with zero network requests.
 */
export function isLocalRuntimeHosted(): boolean {
  if (typeof document === "undefined") return false;
  const meta = document.querySelector('meta[name="dabang-runtime"]');
  return meta?.getAttribute("content") === "local";
}

/**
 * Extracts a one-time `?token=` query param into sessionStorage (and
 * same-origin localStorage so new tabs on 127.0.0.1 stay authenticated) and
 * scrubs it from the browser URL bar via replaceState.
 */
export function bootstrapLocalSessionToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const url = new URL(window.location.href);
    const fromQuery = url.searchParams.get("token");
    if (fromQuery) {
      const trimmed = fromQuery.trim();
      window.sessionStorage.setItem(TOKEN_STORAGE_KEY, trimmed);
      try {
        window.localStorage.setItem(TOKEN_STORAGE_KEY, trimmed);
      } catch {
        // Ignore storage restriction errors.
      }
      url.searchParams.delete("token");
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
      notifyTokenListeners();
      return trimmed;
    }
    const fromSession = window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (fromSession) return fromSession;
    try {
      const fromLocal = window.localStorage.getItem(TOKEN_STORAGE_KEY);
      if (fromLocal) {
        window.sessionStorage.setItem(TOKEN_STORAGE_KEY, fromLocal);
        return fromLocal;
      }
    } catch {
      // Ignore storage restriction errors.
    }
    return null;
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
      try {
        window.localStorage.setItem(TOKEN_STORAGE_KEY, trimmed);
      } catch {
        // Ignore storage restriction errors.
      }
    } else {
      window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      try {
        window.localStorage.removeItem(TOKEN_STORAGE_KEY);
      } catch {
        // Ignore storage restriction errors.
      }
    }
    notifyTokenListeners();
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
    optionsSchema?: Record<string, unknown>;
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
    targetType: "template" | "capability" | "recipe";
    targetId: string;
    rootId?: string;
    inputs: readonly { relPath: string }[];
    outputSubdir?: string;
    options?: Record<string, unknown>;
    recipe?: unknown;
    approveDestructive?: boolean;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<{ jobId: string; outputDir?: string; reviewUrl?: string }> {
  const res = await fetchImpl("/api/v1/jobs", {
    method: "POST",
    headers: authHeaders({ "content-type": "application/json" }),
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload.error ?? `job_submit_failed_${res.status}`);
  }
  return (await res.json()) as {
    jobId: string;
    outputDir?: string;
    reviewUrl?: string;
  };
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

// --- Spec 021: Offline Pro License, Recipe Library & Automations ---

export type LocalProLicense = {
  tier: "free" | "pro";
  mode?: "test" | "prod";
  instanceId?: string;
  maskedKey?: string;
  productId?: string;
  edition?: "kit" | "bundle" | "enterprise";
  entitlements?: readonly string[];
  iat?: number;
  exp?: number;
};

export type SavedRecipeSummary = {
  id: string;
  name: string;
  description?: string;
  tags: string[];
  sourceJobId?: string;
  createdAt?: string;
  updatedAt?: string;
  filePath?: string;
  stepCount: number;
};

export type RecipeDetailPayload = SavedRecipeSummary & {
  source: "saved" | "builtin";
  recipe: Record<string, unknown>;
  yaml: string;
};

export type RecipeDiagnosticItem = {
  severity: "error" | "warning";
  code: string;
  stepId?: string;
  field?: string;
  expected?: string;
  actual?: string;
  hint: string;
};

export type RecipeValidationPayload = {
  ok: boolean;
  diagnostics: RecipeDiagnosticItem[];
  executionOrder?: string[];
  requiredEngines?: string[];
  recipe?: Record<string, unknown>;
};

export type AutomationTriggerPayload =
  | {
      type: "watch";
      rootId: string;
      relDir: string;
      glob: string;
      recursive: boolean;
      debounceMs: number;
      settleMs: number;
    }
  | {
      type: "schedule";
      cron: string;
      rootId: string;
      relDir: string;
      glob: string;
      recursive: boolean;
    };

export type AutomationRulePayload = {
  id: string;
  name: string;
  enabled: boolean;
  recipeId: string;
  params: Record<string, unknown>;
  outputSubdir?: string;
  trigger: AutomationTriggerPayload;
  pausedReason?: string;
  createdAt: string;
  updatedAt: string;
};

export type AutomationRunHistoryItem = {
  id: string;
  ruleId: string;
  ruleName: string;
  triggerType: "watch" | "schedule" | "manual";
  status: "triggered" | "noop" | "paused" | "failed";
  jobId?: string;
  reviewUrl?: string;
  fileCount: number;
  message?: string;
  timestamp: string;
};

export type AutomationDryRunPayload = {
  ruleId?: string;
  matchedFiles: string[];
  newOrChangedFiles: string[];
  skippedAlreadyProcessed: string[];
  nextRuns: string[];
  validation: RecipeValidationPayload;
};

export async function fetchLocalLicense(
  fetchImpl: typeof fetch = fetch,
): Promise<{ license: LocalProLicense; freeSavedRecipeLimit: number }> {
  const res = await fetchImpl("/api/v1/license", { headers: authHeaders() });
  if (!res.ok) throw new Error(`license_fetch_failed_${res.status}`);
  return (await res.json()) as {
    license: LocalProLicense;
    freeSavedRecipeLimit: number;
  };
}

export async function syncLocalLicenseToken(
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<LocalProLicense> {
  const res = await fetchImpl("/api/v1/license", {
    method: "POST",
    headers: authHeaders({ "content-type": "application/json" }),
    body: JSON.stringify({ token }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    license?: LocalProLicense;
  };
  if (!res.ok || !data.license) {
    throw new Error(data.error ?? `license_sync_failed_${res.status}`);
  }
  notifyLocalLicenseChanged();
  return data.license;
}

export async function clearLocalLicenseToken(
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const res = await fetchImpl("/api/v1/license", {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(`license_clear_failed_${res.status}`);
  notifyLocalLicenseChanged();
}

export async function fetchRecipesLibrary(
  fetchImpl: typeof fetch = fetch,
): Promise<{
  saved: SavedRecipeSummary[];
  builtins: SavedRecipeSummary[];
  freeLimit: number;
  license: LocalProLicense;
}> {
  const res = await fetchImpl("/api/v1/recipes", { headers: authHeaders() });
  if (!res.ok) throw new Error(`recipes_fetch_failed_${res.status}`);
  return (await res.json()) as {
    saved: SavedRecipeSummary[];
    builtins: SavedRecipeSummary[];
    freeLimit: number;
    license: LocalProLicense;
  };
}

export async function fetchRecipeDetail(
  id: string,
  fetchImpl: typeof fetch = fetch,
): Promise<RecipeDetailPayload> {
  const res = await fetchImpl(`/api/v1/recipes/${encodeURIComponent(id)}`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(`recipe_detail_failed_${res.status}`);
  return (await res.json()) as RecipeDetailPayload;
}

export async function validateRecipeOnRuntime(
  recipe: string | Record<string, unknown>,
  params?: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
): Promise<RecipeValidationPayload> {
  const res = await fetchImpl("/api/v1/recipes/validate", {
    method: "POST",
    headers: authHeaders({ "content-type": "application/json" }),
    body: JSON.stringify({ recipe, params }),
  });
  return (await res.json()) as RecipeValidationPayload;
}

export async function saveRecipeToLibrary(
  body: {
    recipe: string | Record<string, unknown>;
    tags?: string[];
    sourceJobId?: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<
  | {
      ok: true;
      recipe: RecipeDetailPayload;
    }
  | {
      ok: false;
      status: number;
      error: string;
      diagnostics?: RecipeDiagnosticItem[];
    }
> {
  const res = await fetchImpl("/api/v1/recipes", {
    method: "POST",
    headers: authHeaders({ "content-type": "application/json" }),
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    recipe?: RecipeDetailPayload;
    diagnostics?: RecipeDiagnosticItem[];
  };
  if (!res.ok || !data.recipe) {
    return {
      ok: false,
      status: res.status,
      error: data.error ?? `save_recipe_failed_${res.status}`,
      diagnostics: data.diagnostics,
    };
  }
  return { ok: true, recipe: data.recipe };
}

export async function deleteSavedRecipe(
  id: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const res = await fetchImpl(`/api/v1/recipes/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(`delete_recipe_failed_${res.status}`);
}

export async function exportRecipesPack(
  ids?: string[],
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, unknown>> {
  const res = await fetchImpl("/api/v1/recipes/export", {
    method: "POST",
    headers: authHeaders({ "content-type": "application/json" }),
    body: JSON.stringify({ ids }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    pack?: Record<string, unknown>;
  };
  if (!res.ok || !data.pack) {
    throw new Error(data.error ?? `export_pack_failed_${res.status}`);
  }
  return data.pack;
}

export async function importRecipesPack(
  pack: unknown,
  strategy: "skip" | "overwrite" = "skip",
  fetchImpl: typeof fetch = fetch,
): Promise<{
  imported: string[];
  skipped: string[];
  failed: { id: string; reason: string }[];
}> {
  const res = await fetchImpl("/api/v1/recipes/import", {
    method: "POST",
    headers: authHeaders({ "content-type": "application/json" }),
    body: JSON.stringify({ pack, strategy }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    imported?: string[];
    skipped?: string[];
    failed?: { id: string; reason: string }[];
  };
  if (!res.ok) {
    throw new Error(data.error ?? `import_pack_failed_${res.status}`);
  }
  return {
    imported: data.imported ?? [],
    skipped: data.skipped ?? [],
    failed: data.failed ?? [],
  };
}

export async function fetchAutomations(
  fetchImpl: typeof fetch = fetch,
): Promise<{
  rules: AutomationRulePayload[];
  history: AutomationRunHistoryItem[];
  license: LocalProLicense;
}> {
  const res = await fetchImpl("/api/v1/automations", {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(`automations_fetch_failed_${res.status}`);
  return (await res.json()) as {
    rules: AutomationRulePayload[];
    history: AutomationRunHistoryItem[];
    license: LocalProLicense;
  };
}

export async function saveAutomationRule(
  rule: {
    id?: string;
    name: string;
    enabled: boolean;
    recipeId: string;
    params?: Record<string, unknown>;
    outputSubdir?: string;
    trigger: AutomationTriggerPayload;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<AutomationRulePayload> {
  const url = rule.id
    ? `/api/v1/automations/${encodeURIComponent(rule.id)}`
    : "/api/v1/automations";
  const res = await fetchImpl(url, {
    method: rule.id ? "PUT" : "POST",
    headers: authHeaders({ "content-type": "application/json" }),
    body: JSON.stringify(rule),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    rule?: AutomationRulePayload;
  };
  if (!res.ok || !data.rule) {
    throw new Error(data.error ?? `save_automation_failed_${res.status}`);
  }
  return data.rule;
}

export async function deleteAutomationRule(
  id: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const res = await fetchImpl(`/api/v1/automations/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error(`delete_automation_failed_${res.status}`);
}

export async function dryRunAutomationRule(
  ruleOrId:
    | string
    | {
        name: string;
        enabled: boolean;
        recipeId: string;
        params?: Record<string, unknown>;
        trigger: AutomationTriggerPayload;
      },
  fetchImpl: typeof fetch = fetch,
): Promise<AutomationDryRunPayload> {
  const isId = typeof ruleOrId === "string";
  const res = await fetchImpl(
    isId
      ? `/api/v1/automations/${encodeURIComponent(ruleOrId)}/dry-run`
      : "/api/v1/automations/dry-run",
    {
      method: "POST",
      headers: authHeaders({ "content-type": "application/json" }),
      body: isId ? undefined : JSON.stringify(ruleOrId),
    },
  );
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    preview?: AutomationDryRunPayload;
  };
  if (!res.ok || !data.preview) {
    throw new Error(data.error ?? `dry_run_failed_${res.status}`);
  }
  return data.preview;
}

export async function triggerAutomationRule(
  id: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AutomationRunHistoryItem> {
  const res = await fetchImpl(
    `/api/v1/automations/${encodeURIComponent(id)}/trigger`,
    {
      method: "POST",
      headers: authHeaders(),
    },
  );
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    record?: AutomationRunHistoryItem;
  };
  if (!res.ok || !data.record) {
    throw new Error(data.error ?? `trigger_automation_failed_${res.status}`);
  }
  return data.record;
}
