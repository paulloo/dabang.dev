import type { InitProgressReport, WebWorkerMLCEngine } from "@mlc-ai/web-llm";
import { trackJobEnd, trackJobStart } from "@repo/plugin-sdk";
import { LOCAL_MODELS, getModelById } from "../config";
import type { CacheStatusKey, EngineStatusKey, LoadNoteKey } from "../messages";

export type DeviceInfo = { name: string | null; detail: string };
export type LoadNote =
  | { key: LoadNoteKey }
  | { stage: string }
  | { error: unknown };
export type ErrorState = { error: unknown } | null;

export type WebLlmStoreSnapshot = {
  status: EngineStatusKey;
  loadedModelId: string | null;
  loadingModelId: string | null;
  progress: number;
  loadSeconds: number;
  loadNote: LoadNote;
  errorState: ErrorState;
  device: DeviceInfo | null;
  cacheMap: Record<string, CacheStatusKey>;
};

function createInitialCacheMap(): Record<string, CacheStatusKey> {
  return Object.fromEntries(
    LOCAL_MODELS.map((model) => [model.id, "checking" as const]),
  );
}

export function cacheStatusNote(cacheStatus: CacheStatusKey): LoadNote {
  if (cacheStatus === "cached") return { key: "cached" };
  if (cacheStatus === "missing") return { key: "firstDownload" };
  if (cacheStatus === "unknown") return { key: "cacheUnknown" };
  return { key: "checkingCache" };
}

function createInitialSnapshot(): WebLlmStoreSnapshot {
  return {
    status: "checking",
    loadedModelId: null,
    loadingModelId: null,
    progress: 0,
    loadSeconds: 0,
    loadNote: { key: "checkingDevice" },
    errorState: null,
    device: null,
    cacheMap: createInitialCacheMap(),
  };
}

let snapshot: WebLlmStoreSnapshot = createInitialSnapshot();
let activeWorker: Worker | null = null;
let activeEngine: WebWorkerMLCEngine | null = null;
let gpuCheckStarted = false;
const listeners = new Set<() => void>();

function update(patch: Partial<WebLlmStoreSnapshot>): void {
  snapshot = { ...snapshot, ...patch };
  for (const listener of listeners) {
    listener();
  }
}

export function getWebLlmSnapshot(): WebLlmStoreSnapshot {
  return snapshot;
}

export function getWebLlmEngine(): WebWorkerMLCEngine | null {
  return activeEngine;
}

export function subscribeWebLlm(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function clearWebLlmError(): void {
  if (snapshot.errorState !== null) {
    update({ errorState: null });
  }
}

export function syncWebLlmNoteForSelection(modelId: string): void {
  if (snapshot.status === "ready" || snapshot.status === "error") {
    update({
      errorState: null,
      loadNote: cacheStatusNote(snapshot.cacheMap[modelId] ?? "checking"),
    });
  } else {
    update({ errorState: null });
  }
}

export function setWebLlmError(error: unknown): void {
  update({ errorState: { error } });
}

/**
 * Checks WebGPU + model cache once per session without clobbering an active
 * background download or already-loaded WebLLM engine when navigating back.
 */
export async function ensureWebGpuChecked(
  selectedModelId: string,
): Promise<void> {
  if (
    gpuCheckStarted ||
    snapshot.status === "loading" ||
    snapshot.status === "loaded"
  ) {
    return;
  }
  gpuCheckStarted = true;

  if (typeof navigator === "undefined" || !navigator.gpu) {
    update({
      status: "unsupported",
      loadNote: { key: "noWebGpu" },
      cacheMap: Object.fromEntries(
        LOCAL_MODELS.map((model) => [model.id, "unknown" as const]),
      ),
    });
    return;
  }

  try {
    const adapter = await navigator.gpu.requestAdapter({
      powerPreference: "high-performance",
    });
    if (!adapter) throw new Error("No GPU adapter found");
    const description = adapter.info.description || adapter.info.device || null;
    const vendor = adapter.info.vendor || "WebGPU";
    if (snapshot.status === "checking") {
      update({
        device: { name: description, detail: vendor },
        status: "ready",
        loadNote: { key: "checkingCache" },
      });
    }

    try {
      const { hasModelInCache } = await import("@mlc-ai/web-llm");
      const entries = await Promise.all(
        LOCAL_MODELS.map(async (model) => {
          try {
            const cached = await hasModelInCache(model.id);
            return [
              model.id,
              cached ? ("cached" as const) : ("missing" as const),
            ] as const;
          } catch {
            return [model.id, "unknown" as const] as const;
          }
        }),
      );
      const nextMap = Object.fromEntries(entries) as Record<
        string,
        CacheStatusKey
      >;
      update({
        cacheMap: nextMap,
        ...(snapshot.status === "ready"
          ? { loadNote: cacheStatusNote(nextMap[selectedModelId] ?? "unknown") }
          : {}),
      });
    } catch {
      update({
        cacheMap: Object.fromEntries(
          LOCAL_MODELS.map((model) => [model.id, "unknown" as const]),
        ),
        ...(snapshot.status === "ready"
          ? { loadNote: { key: "cacheUnknown" } }
          : {}),
      });
    }
  } catch (error) {
    if (snapshot.status === "checking" || snapshot.status === "ready") {
      update({
        status: "unsupported",
        loadNote: { error },
        cacheMap: Object.fromEntries(
          LOCAL_MODELS.map((model) => [model.id, "unknown" as const]),
        ),
      });
    }
  }
}

/**
 * Loads a WebLLM model inside a module-scoped Web Worker that survives route
 * navigation so model downloads and loaded weights persist across Studio pages.
 */
export async function startWebLlmModelLoad(
  targetId: string,
  pluginId: string,
): Promise<boolean> {
  if (snapshot.status === "loading" || snapshot.status === "unsupported") {
    return false;
  }
  const targetModel = getModelById(targetId);
  if (
    snapshot.status === "loaded" &&
    snapshot.loadedModelId === targetModel.id
  ) {
    return true;
  }

  if (activeEngine) {
    try {
      await activeEngine.unload();
    } catch {
      // Worker termination below guarantees cleanup.
    }
  }
  activeWorker?.terminate();
  activeWorker = null;
  activeEngine = null;

  update({
    loadedModelId: null,
    status: "loading",
    loadingModelId: targetModel.id,
    progress: 0,
    loadSeconds: 0,
    errorState: null,
    loadNote: { key: "preparing" },
  });

  const worker = new Worker(new URL("../llm.worker.ts", import.meta.url), {
    type: "module",
  });
  activeWorker = worker;

  const onProgress = (report: InitProgressReport) => {
    update({
      progress: Math.round(Math.min(1, Math.max(0, report.progress)) * 100),
      loadSeconds: report.timeElapsed,
      loadNote: { stage: report.text },
    });
  };

  const startedAt = trackJobStart({ pluginId, jobType: "model_load" });
  try {
    const { CreateWebWorkerMLCEngine } = await import("@mlc-ai/web-llm");
    const engine = await CreateWebWorkerMLCEngine(worker, targetModel.id, {
      initProgressCallback: onProgress,
      logLevel: "WARN",
    });
    activeEngine = engine;
    update({
      loadedModelId: targetModel.id,
      loadingModelId: null,
      progress: 100,
      status: "loaded",
      cacheMap: { ...snapshot.cacheMap, [targetModel.id]: "cached" },
      loadNote: { key: "ready" },
    });
    trackJobEnd({
      pluginId,
      jobType: "model_load",
      outcome: "done",
      durationMs: Date.now() - startedAt,
    });
    return true;
  } catch (error) {
    trackJobEnd({
      pluginId,
      jobType: "model_load",
      outcome: "error",
      durationMs: Date.now() - startedAt,
      error,
    });
    worker.terminate();
    if (activeWorker === worker) activeWorker = null;
    activeEngine = null;
    update({
      loadedModelId: null,
      loadingModelId: null,
      status: "error",
      errorState: { error },
      loadNote: { key: "failed" },
    });
    return false;
  }
}

/** Resets singleton WebLLM state between unit tests. */
export function resetWebLlmStoreForTests(): void {
  activeWorker?.terminate();
  activeWorker = null;
  activeEngine = null;
  gpuCheckStarted = false;
  snapshot = createInitialSnapshot();
  for (const listener of listeners) {
    listener();
  }
}
