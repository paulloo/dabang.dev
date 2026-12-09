// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ISNET_ASSET } from "@repo/segment-core";
import { codeOf } from "@repo/workflow-core";
import { useWorkflowModel, type WorkflowModelDeps } from "./use-workflow-model";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type ModelHook = ReturnType<typeof useWorkflowModel>;

const roots: Root[] = [];

afterEach(async () => {
  await act(async () => {
    roots.splice(0).forEach((root) => root.unmount());
  });
});

function Probe({
  deps,
  sink,
}: {
  deps: Partial<WorkflowModelDeps>;
  sink: { current: ModelHook | null };
}) {
  sink.current = useWorkflowModel(deps);
  return null;
}

async function mountModel(deps: Partial<WorkflowModelDeps>) {
  const sink: { current: ModelHook | null } = { current: null };
  const host = document.createElement("div");
  const root = createRoot(host);
  roots.push(root);
  await act(async () => {
    root.render(<Probe deps={deps} sink={sink} />);
  });
  return () => sink.current!;
}

describe("useWorkflowModel", () => {
  it("marks status ready when cached without calling fetchModel", async () => {
    const fetchModel = vi.fn();
    const model = await mountModel({
      detectBackend: vi.fn(async () => ({
        ok: true as const,
        backend: "webgpu" as const,
        note: null,
      })),
      getCacheStatus: vi.fn(async () => "cached" as const),
      fetchModel,
    });

    await act(async () => {
      await model().setEnabled(true);
    });

    expect(model().enabled).toBe(true);
    expect(model().status).toBe("ready");
    expect(model().canStart).toBe(true);
    expect(model().sizeBytes).toBe(ISNET_ASSET.sizeBytes);
    expect(model().sizeMb).toBe(176);
    expect(fetchModel).not.toHaveBeenCalled();
  });

  it("prompts consent with model size when uncached and blocks silent start", async () => {
    const fetchModel = vi.fn();
    const model = await mountModel({
      detectBackend: vi.fn(async () => ({
        ok: true as const,
        backend: "wasm" as const,
        note: null,
      })),
      getCacheStatus: vi.fn(async () => "missing" as const),
      fetchModel,
    });

    await act(async () => {
      await model().setEnabled(true);
    });

    expect(model().enabled).toBe(true);
    expect(model().status).toBe("needs-consent");
    expect(model().canStart).toBe(false);
    expect(model().sizeMb).toBe(176);
    expect(fetchModel).not.toHaveBeenCalled();

    await expect(model().load()).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "model_not_ready",
    );
    expect(fetchModel).not.toHaveBeenCalled();
  });

  it("handles consent decline cleanly by turning the toggle off", async () => {
    const fetchModel = vi.fn();
    const model = await mountModel({
      detectBackend: vi.fn(async () => ({
        ok: true as const,
        backend: "wasm" as const,
        note: null,
      })),
      getCacheStatus: vi.fn(async () => "missing" as const),
      fetchModel,
    });

    await act(async () => {
      await model().setEnabled(true);
    });
    expect(model().status).toBe("needs-consent");
    expect(model().canStart).toBe(false);

    await act(async () => {
      model().decline();
    });

    expect(model().enabled).toBe(false);
    expect(model().status).toBe("idle");
    expect(model().canStart).toBe(true);
    expect(fetchModel).not.toHaveBeenCalled();
  });

  it("marks unsupported and turns toggle off when device cannot run inference", async () => {
    const model = await mountModel({
      detectBackend: vi.fn(async () => ({
        ok: false as const,
        reason: "No WebAssembly",
      })),
      getCacheStatus: vi.fn(async () => "missing" as const),
      fetchModel: vi.fn(),
    });

    await act(async () => {
      await model().setEnabled(true);
    });

    expect(model().status).toBe("unsupported");
    expect(model().enabled).toBe(false);
    expect(model().canStart).toBe(true);
  });

  it("reports download progress, reaches ready, and loads cached bytes", async () => {
    const modelBytes = new ArrayBuffer(16);
    let resolveDownload!: (bytes: ArrayBuffer) => void;
    const fetchModel = vi.fn(
      (
        _asset: unknown,
        onProgress: (received: number, total: number | null) => void,
      ) => {
        if (fetchModel.mock.calls.length === 1) {
          onProgress(50, 100);
          return new Promise<ArrayBuffer>((resolve) => {
            resolveDownload = resolve;
          });
        }
        return Promise.resolve(modelBytes);
      },
    );

    const model = await mountModel({
      detectBackend: vi.fn(async () => ({
        ok: true as const,
        backend: "webgpu" as const,
        note: null,
      })),
      getCacheStatus: vi.fn(async () => "missing" as const),
      fetchModel,
    });

    await act(async () => {
      await model().setEnabled(true);
    });

    let downloading!: Promise<boolean>;
    await act(async () => {
      downloading = model().download();
    });
    expect(model().status).toBe("downloading");
    expect(model().progress).toEqual({ received: 50, total: 100 });
    expect(model().canStart).toBe(false);

    await act(async () => {
      resolveDownload(modelBytes);
      await downloading;
    });

    expect(model().status).toBe("ready");
    expect(model().canStart).toBe(true);
    const loaded = await model().load();
    expect(loaded).toEqual({ bytes: modelBytes, backend: "webgpu" });
  });

  it("returns to needs-consent when download is cancelled", async () => {
    const fetchModel = vi.fn(
      (
        _asset: unknown,
        _onProgress: unknown,
        options?: { signal?: AbortSignal },
      ) =>
        new Promise<ArrayBuffer>((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );

    const model = await mountModel({
      detectBackend: vi.fn(async () => ({
        ok: true as const,
        backend: "wasm" as const,
        note: null,
      })),
      getCacheStatus: vi.fn(async () => "missing" as const),
      fetchModel,
    });

    await act(async () => {
      await model().setEnabled(true);
    });

    let downloading!: Promise<boolean>;
    await act(async () => {
      downloading = model().download();
    });
    expect(model().status).toBe("downloading");

    await act(async () => {
      model().cancel();
      await downloading;
    });

    expect(model().status).toBe("needs-consent");
  });

  it("sets error and switches toggle off when download fails", async () => {
    const model = await mountModel({
      detectBackend: vi.fn(async () => ({
        ok: true as const,
        backend: "wasm" as const,
        note: null,
      })),
      getCacheStatus: vi.fn(async () => "missing" as const),
      fetchModel: vi.fn(async () => {
        throw new Error("Network offline");
      }),
    });

    await act(async () => {
      await model().setEnabled(true);
    });
    await act(async () => {
      await model().download();
    });

    expect(model().status).toBe("error");
    expect(model().enabled).toBe(false);
    expect(model().error).toBe("Network offline");
    expect(model().canStart).toBe(true);
  });
});
