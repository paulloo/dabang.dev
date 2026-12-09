// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  findTemplate,
  type FileResult,
  type Workflow,
} from "@repo/workflow-core";
import { useWorkflowRun, type RunFn } from "./use-workflow-run";

function zipEntryNames(bytes: Uint8Array): string[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const names: string[] = [];
  let offset = 0;
  while (
    offset + 30 <= bytes.byteLength &&
    view.getUint32(offset, true) === 0x04034b50
  ) {
    const compressedSize = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    names.push(
      decoder.decode(bytes.subarray(nameStart, nameStart + nameLength)),
    );
    offset = nameStart + nameLength + extraLength + compressedSize;
  }
  return names;
}

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const amazon = findTemplate("amazon-main")!;

function makeFile(name: string, bytes = [1, 2, 3]): File {
  return new File([new Uint8Array(bytes)], name, { type: "image/jpeg" });
}

function fakeResult(
  name: string,
  overrides: Partial<FileResult> = {},
): FileResult {
  return {
    name: name.replace(/\.[^.]+$/, ".jpg"),
    mime: "image/jpeg",
    bytes: new Uint8Array([9, 8, 7]),
    width: 2000,
    height: 2000,
    upscaleSkipped: false,
    ...overrides,
  };
}

type RunHook = ReturnType<typeof useWorkflowRun>;

const roots: Root[] = [];

afterEach(async () => {
  await act(async () => {
    roots.splice(0).forEach((root) => root.unmount());
  });
});

function Probe({
  run,
  downloadBlob,
  sink,
}: {
  run: RunFn;
  downloadBlob?: (blob: Blob, filename: string) => void;
  sink: { current: RunHook | null };
}) {
  sink.current = useWorkflowRun({
    template: amazon,
    run,
    downloadBlob,
  });
  return null;
}

async function mountRun(
  run: RunFn,
  downloadBlob?: (blob: Blob, filename: string) => void,
) {
  const sink: { current: RunHook | null } = { current: null };
  const host = document.createElement("div");
  const root = createRoot(host);
  roots.push(root);
  await act(async () => {
    root.render(<Probe run={run} downloadBlob={downloadBlob} sink={sink} />);
  });
  return () => sink.current!;
}

describe("useWorkflowRun", () => {
  it("processes a batch sequentially, tracks step progress, and downloads ZIP with deduplicated filenames", async () => {
    let releaseFirst!: () => void;
    const run = vi.fn(async (type: string, payload: unknown, onProgress) => {
      if (type === "prepare") {
        return { stepCount: 4, backend: null, fallbackReason: null };
      }
      if (type === "run") {
        const name = (payload as { name: string }).name;
        onProgress?.(0.5, "2");
        if (name === "shoe.png" && !releaseFirst) {
          await new Promise<void>((resolve) => {
            releaseFirst = resolve;
          });
        }
        return fakeResult(name);
      }
      return null;
    }) as unknown as RunFn;

    const downloads: { blob: Blob; filename: string }[] = [];
    const hook = await mountRun(run, (blob, filename) =>
      downloads.push({ blob, filename }),
    );

    await act(async () => {
      hook().addFiles([
        makeFile("shoe.png"),
        makeFile("shoe.png"),
        makeFile("bag.jpg"),
      ]);
    });

    let batch!: Promise<unknown>;
    await act(async () => {
      batch = hook().start({ removeBackground: false, model: null });
    });

    await vi.waitFor(() => expect(releaseFirst).toBeTypeOf("function"));
    expect(hook().running).toBe(true);
    expect(hook().items[0]).toMatchObject({
      status: "running",
      step: 2,
      stepCount: 4,
    });

    await act(async () => {
      releaseFirst();
      await batch;
    });

    expect(hook().running).toBe(false);
    expect(hook().items.every((item) => item.status === "done")).toBe(true);
    expect(hook().items.every((item) => item.step === null)).toBe(true);
    expect(hook().items.map((item) => item.result?.filename)).toEqual([
      "shoe-amazon.jpg",
      "shoe-amazon.jpg",
      "bag-amazon.jpg",
    ]);

    hook().downloadOne(hook().items[0]!.id);
    expect(downloads[0]?.filename).toBe("shoe-amazon.jpg");

    hook().downloadAll();
    expect(downloads).toHaveLength(2);
    expect(downloads[1]?.filename).toMatch(/^amazon-\d{8}-\d{4}\.zip$/);

    expect(downloads[1]?.blob.type).toBe("application/zip");
    const entryNames = zipEntryNames(
      new Uint8Array(await downloads[1]!.blob.arrayBuffer()),
    );
    expect(entryNames.sort()).toEqual([
      "bag-amazon.jpg",
      "shoe-amazon-2.jpg",
      "shoe-amazon.jpg",
    ]);
  });

  it("isolates a per-file failure and retries only that item", async () => {
    let failBad = true;
    const run = vi.fn(async (type: string, payload: unknown) => {
      if (type === "prepare") {
        return { stepCount: 4, backend: null, fallbackReason: null };
      }
      if (type === "run") {
        const name = (payload as { name: string }).name;
        if (name === "bad.jpg" && failBad) {
          throw new Error("wf:decode_failed");
        }
        return fakeResult(name);
      }
      return null;
    }) as unknown as RunFn;

    const hook = await mountRun(run);
    await act(async () => {
      hook().addFiles([
        makeFile("ok1.jpg"),
        makeFile("bad.jpg"),
        makeFile("ok2.jpg"),
      ]);
    });

    await act(async () => {
      const code = await hook().start({ removeBackground: false, model: null });
      expect(code).toBeNull();
    });

    expect(hook().items.map((item) => [item.status, item.error])).toEqual([
      ["done", null],
      ["failed", "decode_failed"],
      ["done", null],
    ]);

    failBad = false;
    const badId = hook().items[1]!.id;
    await act(async () => {
      await hook().retry(badId, { removeBackground: false, model: null });
    });

    expect(hook().items.map((item) => item.status)).toEqual([
      "done",
      "done",
      "done",
    ]);
  });

  it("cancels mid-file, preserves completed results, leaves remaining pending, and resumes on next start", async () => {
    let releaseSecond!: () => void;
    const run = vi.fn(async (type: string, payload: unknown) => {
      if (type === "prepare") {
        return { stepCount: 4, backend: null, fallbackReason: null };
      }
      if (type === "run") {
        const name = (payload as { name: string }).name;
        if (name === "second.jpg") {
          return new Promise<FileResult>((_resolve, reject) => {
            releaseSecond = () => reject(new Error("wf:cancelled"));
          });
        }
        return fakeResult(name);
      }
      return null;
    }) as unknown as RunFn;

    const hook = await mountRun(run);
    await act(async () => {
      hook().addFiles([
        makeFile("first.jpg"),
        makeFile("second.jpg"),
        makeFile("third.jpg"),
      ]);
    });

    let runningBatch!: Promise<unknown>;
    await act(async () => {
      runningBatch = hook().start({ removeBackground: false, model: null });
    });

    await vi.waitFor(() => expect(releaseSecond).toBeTypeOf("function"));

    await act(async () => {
      const cancelling = hook().cancel();
      releaseSecond();
      await cancelling;
      await runningBatch;
    });

    expect(hook().running).toBe(false);
    expect(hook().items.map((item) => [item.status, item.error])).toEqual([
      ["done", null],
      ["cancelled", "cancelled"],
      ["pending", null],
    ]);

    // A second start only processes the remaining pending item.
    await act(async () => {
      await hook().start({ removeBackground: false, model: null });
    });

    expect(hook().items.map((item) => item.status)).toEqual([
      "done",
      "cancelled",
      "done",
    ]);
    const runPayloads = (run as unknown as ReturnType<typeof vi.fn>).mock.calls
      .filter(([type]) => type === "run")
      .map(([, payload]) => (payload as { name: string }).name);
    expect(runPayloads).toEqual(["first.jpg", "second.jpg", "third.jpg"]);
  });

  it("marks all pending items failed when prepare rejects with model_not_ready", async () => {
    const run = vi.fn(async (type: string) => {
      if (type === "prepare") {
        throw new Error("wf:model_not_ready");
      }
      return null;
    }) as unknown as RunFn;

    const hook = await mountRun(run);
    await act(async () => {
      hook().addFiles([makeFile("a.jpg"), makeFile("b.jpg")]);
    });

    let code: unknown;
    await act(async () => {
      code = await hook().start({ removeBackground: true, model: null });
    });

    expect(code).toBe("model_not_ready");
    expect(hook().running).toBe(false);
    expect(hook().items.map((item) => [item.status, item.error])).toEqual([
      ["failed", "model_not_ready"],
      ["failed", "model_not_ready"],
    ]);
  });

  it("recovers from a worker crash mid-batch by marking unfinished items internal_error and allowing re-run", async () => {
    let shouldCrash = true;
    const run = vi.fn(async (type: string, payload: unknown) => {
      if (type === "prepare") {
        return { stepCount: 4, backend: null, fallbackReason: null };
      }
      if (type === "run") {
        const name = (payload as { name: string }).name;
        if (shouldCrash && name === "b.jpg") {
          throw new Error("Worker terminated before request completed");
        }
        return fakeResult(name);
      }
      return null;
    }) as unknown as RunFn;

    const hook = await mountRun(run);
    await act(async () => {
      hook().addFiles([
        makeFile("a.jpg"),
        makeFile("b.jpg"),
        makeFile("c.jpg"),
      ]);
    });

    let code: unknown;
    await act(async () => {
      code = await hook().start({ removeBackground: false, model: null });
    });

    expect(code).toBe("internal_error");
    expect(hook().running).toBe(false);
    expect(hook().items.map((item) => [item.status, item.error])).toEqual([
      ["done", null],
      ["failed", "internal_error"],
      ["failed", "internal_error"],
    ]);

    // Worker should not have been called for c.jpg after the crash on b.jpg.
    const firstAttemptFiles = (
      run as unknown as ReturnType<typeof vi.fn>
    ).mock.calls
      .filter(([type]) => type === "run")
      .map(([, payload]) => (payload as { name: string }).name);
    expect(firstAttemptFiles).toEqual(["a.jpg", "b.jpg"]);

    // Re-running after recovery succeeds cleanly.
    shouldCrash = false;
    await act(async () => {
      const nextCode = await hook().start({
        removeBackground: false,
        model: null,
      });
      expect(nextCode).toBeNull();
    });

    expect(hook().items.map((item) => item.status)).toEqual([
      "done",
      "done",
      "done",
    ]);
  });

  it("posts the effective workflow with remove-background and transfers model bytes", async () => {
    const run = vi.fn(async (type: string, payload: unknown) => {
      if (type === "prepare") {
        return { stepCount: 5, backend: "webgpu", fallbackReason: null };
      }
      return fakeResult((payload as { name: string }).name);
    }) as unknown as RunFn;

    const hook = await mountRun(run);
    await act(async () => {
      hook().addFiles([makeFile("product.jpg")]);
    });

    const modelBytes = new ArrayBuffer(32);
    await act(async () => {
      await hook().start({
        removeBackground: true,
        model: { bytes: modelBytes, backend: "webgpu" },
      });
    });

    const prepareCall = (
      run as unknown as ReturnType<typeof vi.fn>
    ).mock.calls.find(([type]) => type === "prepare");
    const preparePayload = prepareCall?.[1] as {
      workflow: Workflow;
      model: { bytes: ArrayBuffer; backend: string } | null;
    };
    const transfer = prepareCall?.[3] as Transferable[];

    expect(preparePayload.workflow.steps.map((s) => s.capability)).toEqual([
      "image.decode",
      "image.remove-background",
      "image.fit",
      "image.resize",
      "image.encode",
    ]);
    expect(transfer).toEqual([modelBytes]);
  });

  it("supports removing individual items and clearing the queue", async () => {
    const run = vi.fn() as unknown as RunFn;
    const hook = await mountRun(run);

    await act(async () => {
      hook().addFiles([makeFile("a.jpg"), makeFile("b.jpg")]);
    });
    expect(hook().items).toHaveLength(2);

    await act(async () => {
      hook().remove(hook().items[0]!.id);
    });
    expect(hook().items).toHaveLength(1);
    expect(hook().items[0]?.file.name).toBe("b.jpg");

    await act(async () => {
      hook().clear();
    });
    expect(hook().items).toEqual([]);
  });

  it("treats any rejection after cancel() as cancelled and preserves remaining pending items", async () => {
    let rejectInFlight!: (reason: Error) => void;
    const run = vi.fn(async (type: string, payload: unknown) => {
      if (type === "prepare") {
        return { stepCount: 4, backend: null, fallbackReason: null };
      }
      if (type === "run") {
        const name = (payload as { name: string }).name;
        if (name === "b.jpg") {
          return new Promise<FileResult>((_resolve, reject) => {
            rejectInFlight = reject;
          });
        }
        return fakeResult(name);
      }
      return null;
    }) as unknown as RunFn;

    const hook = await mountRun(run);
    await act(async () => {
      hook().addFiles([
        makeFile("a.jpg"),
        makeFile("b.jpg"),
        makeFile("c.jpg"),
      ]);
    });

    let batch!: Promise<unknown>;
    await act(async () => {
      batch = hook().start({ removeBackground: false, model: null });
    });

    await vi.waitFor(() => expect(rejectInFlight).toBeTypeOf("function"));

    await act(async () => {
      const cancelling = hook().cancel();
      // Even if the worker throws decode_failed while aborting, cancel wins.
      rejectInFlight(new Error("wf:decode_failed"));
      await cancelling;
      await batch;
    });

    expect(hook().items.map((item) => [item.status, item.error])).toEqual([
      ["done", null],
      ["cancelled", "cancelled"],
      ["pending", null],
    ]);
  });
});
