import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildZip,
  downloadBlob as defaultDownloadBlob,
} from "@repo/image-core";
import type { Backend } from "@repo/model-core";
import { usePluginWorker } from "@repo/plugin-sdk";
import {
  codeOf,
  effectiveWorkflow,
  failure,
  runBatch,
  type FileResult,
  type ItemStatus,
  type WorkflowErrorCode,
  type WorkflowTemplate,
} from "@repo/workflow-core";
import type {
  PreparePayload,
  PrepareResult,
  RunPayload,
} from "../../workers/workflow-handler";
import { dedupeZipEntries, outputFilename, zipName } from "./filenames";

export type RunItem = {
  id: string;
  file: File;
  status: ItemStatus;
  step: number | null;
  stepCount: number;
  result: (FileResult & { filename: string }) | null;
  error: WorkflowErrorCode | null;
};

export type StartOptions = {
  removeBackground: boolean;
  model: { bytes: ArrayBuffer; backend: Backend } | null;
};

export type RunFn = ReturnType<typeof usePluginWorker>["run"];

function createWorker(): Worker {
  return new Worker(
    new URL("../../workers/workflow.worker.ts", import.meta.url),
    { type: "module" },
  );
}

function isWorkflowError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === "AbortError") return true;
  return error instanceof Error && error.message.startsWith("wf:");
}

/**
 * Manages the per-template batch file queue, sequential execution inside the
 * workflow worker, mid-batch cancellation, crash recovery, and ZIP downloads.
 */
export function useWorkflowRun({
  template,
  run: injectedRun,
  downloadBlob: injectedDownloadBlob,
}: {
  template: WorkflowTemplate;
  run?: RunFn;
  downloadBlob?: typeof defaultDownloadBlob;
}) {
  const worker = usePluginWorker(createWorker);
  const run = injectedRun ?? worker.run;
  const saveBlob = injectedDownloadBlob ?? defaultDownloadBlob;

  const [items, setItems] = useState<readonly RunItem[]>([]);
  const [running, setRunning] = useState(false);

  const itemsRef = useRef(items);
  const runningRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const updateItems = useCallback(
    (updater: (current: readonly RunItem[]) => readonly RunItem[]) => {
      const next = updater(itemsRef.current);
      itemsRef.current = next;
      setItems(next);
    },
    [],
  );

  const patch = useCallback(
    (id: string, values: Partial<RunItem>) => {
      updateItems((current) =>
        current.map((item) => (item.id === id ? { ...item, ...values } : item)),
      );
    },
    [updateItems],
  );

  const addFiles = useCallback(
    (files: readonly File[]) => {
      const added = files.map<RunItem>((file) => ({
        id: crypto.randomUUID(),
        file,
        status: "pending",
        step: null,
        stepCount: 0,
        result: null,
        error: null,
      }));
      updateItems((current) => [...current, ...added]);
    },
    [updateItems],
  );

  const process = useCallback(
    async (
      targets: readonly RunItem[],
      options: StartOptions,
    ): Promise<WorkflowErrorCode | null> => {
      if (targets.length === 0 || runningRef.current) return null;

      const controller = new AbortController();
      const batchController = new AbortController();
      const onCancel = () => batchController.abort();
      controller.signal.addEventListener("abort", onCancel, { once: true });

      abortRef.current = controller;
      runningRef.current = true;
      setRunning(true);

      const doneIds = new Set<string>();
      let crashed = false;

      const execute = async (item: RunItem): Promise<FileResult> => {
        const data = await item.file.arrayBuffer();
        if (controller.signal.aborted) throw failure("cancelled");
        try {
          return await run<RunPayload, FileResult>(
            "run",
            { name: item.file.name, mime: item.file.type, data },
            (_progress, message) => {
              if (message === undefined) return;
              const step = Number(message);
              if (!Number.isNaN(step)) patch(item.id, { step });
            },
            [data],
          );
        } catch (error) {
          // A worker crash does not carry `wf:*` or AbortError; halt the batch
          // so remaining files are not dispatched into an unprepared replacement worker.
          if (!controller.signal.aborted && !isWorkflowError(error)) {
            crashed = true;
            batchController.abort();
          }
          throw error;
        }
      };

      try {
        const model = options.removeBackground ? options.model : null;
        const workflow = effectiveWorkflow(template, {
          removeBackground: options.removeBackground,
        });
        const prepared = await run<PreparePayload, PrepareResult>(
          "prepare",
          { workflow, model },
          undefined,
          model ? [model.bytes] : [],
        );

        if (controller.signal.aborted) {
          return "cancelled";
        }

        await runBatch(targets, execute, {
          signal: batchController.signal,
          onItem: ({ index, status, result, error }) => {
            const target = targets[index]!;
            if (status === "done") doneIds.add(target.id);

            // A run rejected after cancel() is a cancellation regardless of worker code.
            const finalStatus =
              controller.signal.aborted && status === "failed"
                ? "cancelled"
                : status;

            patch(target.id, {
              status: finalStatus,
              stepCount: prepared.stepCount,
              step: finalStatus === "running" ? 0 : null,
              error:
                finalStatus === "cancelled" ? "cancelled" : (error ?? null),
              result: result
                ? {
                    ...result,
                    filename: outputFilename(
                      result.name || target.file.name,
                      template.slug,
                      result.mime,
                    ),
                  }
                : null,
            });
          },
        });

        if (crashed) {
          for (const target of targets) {
            if (!doneIds.has(target.id)) {
              patch(target.id, {
                status: "failed",
                error: "internal_error",
                step: null,
              });
            }
          }
          return "internal_error";
        }

        return null;
      } catch (error) {
        const code = controller.signal.aborted ? "cancelled" : codeOf(error);
        for (const target of targets) {
          if (!doneIds.has(target.id)) {
            patch(target.id, {
              status: code === "cancelled" ? "cancelled" : "failed",
              error: code,
              step: null,
            });
          }
        }
        return code;
      } finally {
        controller.signal.removeEventListener("abort", onCancel);
        abortRef.current = null;
        runningRef.current = false;
        setRunning(false);
      }
    },
    [template, run, patch],
  );

  const start = useCallback(
    (options: StartOptions) => {
      const pending = itemsRef.current.filter(
        (item) => item.status === "pending",
      );
      const targets =
        pending.length > 0
          ? pending
          : itemsRef.current.filter(
              (item) =>
                item.status === "failed" && item.error === "internal_error",
            );
      return process(targets, options);
    },
    [process],
  );

  const retry = useCallback(
    (id: string, options: StartOptions) => {
      if (runningRef.current) return Promise.resolve(null);
      const item = itemsRef.current.find((candidate) => candidate.id === id);
      if (!item) return Promise.resolve(null);
      patch(id, { status: "pending", error: null, result: null, step: null });
      return process([{ ...item, status: "pending" }], options);
    },
    [process, patch],
  );

  const cancel = useCallback(async () => {
    if (!abortRef.current) return;
    abortRef.current.abort();
    await run("cancel", null).catch(() => null);
  }, [run]);

  const remove = useCallback(
    (id: string) => {
      updateItems((current) => current.filter((item) => item.id !== id));
    },
    [updateItems],
  );

  const clear = useCallback(() => {
    updateItems(() => []);
  }, [updateItems]);

  const downloadOne = useCallback(
    (id: string) => {
      const result = itemsRef.current.find((item) => item.id === id)?.result;
      if (!result) return;
      saveBlob(
        new Blob([result.bytes], { type: result.mime }),
        result.filename,
      );
    },
    [saveBlob],
  );

  const downloadAll = useCallback(() => {
    const entries = dedupeZipEntries(
      itemsRef.current.flatMap((item) =>
        item.result
          ? [{ filename: item.result.filename, bytes: item.result.bytes }]
          : [],
      ),
    );
    if (entries.length === 0) return;
    saveBlob(buildZip(entries), zipName(template.slug, new Date()));
  }, [saveBlob, template.slug]);

  return {
    items,
    running,
    addFiles,
    remove,
    clear,
    start,
    cancel,
    retry,
    downloadOne,
    downloadAll,
  };
}
