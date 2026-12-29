import { randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { LocalEngineConfig } from "@repo/local-engines";
import {
  codeOf,
  failure,
  type AnyValue,
  type JobProgressEvent,
  type RecipeV2,
  type WorkflowErrorCode,
} from "@repo/workflow-core";
import {
  buildHarnessCatalog,
  buildSingleCapabilityRecipe,
  runRecipeDagForItem,
  validateRecipeWithHarness,
  type HarnessDeps,
} from "../harness/registry";
import { TrustStore } from "../security/trust-store";
import { guessMime, type WorkspaceGuard } from "../security/workspace-guard";
import {
  readJobManifest,
  writeJobManifestAtomic,
  type JobManifestArtifact,
  type JobManifestItem,
  type JobReviewManifest,
} from "./manifest";
import { runNativeItem, type NativeRunnerDeps } from "./runner";

export type CreateJobRequest = {
  targetType: "template" | "capability" | "recipe";
  targetId: string;
  rootId?: string;
  inputs: readonly { relPath: string }[];
  outputSubdir?: string;
  options?: Record<string, unknown>;
  /** Required when targetType === "recipe". */
  recipe?: RecipeV2;
  /** Optional explicit destructive approval for in-place recipes. */
  approveDestructive?: boolean;
};

export type JobRecord = {
  id: string;
  status: "queued" | "running" | "done" | "cancelled";
  createdAt: number;
  rootId: string;
  outputDirRel: string;
  events: JobProgressEvent[];
  controller: AbortController;
  listeners: Set<(ev: JobProgressEvent) => void>;
  donePromise: Promise<void>;
  manifest: JobReviewManifest;
};

export type JobManagerDeps = NativeRunnerDeps & HarnessDeps;

export class JobManager {
  private readonly jobs = new Map<string, JobRecord>();
  private readonly queue: {
    job: JobRecord;
    req: CreateJobRequest;
    emit: (ev: JobProgressEvent) => void;
    resolveDone: () => void;
  }[] = [];
  private activeCount = 0;
  private readonly trustStore: TrustStore;
  /** Finished jobs kept in memory for SSE/status; older ones are read back from `.dabang-job.json`. */
  private static readonly MAX_FINISHED_JOBS_IN_MEMORY = 200;

  constructor(
    private readonly workspace: WorkspaceGuard,
    private readonly engineConfig: LocalEngineConfig,
    private readonly concurrency = 1,
    private readonly deps: JobManagerDeps = {},
    trustStore?: TrustStore,
  ) {
    this.trustStore = trustStore ?? new TrustStore(engineConfig.homeDir);
  }

  submit(req: CreateJobRequest): { jobId: string; outputDirRel: string } {
    const id = `job_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
    const controller = new AbortController();
    let resolveDone!: () => void;
    const donePromise = new Promise<void>((resolve) => {
      resolveDone = resolve;
    });

    const rootId = req.rootId ?? "default";
    const outputDirRel =
      req.outputSubdir ?? path.posix.join("dabang-output", id);
    const nowIso = new Date().toISOString();

    const items: JobManifestItem[] = req.inputs.map((inp, idx) => ({
      itemId: `item_${idx + 1}`,
      inputRelPath: inp.relPath,
      inputName: path.basename(inp.relPath),
      inputMime: guessMime(inp.relPath),
      inputSize: 0,
      status: "queued",
      durationMs: 0,
      steps: [],
      outputs: [],
    }));

    const manifest: JobReviewManifest = {
      version: 1,
      jobId: id,
      createdAt: nowIso,
      updatedAt: nowIso,
      status: "queued",
      rootId,
      outputDirRel,
      targetType: req.targetType,
      targetId: req.targetId,
      recipeSnapshot: req.recipe,
      params: req.options,
      items,
    };

    const job: JobRecord = {
      id,
      status: "queued",
      createdAt: Date.now(),
      rootId,
      outputDirRel,
      events: [],
      controller,
      listeners: new Set(),
      donePromise,
      manifest,
    };

    const emit = (ev: JobProgressEvent) => {
      job.events.push(ev);
      for (const listener of job.listeners) {
        listener(ev);
      }
    };

    this.jobs.set(id, job);
    this.queue.push({ job, req, emit, resolveDone });
    void this.pump();
    return { jobId: id, outputDirRel };
  }

  /** Drops the oldest finished jobs from memory so long-running `serve` sessions stay bounded. */
  private evictFinishedJobs(): void {
    const finished: string[] = [];
    for (const [jobId, record] of this.jobs) {
      if (record.status === "done" || record.status === "cancelled") {
        finished.push(jobId);
      }
    }
    const excess = finished.length - JobManager.MAX_FINISHED_JOBS_IN_MEMORY;
    for (let i = 0; i < excess; i++) {
      this.jobs.delete(finished[i]!);
    }
  }

  private async persistManifestSafe(
    manifest: JobReviewManifest,
  ): Promise<void> {
    manifest.updatedAt = new Date().toISOString();
    try {
      await writeJobManifestAtomic(this.workspace, manifest);
    } catch {
      // Best-effort persistence (e.g. if output root is read-only in a synthetic test).
    }
  }

  private async pump(): Promise<void> {
    if (this.activeCount >= this.concurrency) return;
    const next = this.queue.shift();
    if (!next) return;

    this.activeCount++;
    const { job, req, emit, resolveDone } = next;

    try {
      if (job.controller.signal.aborted) {
        job.status = "cancelled";
        job.manifest.status = "cancelled";
        await this.persistManifestSafe(job.manifest);
        emit({ type: "job-done", cancelled: true });
        return;
      }

      job.status = "running";
      job.manifest.status = "running";
      const rootId = req.rootId ?? "default";

      // Pre-validate DAG recipe (or build synthetic single-step recipe for capability targets).
      let catalog: Awaited<ReturnType<typeof buildHarnessCatalog>> | null =
        null;
      let recipeValidation: Awaited<
        ReturnType<typeof validateRecipeWithHarness>
      > | null = null;
      let effectiveRecipe: RecipeV2 | null = req.recipe ?? null;

      if (req.targetType === "recipe" || req.targetType === "capability") {
        // Avoid probing external engines if the recipe/capability only uses zero-dependency kits.
        const fastCatalog = await buildHarnessCatalog(
          this.workspace,
          this.engineConfig,
          this.trustStore,
          this.deps,
          { skipEngineProbes: true },
        );
        const needsEngineProbe =
          req.targetType === "capability"
            ? (fastCatalog.capabilities.get(req.targetId)?.requiredEngines
                ?.length ?? 0) > 0
            : Boolean(
                req.recipe?.steps.some(
                  (s) =>
                    (fastCatalog.capabilities.get(s.uses)?.requiredEngines
                      ?.length ?? 0) > 0,
                ),
              );
        catalog = needsEngineProbe
          ? await buildHarnessCatalog(
              this.workspace,
              this.engineConfig,
              this.trustStore,
              this.deps,
            )
          : fastCatalog;

        if (req.targetType === "capability") {
          const cap = catalog.capabilities.get(req.targetId);
          if (!cap) {
            for (const [index, mItem] of job.manifest.items.entries()) {
              mItem.status = "error";
              mItem.errorCode = "unknown_capability";
              mItem.errorMessage = `Unknown capability '${req.targetId}'`;
              emit({
                type: "item-error",
                index,
                errorCode: "unknown_capability",
                message: mItem.errorMessage,
              });
            }
            job.status = "done";
            job.manifest.status = "done";
            await this.persistManifestSafe(job.manifest);
            emit({ type: "job-done", cancelled: false });
            return;
          }
          const rawOpts = req.options ?? {};
          const parsedOpts = cap.optionsSchema
            ? cap.optionsSchema.safeParse(rawOpts)
            : { success: true as const, data: rawOpts };
          if (!parsedOpts.success) {
            for (const [index, mItem] of job.manifest.items.entries()) {
              mItem.status = "error";
              mItem.errorCode = "invalid_options";
              mItem.errorMessage = parsedOpts.error.issues
                .map((i) => i.message)
                .join("; ");
              emit({
                type: "item-error",
                index,
                errorCode: "invalid_options",
                message: mItem.errorMessage,
              });
            }
            job.status = "done";
            job.manifest.status = "done";
            await this.persistManifestSafe(job.manifest);
            emit({ type: "job-done", cancelled: false });
            return;
          }
          const resolvedOpts =
            parsedOpts.data && typeof parsedOpts.data === "object"
              ? (parsedOpts.data as Record<string, unknown>)
              : rawOpts;
          effectiveRecipe = buildSingleCapabilityRecipe(cap, resolvedOpts);
          job.manifest.recipeSnapshot = effectiveRecipe;
          recipeValidation = {
            ok: true,
            recipe: effectiveRecipe,
            resolvedParams: {},
            resolvedStepOptions: { run: resolvedOpts },
            executionOrder: ["run"],
            requiredEngines: [...(cap.requiredEngines ?? [])],
            sensitiveActions: [],
            diagnostics: [],
          };
        } else {
          if (!req.recipe) {
            throw failure("invalid_workflow");
          }
          recipeValidation = await validateRecipeWithHarness(
            req.recipe,
            catalog,
            {
              paramOverrides: req.options,
              approveDestructive: req.approveDestructive,
            },
          );
          if (!recipeValidation.ok) {
            const firstErr = recipeValidation.diagnostics.find(
              (d) => d.severity === "error",
            );
            for (const [index, mItem] of job.manifest.items.entries()) {
              mItem.status = "error";
              mItem.errorCode = firstErr?.code ?? "invalid_workflow";
              mItem.errorMessage = firstErr?.hint;
              emit({
                type: "item-error",
                index,
                errorCode: mItem.errorCode as WorkflowErrorCode,
                message: mItem.errorMessage,
              });
            }
            job.status = "done";
            job.manifest.status = "done";
            await this.persistManifestSafe(job.manifest);
            emit({ type: "job-done", cancelled: false });
            return;
          }
        }
      }

      // Check whether the recipe operates in `batch: "all"` (`file-set`) mode (e.g. pdf.merge).
      const firstInputDef = effectiveRecipe
        ? Object.values(effectiveRecipe.inputs)[0]
        : undefined;
      const isBatchAll =
        Boolean(effectiveRecipe) &&
        (firstInputDef?.batch === "all" || firstInputDef?.kind === "file-set");

      if (isBatchAll && effectiveRecipe && catalog && recipeValidation) {
        const allPaths = req.inputs.map((i) => i.relPath);
        const itemStart = Date.now();
        let totalInputBytes = 0;
        for (const rel of allPaths) {
          try {
            const resolvedIn = await this.workspace.resolveRead(rel, rootId);
            const inStat = await stat(resolvedIn.absPath);
            totalInputBytes += inStat.size;
          } catch {
            // Handled inside runner.
          }
        }
        const batchItem: JobManifestItem = {
          itemId: "item_1",
          inputRelPath: allPaths[0] ?? "",
          inputName: `${allPaths.length} file(s)`,
          inputMime: allPaths[0]
            ? guessMime(allPaths[0])
            : "application/octet-stream",
          inputSize: totalInputBytes,
          status: "running",
          durationMs: 0,
          steps: [],
          outputs: [],
        };
        job.manifest.items = [batchItem];
        emit({ type: "item-start", index: 0, itemId: batchItem.inputName });
        try {
          const dagRes = await runRecipeDagForItem(
            {
              jobId: job.id,
              rootId,
              relPath: allPaths[0] ?? "",
              relPaths: allPaths,
              outputSubdir: req.outputSubdir,
              recipe: effectiveRecipe,
              validation: recipeValidation,
              catalog,
              workspace: this.workspace,
              engineConfig: this.engineConfig,
              signal: job.controller.signal,
              onStep: (stepIndex, stepCount, capabilityId) =>
                emit({
                  type: "step-start",
                  index: 0,
                  stepIndex,
                  stepCount,
                  capabilityId,
                }),
              onStepProgress: (stepIndex, pct, detail) =>
                emit({
                  type: "step-progress",
                  index: 0,
                  stepIndex,
                  pct,
                  ...(detail ? { detail } : {}),
                }),
              onLog: (level, message, stepIndex) =>
                emit({
                  type: "log",
                  index: 0,
                  stepIndex,
                  level,
                  message,
                  ts: Date.now(),
                }),
            },
            this.deps,
          );
          batchItem.status = "done";
          batchItem.durationMs = Date.now() - itemStart;
          batchItem.steps = dagRes.steps;
          batchItem.outputs = dagRes.outputs;
          emit({
            type: "item-done",
            index: 0,
            outputs: dagRes.outputs.map(({ name, mime, relPath, size }) => ({
              name,
              mime,
              relPath,
              size,
            })),
          });
        } catch (error) {
          const code = codeOf(error);
          batchItem.status = "error";
          batchItem.durationMs = Date.now() - itemStart;
          batchItem.errorCode = code;
          batchItem.errorMessage =
            error instanceof Error ? error.message : undefined;
          emit({
            type: "item-error",
            index: 0,
            errorCode: code,
            message: batchItem.errorMessage,
          });
        }
        await this.persistManifestSafe(job.manifest);
      } else {
        for (const [index, item] of req.inputs.entries()) {
          if (job.controller.signal.aborted) break;
          const mItem = job.manifest.items[index]!;
          mItem.status = "running";
          const itemStart = Date.now();

          try {
            const resolvedIn = await this.workspace.resolveRead(
              item.relPath,
              rootId,
            );
            const inStat = await stat(resolvedIn.absPath);
            mItem.inputSize = inStat.size;
          } catch {
            // Handled inside runner with path_outside_workspace.
          }

          emit({ type: "item-start", index, itemId: item.relPath });
          try {
            if (effectiveRecipe && catalog && recipeValidation) {
              const dagRes = await runRecipeDagForItem(
                {
                  jobId: job.id,
                  rootId,
                  relPath: item.relPath,
                  outputSubdir: req.outputSubdir,
                  recipe: effectiveRecipe,
                  validation: recipeValidation,
                  catalog,
                  workspace: this.workspace,
                  engineConfig: this.engineConfig,
                  signal: job.controller.signal,
                  onStep: (stepIndex, stepCount, capabilityId) =>
                    emit({
                      type: "step-start",
                      index,
                      stepIndex,
                      stepCount,
                      capabilityId,
                    }),
                  onStepProgress: (stepIndex, pct, detail) =>
                    emit({
                      type: "step-progress",
                      index,
                      stepIndex,
                      pct,
                      ...(detail ? { detail } : {}),
                    }),
                  onLog: (level, message, stepIndex) =>
                    emit({
                      type: "log",
                      index,
                      stepIndex,
                      level,
                      message,
                      ts: Date.now(),
                    }),
                },
                this.deps,
              );
              mItem.status = "done";
              mItem.durationMs = Date.now() - itemStart;
              mItem.steps = dagRes.steps;
              mItem.outputs = dagRes.outputs;
              emit({
                type: "item-done",
                index,
                outputs: dagRes.outputs.map(
                  ({ name, mime, relPath, size }) => ({
                    name,
                    mime,
                    relPath,
                    size,
                  }),
                ),
              });
            } else {
              const result = await runNativeItem(
                this.workspace,
                this.engineConfig,
                {
                  jobId: job.id,
                  targetType: "template",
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
                  onStepProgress: (stepIndex, pct, detail) =>
                    emit({
                      type: "step-progress",
                      index,
                      stepIndex,
                      pct,
                      ...(detail ? { detail } : {}),
                    }),
                  onLog: (level, message, stepIndex) =>
                    emit({
                      type: "log",
                      index,
                      stepIndex,
                      level,
                      message,
                      ts: Date.now(),
                    }),
                },
                this.deps,
              );
              mItem.status = "done";
              mItem.durationMs = Date.now() - itemStart;
              const primaryIdx = Math.max(
                0,
                result.outputs.findIndex(
                  (o) =>
                    o.name.includes(".translated.") ||
                    o.name.endsWith(".notes.md"),
                ),
              );
              mItem.outputs = result.outputs.map(
                (o, oIdx): JobManifestArtifact => ({
                  name: o.name,
                  relPath: o.relPath ?? "",
                  mime: o.mime,
                  kind:
                    o.mime.startsWith("text/vtt") || o.name.endsWith(".srt")
                      ? "subtitles"
                      : o.mime.startsWith("text/")
                        ? "text"
                        : "file-ref",
                  size: o.size,
                  role: oIdx === primaryIdx ? "review-primary" : "artifact",
                }),
              );
              emit({ type: "item-done", index, outputs: result.outputs });
            }
          } catch (error) {
            const code = codeOf(error);
            mItem.status = "error";
            mItem.durationMs = Date.now() - itemStart;
            mItem.errorCode = code;
            mItem.errorMessage =
              error instanceof Error ? error.message : undefined;
            emit({
              type: "item-error",
              index,
              errorCode: code,
              message: mItem.errorMessage,
            });
            if (code === "cancelled") break;
          }

          await this.persistManifestSafe(job.manifest);
        }
      }

      const cancelled = job.controller.signal.aborted;
      job.status = cancelled ? "cancelled" : "done";
      job.manifest.status = job.status;
      await this.persistManifestSafe(job.manifest);
      emit({ type: "job-done", cancelled });
    } finally {
      this.activeCount--;
      job.listeners.clear();
      resolveDone();
      this.evictFinishedJobs();
      // Start as many queued jobs as free slots allow.
      while (this.activeCount < this.concurrency && this.queue.length > 0) {
        const before = this.activeCount;
        void this.pump();
        if (this.activeCount === before) break;
      }
    }
  }

  get(jobId: string): JobRecord | null {
    return this.jobs.get(jobId) ?? null;
  }

  async getReviewManifest(
    jobId: string,
    rootId = "default",
  ): Promise<JobReviewManifest | null> {
    const inMem = this.jobs.get(jobId);
    if (inMem) return inMem.manifest;
    return readJobManifest(this.workspace, jobId, rootId);
  }

  /** Re-runs a single item inside an existing job (optionally starting from `fromStepId` using saved outputs). */
  async rerunItem(args: {
    jobId: string;
    itemId: string;
    rootId?: string;
    overrideOptions?: Record<string, unknown>;
    fromStepId?: string;
  }): Promise<JobManifestItem> {
    const manifest = await this.getReviewManifest(
      args.jobId,
      args.rootId ?? "default",
    );
    if (!manifest) throw failure("invalid_workflow");
    const item = manifest.items.find((i) => i.itemId === args.itemId);
    if (!item) throw failure("invalid_workflow");

    const mergedOpts = {
      ...(manifest.params ?? {}),
      ...(args.overrideOptions ?? {}),
    };
    const start = Date.now();
    item.status = "running";
    item.errorCode = undefined;
    item.errorMessage = undefined;

    try {
      if (manifest.targetType === "recipe" && manifest.recipeSnapshot) {
        const catalog = await buildHarnessCatalog(
          this.workspace,
          this.engineConfig,
          this.trustStore,
          this.deps,
        );
        const validation = await validateRecipeWithHarness(
          manifest.recipeSnapshot,
          catalog,
          { paramOverrides: mergedOpts },
        );
        if (!validation.ok) {
          throw failure("invalid_workflow");
        }

        // Seed existing step outputs from disk for partial reruns (e.g. edited subtitle -> re-mux).
        const seedStepOutputs: Record<string, AnyValue> = {};
        if (args.fromStepId) {
          for (const out of item.outputs) {
            if (!out.fromStepId) continue;
            const resolved = await this.workspace.resolveRead(
              out.relPath,
              manifest.rootId,
            );
            if (out.kind === "subtitles") {
              const content = await readFile(resolved.absPath, "utf8");
              seedStepOutputs[out.fromStepId] = {
                kind: "subtitles",
                name: out.name,
                format: out.name.toLowerCase().endsWith(".vtt") ? "vtt" : "srt",
                content,
              };
            } else if (out.kind === "text") {
              const content = await readFile(resolved.absPath, "utf8");
              seedStepOutputs[out.fromStepId] = {
                kind: "text",
                name: out.name,
                mime:
                  out.mime === "text/markdown" ? "text/markdown" : "text/plain",
                content,
              };
            } else if (out.kind === "file-ref") {
              seedStepOutputs[out.fromStepId] = {
                kind: "file-ref",
                rootId: manifest.rootId,
                relPath: out.relPath,
                name: out.name,
                mime: out.mime,
                size: out.size,
              };
            }
          }
        }

        const dagRes = await runRecipeDagForItem(
          {
            jobId: manifest.jobId,
            rootId: manifest.rootId,
            relPath: item.inputRelPath,
            outputSubdir: manifest.outputDirRel,
            recipe: manifest.recipeSnapshot,
            validation,
            catalog,
            workspace: this.workspace,
            engineConfig: this.engineConfig,
            signal: new AbortController().signal,
            seedStepOutputs: args.fromStepId ? seedStepOutputs : undefined,
            fromStepId: args.fromStepId,
          },
          this.deps,
        );
        item.status = "done";
        item.durationMs = Date.now() - start;
        item.steps = dagRes.steps;
        item.outputs = dagRes.outputs;
      } else {
        const res = await runNativeItem(
          this.workspace,
          this.engineConfig,
          {
            jobId: manifest.jobId,
            targetType:
              manifest.targetType === "capability" ? "capability" : "template",
            targetId: manifest.targetId,
            rootId: manifest.rootId,
            relPath: item.inputRelPath,
            outputSubdir: manifest.outputDirRel,
            options: mergedOpts,
            signal: new AbortController().signal,
          },
          this.deps,
        );
        item.status = "done";
        item.durationMs = Date.now() - start;
        item.outputs = res.outputs.map(
          (o, oIdx): JobManifestArtifact => ({
            name: o.name,
            relPath: o.relPath ?? "",
            mime: o.mime,
            kind:
              o.mime.startsWith("text/vtt") || o.name.endsWith(".srt")
                ? "subtitles"
                : o.mime.startsWith("text/")
                  ? "text"
                  : "file-ref",
            size: o.size,
            role: oIdx === 0 ? "review-primary" : "artifact",
          }),
        );
      }
      manifest.params = mergedOpts;
      await this.persistManifestSafe(manifest);
      return item;
    } catch (error) {
      item.status = "error";
      item.durationMs = Date.now() - start;
      item.errorCode = codeOf(error);
      item.errorMessage =
        error instanceof Error ? error.message : String(error);
      await this.persistManifestSafe(manifest);
      throw error;
    }
  }

  cancel(jobId: string): boolean {
    const job = this.jobs.get(jobId);
    if (!job) return false;
    job.controller.abort();
    if (job.status === "queued") {
      job.status = "cancelled";
      job.manifest.status = "cancelled";
    }
    return true;
  }

  subscribe(
    jobId: string,
    listener: (ev: JobProgressEvent) => void,
  ): (() => void) | null {
    const job = this.jobs.get(jobId);
    if (!job) return null;
    for (const existing of job.events) {
      listener(existing);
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
