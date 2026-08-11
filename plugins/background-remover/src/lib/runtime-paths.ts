import type { Backend } from "./capability";

export type WasmArtifacts = { mjs: string; wasm: string };

/**
 * onnxruntime-web 随包发布的构建里，我们只打包用得上的三组，由调用方以 Vite
 * `?url` 导入后传入。
 *
 * 第四组 `jsep` 刻意不在此列：它对应 1.21 及更早的 WebGPU 路径，在 1.27 下不可
 * 用（见下方 resolveWasmPaths 的说明），而它的 wasm 有 26.8 MB，超过 Cloudflare
 * Workers 单个静态资源 25 MiB 的上限，打包进去会直接让部署失败。不给它类型位
 * 置，就没人能不小心又把它接回来。
 */
export type ArtifactSet = {
  base: WasmArtifacts;
  asyncify: WasmArtifacts;
  jspi: WasmArtifacts;
};

/**
 * JSPI（WebAssembly.Suspending）可用时性能优于 asyncify 的栈展开。
 * 两者都能满足 WebGPU EP，选不中也只是慢一点，不会失败。
 */
export function detectJspi(scope: typeof globalThis = globalThis): boolean {
  const wasm = (scope as { WebAssembly?: { Suspending?: unknown } })
    .WebAssembly;
  return typeof wasm?.Suspending === "function";
}

/**
 * 选择与后端匹配的 wasm 制品。
 *
 * ORT 1.27 的 WebGPU EP 调用 wasm 胶水导出的 `webgpuInit`，而该符号**只存在于
 * asyncify 与 jspi 两个构建**里。指向 jsep（1.21 及更早的 WebGPU 路径）会让
 * 初始化抛 `webgpuInit is not a function`，进而静默回退 CPU；那一组因此既不
 * 打包也不出现在 ArtifactSet 里。
 * 升级 onnxruntime-web 时必须重新确认这张映射表。
 */
export function resolveWasmPaths(
  backend: Backend,
  artifacts: ArtifactSet,
  supportsJspi: boolean,
): WasmArtifacts {
  if (backend !== "webgpu") return artifacts.base;
  return supportsJspi ? artifacts.jspi : artifacts.asyncify;
}
