// @vitest-environment happy-dom
//
// Explicit per-file override: this package's vite.config.ts already sets
// environment: "happy-dom", but the repo-root vitest.workspace.ts config
// (used by the root `vitest`/`bun test` scripts) doesn't reliably propagate
// each project's own environment setting, so pin it here too — this is the
// only test file in the package that touches real DOM APIs (document, react-dom).
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { usePluginWorker } from "./use-plugin-worker";
import type { PluginWorkerRequest, PluginWorkerResponse } from "./worker-protocol";

// React's act() checks this flag before allowing synchronous flushing in a
// non-browser test environment; happy-dom doesn't set it automatically.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Minimal stand-in for the real Worker: captures the message listener the hook
// registers and lets the test emit a response, or simulate "never responds".
class FakeWorker {
  private listeners = new Set<(event: MessageEvent<PluginWorkerResponse>) => void>();
  lastRequest: PluginWorkerRequest | null = null;
  lastTransfer: readonly Transferable[] | undefined;
  terminated = false;

  addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
    if (type === "message") {
      this.listeners.add(listener as (event: MessageEvent<PluginWorkerResponse>) => void);
    }
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
    if (type === "message") {
      this.listeners.delete(listener as (event: MessageEvent<PluginWorkerResponse>) => void);
    }
  }

  postMessage(message: PluginWorkerRequest, options?: StructuredSerializeOptions) {
    this.lastRequest = message;
    this.lastTransfer = options?.transfer;
  }

  terminate() {
    this.terminated = true;
  }

  emit(response: PluginWorkerResponse) {
    for (const listener of this.listeners) {
      listener({ data: response } as MessageEvent<PluginWorkerResponse>);
    }
  }
}

type RunFn = ReturnType<typeof usePluginWorker>["run"];

let container: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  if (root && container) {
    act(() => root?.unmount());
  }
  container?.remove();
  container = null;
  root = null;
});

function mountHook(worker: FakeWorker): { run: RunFn } {
  const captured: { run: RunFn | null } = { run: null };

  function Harness() {
    const { run } = usePluginWorker(() => worker as unknown as Worker);
    captured.run = run;
    return null;
  }

  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(<Harness />);
  });

  if (!captured.run) throw new Error("Harness failed to capture run()");
  return { run: captured.run };
}

function unmount() {
  act(() => {
    root?.unmount();
  });
  root = null;
}

describe("usePluginWorker", () => {
  it("resolves normally when a done response arrives before unmount", async () => {
    const worker = new FakeWorker();
    const { run } = mountHook(worker);

    const buffer = new ArrayBuffer(1);
    const pending = run<{ value: number }, { doubled: number }>(
      "double",
      { value: 21 },
      undefined,
      [buffer],
    );
    const requestId = worker.lastRequest?.requestId;
    expect(requestId).toBeTruthy();
    expect(worker.lastTransfer).toEqual([buffer]);

    act(() => {
      worker.emit({ requestId: requestId as string, status: "done", result: { doubled: 42 } });
    });

    await expect(pending).resolves.toEqual({ doubled: 42 });

    unmount();
    expect(worker.terminated).toBe(true);
  });

  it("rejects in-flight run() calls when unmounted before the worker responds", async () => {
    const worker = new FakeWorker();
    const { run } = mountHook(worker);

    const pending = run<{ value: number }, { doubled: number }>("double", { value: 21 });

    unmount();

    await expect(pending).rejects.toThrow("Worker terminated before request completed");
    expect(worker.terminated).toBe(true);
  });
});
