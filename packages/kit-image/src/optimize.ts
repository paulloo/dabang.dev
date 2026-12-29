import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { failure } from "@repo/workflow-core";
import encodeWebp, { init as initWebpEncode } from "@jsquash/webp/encode";
import { stripMetadata } from "./strip";
import initImageWasm, {
  decode_and_resize,
} from "./wasm/pkg/dabang_local_image_wasm.js";

const require = createRequire(import.meta.url);

function resolvePackagedOrLocalWasm(
  fileName: string,
  fallbackPath: () => string,
): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const packaged = path.resolve(here, "../assets/wasm", fileName);
  if (existsSync(packaged)) {
    return packaged;
  }
  return fallbackPath();
}

let imageWasmInit: Promise<unknown> | null = null;
let webpWasmInit: Promise<unknown> | null = null;

async function ensureImageWasm(): Promise<void> {
  if (!imageWasmInit) {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const wasmPath = resolvePackagedOrLocalWasm(
      "dabang_local_image_wasm_bg.wasm",
      () => path.resolve(here, "./wasm/pkg/dabang_local_image_wasm_bg.wasm"),
    );
    imageWasmInit = readFile(wasmPath).then((bytes) =>
      initImageWasm({ module_or_path: bytes }),
    );
  }
  await imageWasmInit;
}

async function ensureWebpEncoder(): Promise<void> {
  if (!webpWasmInit) {
    const wasmPath = resolvePackagedOrLocalWasm("webp_enc.wasm", () =>
      require.resolve("@jsquash/webp/codec/enc/webp_enc.wasm"),
    );
    webpWasmInit = readFile(wasmPath).then(async (bytes) => {
      const mod = await WebAssembly.compile(bytes);
      await initWebpEncode(mod);
    });
  }
  await webpWasmInit;
}

export function stripImageMetadataNative(
  bytes: Uint8Array,
  mime: string,
): Uint8Array {
  try {
    return stripMetadata(bytes, mime);
  } catch {
    throw failure("decode_failed");
  }
}

export async function optimizeImageToWebpNative(
  bytes: Uint8Array,
  options: { targetWidth: number; quality: number },
): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  await Promise.all([ensureImageWasm(), ensureWebpEncoder()]);
  let decoded: ReturnType<typeof decode_and_resize>;
  try {
    decoded = decode_and_resize(bytes, options.targetWidth);
  } catch {
    throw failure("decode_failed");
  }

  const width = decoded.width;
  const height = decoded.height;
  const rgba = decoded.take_rgba();
  const clamped = new Uint8ClampedArray(
    rgba.buffer,
    rgba.byteOffset,
    rgba.byteLength,
  );

  const imageDataLike = {
    data: clamped,
    width,
    height,
    colorSpace: "srgb" as const,
  } as Parameters<typeof encodeWebp>[0];

  const encoded = await encodeWebp(imageDataLike, {
    quality: options.quality,
  });
  return {
    bytes: new Uint8Array(encoded),
    width,
    height,
  };
}
