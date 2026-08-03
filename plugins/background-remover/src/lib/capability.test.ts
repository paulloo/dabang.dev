import { afterEach, describe, expect, it, vi } from "vitest";
import { detectBackend } from "./capability";

const originalGpu = navigator.gpu;
const originalWasm = globalThis.WebAssembly;

afterEach(() => {
  Object.defineProperty(navigator, "gpu", {
    configurable: true,
    value: originalGpu,
  });
  vi.stubGlobal("WebAssembly", originalWasm);
});

describe("detectBackend", () => {
  it("selects WebGPU when an adapter exists", async () => {
    Object.defineProperty(navigator, "gpu", {
      configurable: true,
      value: { requestAdapter: vi.fn().mockResolvedValue({}) },
    });
    expect(await detectBackend()).toEqual({
      ok: true,
      backend: "webgpu",
      note: null,
    });
  });
  it("falls back to WASM", async () => {
    Object.defineProperty(navigator, "gpu", {
      configurable: true,
      value: { requestAdapter: vi.fn().mockResolvedValue(null) },
    });
    const result = await detectBackend();
    expect(result.ok && result.backend).toBe("wasm");
    expect(result.ok && result.note).toContain("CPU");
  });
  it("reports unsupported browsers", async () => {
    Object.defineProperty(navigator, "gpu", {
      configurable: true,
      value: undefined,
    });
    vi.stubGlobal("WebAssembly", undefined);
    expect(await detectBackend()).toEqual({
      ok: false,
      reason: "当前浏览器不支持本地推理，请升级浏览器后重试。",
    });
  });
});
