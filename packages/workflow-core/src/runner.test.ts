import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { codeOf, failure } from "./errors";
import { capabilityRegistry } from "./registry";
import { runBatch, runFile, type BatchEvent, type FileResult } from "./runner";
import {
  fakeCodecs,
  fakePixels,
  fakeRaster,
  fakeResources,
} from "./test-support/fakes";
import { validateWorkflow } from "./workflow";

const workflow = {
  id: "t",
  version: 1,
  name: "T",
  steps: [
    { capability: "image.decode", options: {} },
    {
      capability: "image.fit",
      options: {
        aspect: "1:1",
        mode: "contain",
        background: "#ffffff",
        marginPct: 0,
      },
    },
    { capability: "image.resize", options: { longSide: 1000, upscale: false } },
    {
      capability: "image.encode",
      options: { format: "jpeg", quality: 0.9, background: "#ffffff" },
    },
  ],
};

const resolved = (input: unknown = workflow) => {
  const result = validateWorkflow(input, capabilityRegistry);
  if (!result.ok) throw new Error("fixture invalid");
  return result.steps;
};

const file = {
  name: "shoe.png",
  mime: "image/png",
  data: new Uint8Array(8),
};

describe("capabilityRegistry", () => {
  it("registers all 5 capabilities with valid JSON Schemas", () => {
    expect(Array.from(capabilityRegistry.keys())).toEqual([
      "image.decode",
      "image.remove-background",
      "image.fit",
      "image.resize",
      "image.encode",
    ]);
    for (const capability of capabilityRegistry.values()) {
      expect(() => z.toJSONSchema(capability.optionsSchema)).not.toThrow();
    }
  });
});

describe("runFile", () => {
  it("runs every step and reports the final size", async () => {
    const onStep = vi.fn();
    const result = await runFile(
      resolved(),
      file,
      { signal: new AbortController().signal, resources: fakeResources() },
      onStep,
    );
    expect(result).toMatchObject({
      name: "shoe.jpg",
      mime: "image/jpeg",
      width: 1000,
      height: 1000,
      upscaleSkipped: false,
    });
    expect(onStep.mock.calls).toEqual([
      [0, 4],
      [1, 4],
      [2, 4],
      [3, 4],
    ]);
  });

  it("stops before the first step when already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      runFile(resolved(), file, {
        signal: controller.signal,
        resources: fakeResources(),
      }),
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === "cancelled");
  });

  it("stops at the next step boundary when aborted mid-file", async () => {
    const controller = new AbortController();
    const raster = fakeRaster();
    const resources = fakeResources({
      raster,
      codecs: {
        decode: async () => {
          controller.abort();
          return { pixels: fakePixels(100, 100), clamped: false };
        },
        encode: async () => new Uint8Array(4),
      },
    });
    const onStep = vi.fn();
    await expect(
      runFile(
        resolved(),
        file,
        { signal: controller.signal, resources },
        onStep,
      ),
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === "cancelled");
    expect(onStep.mock.calls).toEqual([[0, 4]]);
    expect(raster.calls).toHaveLength(0);
  });

  it("carries upscaleSkipped for small sources", async () => {
    const resources = fakeResources({
      codecs: fakeCodecs({ decodeTo: [300, 300] }),
    });
    const result = await runFile(resolved(), file, {
      signal: new AbortController().signal,
      resources,
    });
    expect(result).toMatchObject({
      width: 300,
      height: 300,
      upscaleSkipped: true,
    });
  });

  it("reports model_not_ready when remove-background runs without a segmenter", async () => {
    const withCutout = {
      ...workflow,
      steps: [
        workflow.steps[0]!,
        { capability: "image.remove-background", options: {} },
        ...workflow.steps.slice(1),
      ],
    };
    await expect(
      runFile(resolved(withCutout), file, {
        signal: new AbortController().signal,
        resources: fakeResources(),
      }),
    ).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "model_not_ready",
    );
  });
});

describe("runBatch", () => {
  const ok = (name: string): FileResult => ({
    name,
    mime: "image/jpeg",
    bytes: new Uint8Array(1),
    width: 1,
    height: 1,
    upscaleSkipped: false,
  });

  it("processes one file at a time sequentially", async () => {
    let active = 0;
    let maxActive = 0;
    const order: string[] = [];
    await runBatch(
      ["a", "b", "c"],
      async (f) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        order.push(`start:${f}`);
        await Promise.resolve();
        order.push(`end:${f}`);
        active -= 1;
        return ok(f);
      },
      { signal: new AbortController().signal, onItem: () => {} },
    );
    expect(maxActive).toBe(1);
    expect(order).toEqual([
      "start:a",
      "end:a",
      "start:b",
      "end:b",
      "start:c",
      "end:c",
    ]);
  });

  it("continues after a failed file", async () => {
    const events: BatchEvent[] = [];
    await runBatch(
      ["a", "b", "c"],
      async (f) => {
        if (f === "b") throw failure("decode_failed");
        return ok(f);
      },
      {
        signal: new AbortController().signal,
        onItem: (e) => events.push(e),
      },
    );
    expect(events.map((e) => [e.index, e.status, e.error])).toEqual([
      [0, "running", undefined],
      [0, "done", undefined],
      [1, "running", undefined],
      [1, "failed", "decode_failed"],
      [2, "running", undefined],
      [2, "done", undefined],
    ]);
  });

  it("marks the running file cancelled, preserves finished items, and leaves later files untouched", async () => {
    const controller = new AbortController();
    const events: BatchEvent[] = [];
    await runBatch(
      ["a", "b", "c"],
      async (f) => {
        if (f === "b") {
          controller.abort();
          throw failure("cancelled");
        }
        return ok(f);
      },
      { signal: controller.signal, onItem: (e) => events.push(e) },
    );
    expect(
      events
        .filter((e) => e.status !== "running")
        .map((e) => [e.index, e.status, e.result?.name]),
    ).toEqual([
      [0, "done", "a"],
      [1, "cancelled", undefined],
    ]);
    expect(events.some((e) => e.index === 2)).toBe(false);
  });
});
