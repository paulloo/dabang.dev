import { useCallback, useEffect, useRef, useState } from "react";
import {
  detectBackend,
  fetchModel,
  getCacheStatus,
  type Backend,
} from "@repo/model-core";
import { ISNET_ASSET } from "@repo/segment-core/config";
import { failure } from "@repo/workflow-core";

export type ModelStatus =
  | "idle"
  | "checking"
  | "needs-consent"
  | "downloading"
  | "ready"
  | "unsupported"
  | "error";

export type WorkflowModelDeps = {
  detectBackend: typeof detectBackend;
  getCacheStatus: typeof getCacheStatus;
  fetchModel: typeof fetchModel;
};

const DEFAULT_DEPS: WorkflowModelDeps = {
  detectBackend,
  getCacheStatus,
  fetchModel,
};

const MODEL_SIZE_MB = Math.round(ISNET_ASSET.sizeBytes / 1_000_000);

/**
 * Coordinates the background-removal toggle, local cache probe, explicit
 * download consent with byte size, and cached model loading for workflows.
 */
export function useWorkflowModel(deps?: Partial<WorkflowModelDeps>) {
  const depsRef = useRef<WorkflowModelDeps>({ ...DEFAULT_DEPS, ...deps });
  depsRef.current = { ...DEFAULT_DEPS, ...deps };

  const [isEnabled, setIsEnabled] = useState(false);
  const [status, setStatus] = useState<ModelStatus>("idle");
  const [progress, setProgress] = useState<{
    received: number;
    total: number | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const enabledRef = useRef(false);
  const statusRef = useRef<ModelStatus>("idle");
  const backendRef = useRef<Backend>("wasm");
  const abortRef = useRef<AbortController | null>(null);
  const checkSeqRef = useRef(0);

  const updateStatus = useCallback((next: ModelStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const updateEnabled = useCallback((next: boolean) => {
    enabledRef.current = next;
    setIsEnabled(next);
  }, []);

  useEffect(() => {
    return () => {
      checkSeqRef.current += 1;
      abortRef.current?.abort();
    };
  }, []);

  const check = useCallback(async (): Promise<ModelStatus> => {
    const seq = ++checkSeqRef.current;
    setError(null);
    updateStatus("checking");
    try {
      const [report, cache] = await Promise.all([
        depsRef.current.detectBackend(),
        depsRef.current.getCacheStatus(ISNET_ASSET),
      ]);
      if (seq !== checkSeqRef.current) return statusRef.current;
      if (!report.ok) {
        updateEnabled(false);
        updateStatus("unsupported");
        return "unsupported";
      }
      backendRef.current = report.backend;
      const next: ModelStatus = cache === "cached" ? "ready" : "needs-consent";
      updateStatus(next);
      return next;
    } catch (cause) {
      if (seq !== checkSeqRef.current) return statusRef.current;
      updateEnabled(false);
      setError(cause instanceof Error ? cause.message : String(cause));
      updateStatus("error");
      return "error";
    }
  }, [updateEnabled, updateStatus]);

  // Only invoked after explicit user confirmation on the consent prompt (NFR-001).
  const download = useCallback(async (): Promise<boolean> => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setProgress(null);
    setError(null);
    updateStatus("downloading");

    try {
      await depsRef.current.fetchModel(
        ISNET_ASSET,
        (received, total) => setProgress({ received, total }),
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return false;
      updateStatus("ready");
      return true;
    } catch (cause) {
      const aborted =
        controller.signal.aborted ||
        (cause instanceof DOMException && cause.name === "AbortError");
      if (aborted) {
        // Keep "idle" if the user already declined and turned the toggle off.
        if (statusRef.current === "downloading") {
          updateStatus("needs-consent");
        }
        return false;
      }
      updateEnabled(false);
      setError(cause instanceof Error ? cause.message : String(cause));
      updateStatus("error");
      return false;
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  }, [updateEnabled, updateStatus]);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  /** Refuses consent or cancels download and switches the toggle back off. */
  const decline = useCallback(() => {
    checkSeqRef.current += 1;
    updateEnabled(false);
    setError(null);
    setProgress(null);
    if (statusRef.current !== "ready") {
      updateStatus("idle");
    }
    abortRef.current?.abort();
  }, [updateEnabled, updateStatus]);

  const setEnabled = useCallback(
    async (next: boolean): Promise<void> => {
      if (!next) {
        decline();
        return;
      }
      updateEnabled(true);
      await check();
    },
    [check, decline, updateEnabled],
  );

  // Reads from Cache Storage only; refuses to trigger an unconsented download.
  const load = useCallback(async (): Promise<{
    bytes: ArrayBuffer;
    backend: Backend;
  }> => {
    if (statusRef.current !== "ready") {
      throw failure("model_not_ready");
    }
    const bytes = await depsRef.current.fetchModel(ISNET_ASSET, () => {});
    return { bytes, backend: backendRef.current };
  }, []);

  return {
    enabled: isEnabled,
    setEnabled,
    decline,
    status,
    progress,
    error,
    sizeBytes: ISNET_ASSET.sizeBytes,
    sizeMb: MODEL_SIZE_MB,
    canStart: !isEnabled || status === "ready",
    check,
    download,
    cancel,
    load,
  };
}
