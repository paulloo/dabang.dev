import { randomUUID } from "node:crypto";
import type { LocalEngineConfig } from "@repo/local-engines";
import { codeOf, type JobProgressEvent } from "@repo/workflow-core";
import type { WorkspaceGuard } from "../security/workspace-guard";
import { runNativeItem, type NativeRunnerDeps } from "./runner";

export type CreateJobRequest = {
  targetType: "template" | "capability";
  targetId: string;
  rootId?: string;
  inputs: readonly { relPath: string }[];
  outputSubdir?: string;
  options?: Record<string, unknown>;
};

export type JobRecord = {
  id: string;
  status: "queued" | "running" | "done" | "cancelled";
  createdAt: number;
  events: JobProgressEvent[];
  controller: AbortController;
  listeners: Set<(ev: JobProgressEvent) => void>;
  donePromise: Promise<void>;
};

export class JobManager {
  private readonly jobs = new Map<string, JobRecord>();
  private readonly queue: { job: JobRecord; req: CreateJobRequest }[] = [];
  private activeCount = 0;

  constructor(
    private readonly workspace: WorkspaceGuard,
    private readonly engineConfig: LocalEngineConfig,
    private readonly concurrency = 1,
    private readonly deps: NativeRunnerDeps = {},
  ) {}

  submit(req: CreateJobRequest): { jobId: string } {
    const id = `job_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
    const controller = new AbortController();
    let resolveDone!: () => void;
    const donePromise = new Promise<void>((resolve) => {
      resolveDone = resolve;
    });

    const job: JobRecord = {
      id,
      status: "queued",
      createdAt: Date.now(),
      events: [],
      controller,
      listeners: new Set(),
      donePromise,
    };

    const emit = (ev: JobProgressEvent) => {
      job.events.push(ev);
      for (const listener of job.listeners) {
        listener(ev);
      }
    };

    this.jobs.set(id, job);
    this.queue.push({ job, req });
    void this.pump(emit, resolveDone);
    return { jobId: id };
  }

  private async pump(
    emitForJob?: (ev: JobProgressEvent) => void,
    resolveForJob?: () => void,
  ): Promise<void> {
    if (this.activeCount >= this.concurrency) return;
    const next = this.queue.shift();
    if (!next) return;

    this.activeCount++;
    const { job, req } = next;
    const emit =
      emitForJob ??
      ((ev: JobProgressEvent) => {
        job.events.push(ev);
        for (const l of job.listeners) l(ev);
      });

    try {
      if (job.controller.signal.aborted) {
        job.status = "cancelled";
        emit({ type: "job-done", cancelled: true });
        return;
      }

      job.status = "running";
      const rootId = req.rootId ?? "default";

      for (const [index, item] of req.inputs.entries()) {
        if (job.controller.signal.aborted) break;
        emit({ type: "item-start", index, itemId: item.relPath });
        try {
          const result = await runNativeItem(
            this.workspace,
            this.engineConfig,
            {
              jobId: job.id,
              targetType: req.targetType,
              targetId: req.targetId,
              rootId,
              relPath: item.relPath,
              outputSubdir: req.outputSubdir,
              options: req.options,
              signal: job.controller.signal,
              onStep: (stepIndex, stepCount, capabilityId) =>
                emit({
                  type: "step-start",
                  index,
                  stepIndex,
                  stepCount,
                  capabilityId,
                }),
              onStepProgress: (stepIndex, pct) =>
                emit({ type: "step-progress", index, stepIndex, pct }),
            },
            this.deps,
          );
          emit({ type: "item-done", index, outputs: result.outputs });
        } catch (error) {
          const code = codeOf(error);
          emit({
            type: "item-error",
            index,
            errorCode: code,
            message: error instanceof Error ? error.message : undefined,
          });
          if (code === "cancelled") break;
        }
      }

      const cancelled = job.controller.signal.aborted;
      job.status = cancelled ? "cancelled" : "done";
      emit({ type: "job-done", cancelled });
    } finally {
      this.activeCount--;
      resolveForJob?.();
      if (this.queue.length > 0) {
        void this.pump();
      }
    }
  }

  get(jobId: string): JobRecord | null {
    return this.jobs.get(jobId) ?? null;
  }

  cancel(jobId: string): boolean {
    const job = this.jobs.get(jobId);
    if (!job) return false;
    job.controller.abort();
    if (job.status === "queued") {
      job.status = "cancelled";
    }
    return true;
  }

  subscribe(
    jobId: string,
    listener: (ev: JobProgressEvent) => void,
  ): (() => void) | null {
    const job = this.jobs.get(jobId);
    if (!job) return null;
    for (const past of job.events) {
      listener(past);
    }
    if (job.status === "done" || job.status === "cancelled") {
      return () => {};
    }
    job.listeners.add(listener);
    return () => {
      job.listeners.delete(listener);
    };
  }
}
