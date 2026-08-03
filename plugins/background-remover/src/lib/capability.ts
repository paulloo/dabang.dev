export type Backend = "webgpu" | "wasm";
export type CapabilityReport =
  | { ok: true; backend: Backend; note: string | null }
  | { ok: false; reason: string };

export async function detectBackend(): Promise<CapabilityReport> {
  try {
    if (navigator.gpu && (await navigator.gpu.requestAdapter())) {
      return { ok: true, backend: "webgpu", note: null };
    }
  } catch {
    // A rejected adapter request is equivalent to an unavailable adapter.
  }
  if (typeof WebAssembly !== "undefined") {
    return {
      ok: true,
      backend: "wasm",
      note: "当前设备不支持 WebGPU，已回退到 CPU 模式，处理会明显变慢。",
    };
  }
  return {
    ok: false,
    reason: "当前浏览器不支持本地推理，请升级浏览器后重试。",
  };
}
