import { beforeEach, describe, expect, it, vi } from "vitest";
import { BG_ERRORS } from "./errors";

const ortMock = vi.hoisted(() => {
  const create = vi.fn();
  const env = { wasm: { proxy: true, wasmPaths: undefined as unknown } };
  class Tensor {
    type: string;
    data: Float32Array;
    dims: number[];
    constructor(type: string, data: Float32Array, dims: number[]) {
      this.type = type;
      this.data = data;
      this.dims = dims;
    }
  }
  return { create, env, Tensor };
});

vi.mock("onnxruntime-web/webgpu", () => ({
  env: ortMock.env,
  InferenceSession: { create: ortMock.create },
  Tensor: ortMock.Tensor,
}));

import { createSegmentSession } from "./session";

function makeOrtSession(
  outputData: unknown = new Float32Array(1024 * 1024),
  release = vi.fn(async () => undefined),
) {
  const run = vi.fn<
    (feeds: Record<string, unknown>) => Promise<{ output: { data: unknown } }>
  >(async () => ({
    output: { data: outputData },
  }));
  return {
    inputNames: ["input"],
    outputNames: ["output"],
    run,
    release,
  };
}

describe("createSegmentSession", () => {
  beforeEach(() => {
    ortMock.create.mockReset();
    ortMock.env.wasm.proxy = true;
    ortMock.env.wasm.wasmPaths = undefined;
  });

  it("configures runtime and creates a session for the requested backend", async () => {
    const fakeOrt = makeOrtSession();
    ortMock.create.mockResolvedValueOnce(fakeOrt);

    const session = await createSegmentSession(new ArrayBuffer(8), "wasm");

    expect(ortMock.env.wasm.proxy).toBe(false);
    expect(ortMock.env.wasm.wasmPaths).toEqual({
      mjs: expect.any(String),
      wasm: expect.any(String),
    });
    expect(ortMock.create).toHaveBeenCalledWith(expect.any(Uint8Array), {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    });
    expect(session.backend).toBe("wasm");
    expect(session.fallbackReason).toBeNull();
  });

  it("falls back from webgpu to wasm and preserves fallbackReason", async () => {
    const fakeOrt = makeOrtSession();
    ortMock.create
      .mockRejectedValueOnce(new Error("WebGPU adapter init failed"))
      .mockResolvedValueOnce(fakeOrt);

    const session = await createSegmentSession(new ArrayBuffer(8), "webgpu");

    expect(ortMock.create).toHaveBeenNthCalledWith(1, expect.any(Uint8Array), {
      executionProviders: ["webgpu"],
      graphOptimizationLevel: "all",
    });
    expect(ortMock.create).toHaveBeenNthCalledWith(2, expect.any(Uint8Array), {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    });
    expect(session.backend).toBe("wasm");
    expect(session.fallbackReason).toBe("WebGPU adapter init failed");
  });

  it("propagates wasm initialization failures without fallback", async () => {
    ortMock.create.mockRejectedValueOnce(new Error("corrupt model"));

    await expect(
      createSegmentSession(new ArrayBuffer(8), "wasm"),
    ).rejects.toThrow("corrupt model");
    expect(ortMock.create).toHaveBeenCalledTimes(1);
  });

  it("runs NCHW inference and copies output Float32Array", async () => {
    const raw = new Float32Array(1024 * 1024);
    raw[0] = 0.75;
    const fakeOrt = makeOrtSession(raw);
    ortMock.create.mockResolvedValueOnce(fakeOrt);

    const session = await createSegmentSession(new ArrayBuffer(8), "wasm");
    const rgba = new Uint8ClampedArray([255, 0, 0, 255]);
    const result = await session.infer(rgba, 1, 1);

    expect(fakeOrt.run).toHaveBeenCalledTimes(1);
    const runArg = fakeOrt.run.mock.calls[0]?.[0] as {
      input: { type: string; dims: number[]; data: Float32Array };
    };
    expect(runArg.input.type).toBe("float32");
    expect(runArg.input.dims).toEqual([1, 3, 1024, 1024]);
    expect(runArg.input.data.length).toBe(3 * 1024 * 1024);
    expect(result.size).toBe(1024);
    expect(result.output).toBeInstanceOf(Float32Array);
    expect(result.output).not.toBe(raw);
    expect(result.output[0]).toBe(0.75);
  });

  it("throws maskFormat when model output is not Float32Array", async () => {
    const fakeOrt = makeOrtSession(new Uint8Array(4));
    ortMock.create.mockResolvedValueOnce(fakeOrt);

    const session = await createSegmentSession(new ArrayBuffer(8), "wasm");

    await expect(
      session.infer(new Uint8ClampedArray([0, 0, 0, 255]), 1, 1),
    ).rejects.toThrow(BG_ERRORS.maskFormat);
  });

  it("releases underlying session idempotently and rejects infer afterwards", async () => {
    const release = vi.fn(async () => undefined);
    const fakeOrt = makeOrtSession(new Float32Array(1024 * 1024), release);
    ortMock.create.mockResolvedValueOnce(fakeOrt);

    const session = await createSegmentSession(new ArrayBuffer(8), "wasm");
    await session.release();
    await session.release();

    expect(release).toHaveBeenCalledTimes(1);
    await expect(
      session.infer(new Uint8ClampedArray([0, 0, 0, 255]), 1, 1),
    ).rejects.toThrow(BG_ERRORS.notLoaded);
  });
});
