import { describe, expect, it } from "vitest";
import {
  detectJspi,
  resolveWasmPaths,
  type ArtifactSet,
} from "./runtime-paths";

const artifacts: ArtifactSet = {
  base: { mjs: "base.mjs", wasm: "base.wasm" },
  jsep: { mjs: "jsep.mjs", wasm: "jsep.wasm" },
  asyncify: { mjs: "asyncify.mjs", wasm: "asyncify.wasm" },
  jspi: { mjs: "jspi.mjs", wasm: "jspi.wasm" },
};

describe("resolveWasmPaths", () => {
  it("uses the plain build for the CPU backend", () => {
    expect(resolveWasmPaths("wasm", artifacts, false)).toEqual(artifacts.base);
    expect(resolveWasmPaths("wasm", artifacts, true)).toEqual(artifacts.base);
  });

  it("prefers jspi for WebGPU when the runtime supports it", () => {
    expect(resolveWasmPaths("webgpu", artifacts, true)).toEqual(artifacts.jspi);
  });

  it("falls back to asyncify for WebGPU without jspi", () => {
    expect(resolveWasmPaths("webgpu", artifacts, false)).toEqual(
      artifacts.asyncify,
    );
  });

  // Regression guard: the jsep build does not export `webgpuInit`, so pointing
  // WebGPU at it fails with "webgpuInit is not a function" and silently drops
  // the user to CPU. No jspi/asyncify combination may ever resolve to jsep.
  it("never selects the jsep build for WebGPU", () => {
    for (const supportsJspi of [true, false]) {
      expect(resolveWasmPaths("webgpu", artifacts, supportsJspi)).not.toEqual(
        artifacts.jsep,
      );
    }
  });
});

describe("detectJspi", () => {
  it("reports true when WebAssembly.Suspending is callable", () => {
    const scope = { WebAssembly: { Suspending: () => {} } };
    expect(detectJspi(scope as unknown as typeof globalThis)).toBe(true);
  });

  it("reports false when the API is absent", () => {
    expect(detectJspi({ WebAssembly: {} } as unknown as typeof globalThis)).toBe(
      false,
    );
    expect(detectJspi({} as unknown as typeof globalThis)).toBe(false);
  });
});
