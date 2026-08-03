import { useEffect, useRef } from "react";
import type { PluginWorkerRequest, PluginWorkerResponse } from "./worker-protocol";

type ProgressHandler = (progress: number, message?: string) => void;

export function usePluginWorker(createWorker: () => Worker) {
  const workerRef = useRef<Worker | null>(null);
  const pendingRejectsRef = useRef(new Map<string, (reason: unknown) => void>());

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

  function ensureWorker(): Worker {
    if (!workerRef.current) {
      workerRef.current = createWorker();
    }
    return workerRef.current;
  }

  function run<TPayload, TResult>(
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
  }

  return { run };
}
