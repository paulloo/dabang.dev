/**
 * @file Makes the real Wasm codecs loadable under vitest.
 *
 * Imported explicitly by the tests that need it rather than wired up through
 * `setupFiles`, because the root `vitest.config.ts` has no `projects` entry —
 * running `bun run test` from the repo root ignores this package's config
 * entirely. An explicit import works under both runners.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const REPO_ROOT = join(PLUGIN_ROOT, "..", "..");

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function diskPath(url: string): string | null {
  if (url.startsWith("file://")) return fileURLToPath(url);
  if (!url.startsWith("http://") && !url.startsWith("https://")) return null;
  const { pathname } = new URL(url);
  if (!pathname.endsWith(".wasm")) return null;
  // Vite roots first-party sources at whichever directory vitest was started
  // from — this package when run via its own script, the repo root otherwise.
  return (
    [PLUGIN_ROOT, REPO_ROOT]
      .map((root) => join(root, pathname))
      .find((candidate) => existsSync(candidate)) ?? null
  );
}

/**
 * Both codecs locate their binary with `fetch(new URL("....wasm",
 * import.meta.url))`. Under vitest that URL resolves two different ways:
 * dependencies in node_modules become `file://`, while first-party sources
 * become `http://localhost:3000/...` (Vite's dev-server origin). Neither
 * reaches the file on disk on its own, so serve `.wasm` requests directly.
 */
function serveWasmFromDisk(): void {
  const upstreamFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = diskPath(requestUrl(input));
    if (path === null) return upstreamFetch(input, init);

    const bytes = await readFile(path);
    // Deliberately not "application/wasm". Under happy-dom the global Response
    // is not the native one, so `WebAssembly.instantiateStreaming` rejects it
    // regardless. Both glue layers then fall back to `response.arrayBuffer()` —
    // but wasm-bindgen only takes that path when the content type is *not*
    // application/wasm, and otherwise rethrows.
    return new Response(bytes as unknown as BodyInit, {
      status: 200,
      headers: { "Content-Type": "application/octet-stream" },
    });
  }) as typeof fetch;
}

/**
 * happy-dom ships no ImageData, which the worker uses to hand pixels to
 * libwebp. The constructor's length check is part of the real contract and is
 * kept here: a width/height that disagrees with the buffer must fail the test
 * rather than silently produce a skewed image.
 */
function installImageData(): void {
  if ("ImageData" in globalThis) return;

  class TestImageData {
    readonly data: Uint8ClampedArray;
    readonly width: number;
    readonly height: number;

    constructor(data: Uint8ClampedArray, width: number, height?: number) {
      if (data.length % 4 !== 0) {
        throw new RangeError("ImageData data length must be a multiple of 4");
      }
      const derivedHeight = height ?? data.length / 4 / width;
      if (data.length !== width * derivedHeight * 4) {
        throw new RangeError(
          `ImageData ${width}x${derivedHeight} needs ${width * derivedHeight * 4} bytes, got ${data.length}`,
        );
      }
      this.data = data;
      this.width = width;
      this.height = derivedHeight;
    }
  }

  Object.defineProperty(globalThis, "ImageData", {
    value: TestImageData,
    writable: true,
    configurable: true,
  });
}

// Marked on the patched fetch rather than tracked in a module-level flag:
// vitest can share a module registry across test files while giving each its
// own globals, so a module-level "already installed" flag would leave later
// files unpatched.
const INSTALLED = Symbol.for("dabang.wasmTestFetch");

export function installWasmTestEnvironment(): void {
  installImageData();
  if (INSTALLED in globalThis.fetch) return;
  serveWasmFromDisk();
  Object.defineProperty(globalThis.fetch, INSTALLED, { value: true });
}
