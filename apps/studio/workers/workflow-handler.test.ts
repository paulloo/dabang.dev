// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { codeOf } from "@repo/workflow-core";
import { createWorkflowHandler } from "./workflow-handler";

const fakePixels = (width: number, height: number) => ({
  data: new Uint8ClampedArray(4) as Uint8ClampedArray<ArrayBuffer>,
  width,
  height,
});

const createBase = () => ({
  raster: {
    compose: async (input: { width: number; height: number }) =>
      fakePixels(input.width, input.height),
  },
  codecs: {
    decode: async () => ({ pixels: fakePixels(800, 600), clamped: false }),
    encode: async () => new Uint8Array(10),
  },
});

const plain = {
  id: "p",
  version: 1,
  name: "Plain",
  steps: [
    { capability: "image.decode", options: {} },
    {
      capability: "image.encode",
      options: { format: "png", quality: 1, background: "#ffffff" },
    },
  ],
};

const withCutout = {
  ...plain,
  steps: [
    plain.steps[0],
    { capability: "image.remove-background", options: {} },
    plain.steps[1],
  ],
};

const file = {
  name: "a.jpg",
  mime: "image/jpeg",
  data: new ArrayBuffer(4),
};

function createHandler(loadSegmenter = vi.fn()) {
  return {
    handler: createWorkflowHandler({
      createBase: createBase as never,
      loadSegmenter,
    }),
    loadSegmenter,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("workflow handler", () => {
  it("rejects run before prepare", async () => {
    const { handler } = createHandler();
    await expect(handler.run(file, () => {})).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "invalid_workflow",
    );
  });

  it("prepares and runs a plain workflow without loading the model or hitting the network", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { handler, loadSegmenter } = createHandler();
    expect(await handler.prepare({ workflow: plain, model: null })).toEqual({
      stepCount: 2,
      backend: null,
      fallbackReason: null,
    });

    const steps: number[] = [];
    const result = await handler.run(file, (index) => steps.push(index));
    expect(result).toMatchObject({
      name: "a.png",
      mime: "image/png",
      width: 800,
      height: 600,
    });
    expect(steps).toEqual([0, 1]);
    expect(loadSegmenter).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("requires model bytes when the workflow removes backgrounds", async () => {
    const { handler } = createHandler();
    await expect(
      handler.prepare({ workflow: withCutout, model: null }),
    ).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "model_not_ready",
    );
  });

  it("loads the segmenter once, reuses it across prepares, and runs cutout", async () => {
    const cutout = vi.fn(
      async (pixels: ReturnType<typeof fakePixels>) => pixels,
    );
    const loadSegmenter = vi.fn(async () => ({
      segmenter: { cutout },
      backend: "wasm" as const,
      fallbackReason: null,
    }));
    const { handler } = createHandler(loadSegmenter);
    const model = { bytes: new ArrayBuffer(1), backend: "wasm" as const };

    expect(await handler.prepare({ workflow: withCutout, model })).toEqual({
      stepCount: 3,
      backend: "wasm",
      fallbackReason: null,
    });
    await handler.prepare({ workflow: withCutout, model });
    expect(loadSegmenter).toHaveBeenCalledTimes(1);

    const steps: number[] = [];
    await handler.run(file, (index) => steps.push(index));
    expect(cutout).toHaveBeenCalledTimes(1);
    expect(steps).toEqual([0, 1, 2]);
  });

  it("reports invalid workflows and unknown capabilities", async () => {
    const { handler } = createHandler();
    await expect(
      handler.prepare({ workflow: { nope: true }, model: null }),
    ).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "invalid_workflow",
    );

    await expect(
      handler.prepare({
        workflow: {
          id: "u",
          version: 1,
          name: "Unknown",
          steps: [{ capability: "image.magic", options: {} }],
        },
        model: null,
      }),
    ).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "unknown_capability",
    );
  });

  it("clears prior prepared steps if a subsequent prepare fails", async () => {
    const { handler } = createHandler();
    await handler.prepare({ workflow: plain, model: null });
    await expect(
      handler.prepare({ workflow: { nope: true }, model: null }),
    ).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "invalid_workflow",
    );
    await expect(handler.run(file, () => {})).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "invalid_workflow",
    );
  });

  it("cancel aborts the in-flight file mid-decode", async () => {
    let release!: () => void;
    const slowBase = () => ({
      ...createBase(),
      codecs: {
        ...createBase().codecs,
        decode: () =>
          new Promise<never>((_, reject) => {
            release = () => reject(new DOMException("aborted", "AbortError"));
          }),
      },
    });
    const handler = createWorkflowHandler({
      createBase: slowBase as never,
      loadSegmenter: vi.fn(),
    });
    await handler.prepare({ workflow: plain, model: null });
    const running = handler.run(file, () => {});
    handler.cancel();
    release();
    await expect(running).rejects.toSatisfy((error: unknown) =>
      ["cancelled", "decode_failed"].includes(codeOf(error)),
    );
  });

  it("cancel stops before the next step boundary", async () => {
    let releaseCompose!: () => void;
    const slowCompose = () => ({
      ...createBase(),
      raster: {
        compose: () =>
          new Promise<ReturnType<typeof fakePixels>>((resolve) => {
            releaseCompose = () => resolve(fakePixels(500, 500));
          }),
      },
    });
    const handler = createWorkflowHandler({
      createBase: slowCompose as never,
      loadSegmenter: vi.fn(),
    });
    await handler.prepare({
      workflow: {
        id: "r",
        version: 1,
        name: "Resize",
        steps: [
          { capability: "image.decode", options: {} },
          {
            capability: "image.resize",
            options: { longSide: 500, upscale: false },
          },
          {
            capability: "image.encode",
            options: { format: "png", quality: 1, background: "#ffffff" },
          },
        ],
      },
      model: null,
    });

    const steps: number[] = [];
    const running = handler.run(file, (index) => steps.push(index));
    // Wait until decode finishes and resize's compose is pending.
    await vi.waitFor(() => expect(releaseCompose).toBeTypeOf("function"));
    handler.cancel();
    releaseCompose();

    await expect(running).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "cancelled",
    );
    expect(steps).toEqual([0, 1]);
  });
});
