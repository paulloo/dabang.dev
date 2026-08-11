import { useCallback, useEffect, useRef } from "react";
import type { PluginWorkerRequest, PluginWorkerResponse } from "./worker-protocol";

type ProgressHandler = (progress: number, message?: string) => void;

export function usePluginWorker(createWorker: () => Worker) {
  const workerRef = useRef<Worker | null>(null);
  const pendingRejectsRef = useRef(new Map<string, (reason: unknown) => void>());

  /*
   * `run` must keep a stable identity across renders.
   *
   * Callers put it in effect dependency arrays, and an effect that both depends
   * on `run` and sets state creates an infinite loop: set state -> re-render ->
   * new `run` -> effect re-runs -> set state. Anything that request generation
   * guards against staleness then discards its own results forever.
   *
   * So the factory lives in a ref: always current, never a dependency.
   */
  const createWorkerRef = useRef(createWorker);
  createWorkerRef.current = createWorker;

  useEffect(() => {
    const pendingRejects = pendingRejectsRef.current;
    return () => {
      // Any caller still awaiting run() at unmount would otherwise hang forever:
      // the worker is about to be terminated, so no "done"/"error" message will
      // ever arrive to resolve/reject their promise. Reject them explicitly first.
      for (const reject of pendingRejects.values()) {
        reject(new Error("Worker terminated before request completed"));
      }
      pendingRejects.clear();
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  const failPending = useCallback((message: string): void => {
    for (const reject of pendingRejectsRef.current.values()) {
      reject(new Error(message));
    }
    pendingRejectsRef.current.clear();
  }, []);

  const ensureWorker = useCallback((): Worker => {
    if (workerRef.current) return workerRef.current;

    const worker = createWorkerRef.current();

    // A worker that throws while evaluating its module never sends a reply, so
    // without this every pending run() would stay unsettled forever and the UI
    // would sit on a spinner with no error. The usual cause is the worker
    // reaching a DOM-only module: Vite's dev-mode React Refresh preamble
    // dereferences `window`, which does not exist in a worker.
    worker.addEventListener("error", (event) => {
      failPending(event.message || "Worker failed to start");
      // The worker is unusable; drop it so the next call builds a fresh one
      // rather than posting into a dead port.
      worker.terminate();
      if (workerRef.current === worker) workerRef.current = null;
    });

    worker.addEventListener("messageerror", () => {
      failPending("Worker sent a message that could not be deserialized");
    });

    workerRef.current = worker;
    return worker;
  }, [failPending]);

  const run = useCallback(function run<TPayload, TResult>(
    type: string,
    payload: TPayload,
    onProgress?: ProgressHandler,
    transfer?: Transferable[],
  ): Promise<TResult> {
    const worker = ensureWorker();
    const requestId = crypto.randomUUID();

    return new Promise<TResult>((resolve, reject) => {
      function handleMessage(event: MessageEvent<PluginWorkerResponse<TResult>>) {
        const message = event.data;
        if (message.requestId !== requestId) return;
        if (message.status === "progress") {
          onProgress?.(message.progress, message.message);
          return;
        }
        worker.removeEventListener("message", handleMessage);
        pendingRejectsRef.current.delete(requestId);
        if (message.status === "done") {
          resolve(message.result);
        } else {
          reject(new Error(message.message));
        }
      }
      pendingRejectsRef.current.set(requestId, reject);
      worker.addEventListener("message", handleMessage);
      const request: PluginWorkerRequest<TPayload> = { requestId, type, payload };
      worker.postMessage(request, { transfer });
    });
  }, [ensureWorker]);

  return { run };
}
