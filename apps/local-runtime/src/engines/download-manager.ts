import path from "node:path";
import {
  installWhisperModel,
  type DownloadProgress,
  type LocalEngineConfig,
} from "@repo/local-engines";
import { codeOf, type EngineId } from "@repo/workflow-core";

export type EngineDownloadStatus =
  | "downloading"
  | "verifying"
  | "done"
  | "error"
  | "cancelled";

export type EngineDownloadSnapshot = {
  engineId: EngineId;
  assetId: string;
  status: EngineDownloadStatus;
  pct: number;
  receivedBytes: number;
  totalBytes: number;
  filename?: string;
  errorCode?: string;
  updatedAt: number;
};

type ActiveDownloadRecord = {
  snapshot: EngineDownloadSnapshot;
  controller: AbortController;
  promise: Promise<void>;
};

export type DownloadManagerDeps = {
  fetchImpl?: typeof fetch;
};

/**
 * Decouples model/asset downloads from individual HTTP requests so switching
 * routes or closing a browser tab never aborts an in-flight download.
 * Downloads only abort on explicit `cancel(assetId)` or runtime shutdown.
 */
export class EngineDownloadManager {
  private readonly records = new Map<string, ActiveDownloadRecord>();
  private readonly listeners = new Set<(ev: EngineDownloadSnapshot) => void>();

  constructor(
    private readonly engineConfig: LocalEngineConfig,
    private readonly deps: DownloadManagerDeps = {},
  ) {}

  list(): EngineDownloadSnapshot[] {
    return Array.from(this.records.values()).map((r) => ({ ...r.snapshot }));
  }

  get(assetId: string): EngineDownloadSnapshot | null {
    const rec = this.records.get(assetId);
    return rec ? { ...rec.snapshot } : null;
  }

  subscribe(listener: (ev: EngineDownloadSnapshot) => void): () => void {
    for (const rec of this.records.values()) {
      listener({ ...rec.snapshot });
    }
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(snapshot: EngineDownloadSnapshot): void {
    const copy = { ...snapshot };
    for (const listener of this.listeners) {
      listener(copy);
    }
  }

  start(engineId: EngineId, assetId: string): EngineDownloadSnapshot {
    const existing = this.records.get(assetId);
    if (
      existing &&
      (existing.snapshot.status === "downloading" ||
        existing.snapshot.status === "verifying")
    ) {
      return { ...existing.snapshot };
    }

    const controller = new AbortController();
    const snapshot: EngineDownloadSnapshot = {
      engineId,
      assetId,
      status: "downloading",
      pct: 0,
      receivedBytes: 0,
      totalBytes: 0,
      updatedAt: Date.now(),
    };

    const run = async () => {
      try {
        if (engineId !== "whisper-cpp") {
          throw new Error("wf:unsupported_runtime");
        }
        const installedPath = await installWhisperModel(
          this.engineConfig,
          assetId,
          {
            signal: controller.signal,
            fetchImpl: this.deps.fetchImpl,
            onProgress: (p: DownloadProgress) => {
              snapshot.status =
                p.stage === "verifying" ? "verifying" : "downloading";
              snapshot.pct = p.pct;
              snapshot.receivedBytes = p.receivedBytes;
              snapshot.totalBytes = p.totalBytes;
              snapshot.updatedAt = Date.now();
              this.emit(snapshot);
            },
          },
        );
        snapshot.status = "done";
        snapshot.pct = 100;
        snapshot.filename = path.basename(installedPath);
        snapshot.updatedAt = Date.now();
        this.emit(snapshot);
      } catch (error) {
        const code = codeOf(error);
        snapshot.status = code === "cancelled" ? "cancelled" : "error";
        snapshot.errorCode = code;
        snapshot.updatedAt = Date.now();
        this.emit(snapshot);
      }
    };

    const record: ActiveDownloadRecord = {
      snapshot,
      controller,
      promise: run(),
    };
    this.records.set(assetId, record);
    this.emit(snapshot);
    return { ...snapshot };
  }

  cancel(assetId: string): boolean {
    const record = this.records.get(assetId);
    if (!record) return false;
    if (
      record.snapshot.status !== "downloading" &&
      record.snapshot.status !== "verifying"
    ) {
      return false;
    }
    record.controller.abort();
    return true;
  }

  cancelAll(): void {
    for (const record of this.records.values()) {
      record.controller.abort();
    }
  }

  async waitFor(assetId: string): Promise<void> {
    await this.records.get(assetId)?.promise;
  }
}
