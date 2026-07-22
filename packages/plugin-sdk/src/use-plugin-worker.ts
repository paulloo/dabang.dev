import { useEffect, useRef } from "react";
import type { PluginWorkerRequest, PluginWorkerResponse } from "./worker-protocol";

type ProgressHandler = (progress: number, message?: string) => void;

export function usePluginWorker(createWorker: () => Worker) {
  const workerRef = useRef<Worker | null>(null);

  useEffect(() => {
    return () => {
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
        if (message.status === "done") {
          resolve(message.result);
        } else {
          reject(new Error(message.message));
        }
      }
      worker.addEventListener("message", handleMessage);
      const request: PluginWorkerRequest<TPayload> = { requestId, type, payload };
      worker.postMessage(request);
    });
  }

  return { run };
}
