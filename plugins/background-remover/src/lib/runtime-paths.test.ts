import { describe, expect, it } from "vitest";
import {
  detectJspi,
  resolveWasmPaths,
  type ArtifactSet,
} from "./runtime-paths";

const artifacts: ArtifactSet = {
  base: { mjs: "base.mjs", wasm: "base.wasm" },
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

  // The jsep build used to be bundled and guarded against here. It is now
  // absent from ArtifactSet entirely, so the type checker enforces what this
  // test used to: it does not export `webgpuInit` (WebGPU would silently drop
  // to CPU) and its 26.8 MB wasm breaks Cloudflare's 25 MiB per-asset limit.
  // What is still worth asserting is that every reachable result is one we
  // actually ship.
  it("only ever resolves to a bundled artifact", () => {
    const bundled = [artifacts.base, artifacts.asyncify, artifacts.jspi];
    for (const backend of ["wasm", "webgpu"] as const) {
      for (const supportsJspi of [true, false]) {
        expect(bundled).toContainEqual(
          resolveWasmPaths(backend, artifacts, supportsJspi),
        );
      }
    }
  });
});

describe("detectJspi", () => {
  it("reports true when WebAssembly.Suspending is callable", () => {
    const scope = { WebAssembly: { Suspending: () => {} } };
    expect(detectJspi(scope as unknown as typeof globalThis)).toBe(true);
  });

  it("reports false when the API is absent", () => {
    expect(
      detectJspi({ WebAssembly: {} } as unknown as typeof globalThis),
    ).toBe(false);
    expect(detectJspi({} as unknown as typeof globalThis)).toBe(false);
  });
});
