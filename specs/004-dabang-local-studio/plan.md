# Dabang Local Studio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a new, coexisting product line — "Dabang Local Studio" — to this monorepo: a plugin-sdk contract package, and two ported local-processing plugins (image resize/WebP and a local WebLLM chat) hosted in a new `apps/studio` SPA, deployed independently of the existing `apps/app`/`apps/web`/`apps/api`/`apps/email`.

**Architecture:** `packages/plugin-sdk` defines a Zod-validated manifest schema and a typed Worker request/response protocol. Two workspace members under `plugins/` (`image-optimize`, `ai-chat`) each ship a `manifest.json`, a Web Worker, and a React component, ported from two external prototypes. `apps/studio` is a Vite + React 19 + TanStack Router SPA with no auth and no SSR that statically imports both plugin manifests into a small registry, renders them as home-screen cards, and routes to each plugin's page with router-level code splitting.

**Tech Stack:** React 19, TypeScript, Vite 7, TanStack Router (file-based, `autoCodeSplitting`), Zod 4, Vitest + happy-dom, Cloudflare Workers static assets (`wrangler`), vendored `wasm-bindgen` output (Rust source carried for future rebuild, no local Rust toolchain required).

**Spec:** `specs/004-dabang-local-studio/spec.md`

## Global Constraints

- No Rust/`wasm-pack` toolchain is available in this environment — `plugins/image-optimize` MUST vendor the prebuilt `wasm-bindgen` output; `bun install && bun studio:dev/build/test` MUST NOT require Rust to be installed. (spec FR-005, SC-002)
- `apps/studio` MUST have no authentication and no server-side rendering. (spec FR-001)
- Any Wasm processing MUST run inside a Web Worker, never on the main thread. (spec FR-004)
- `apps/studio` MUST deploy via Cloudflare Workers static assets (same pattern as `apps/app`) at `app.dabang.dev`; the admin SPA remains at `dabang.dev/admin` through the web Worker service binding. (spec FR-010)
- No cross-plugin workflow chaining, scenario templates, marketplace/Hub, accounts, or payments in this slice. (spec FR-008)
- No Image Privacy/EXIF plugin in this slice — it does not exist in the ported source and is a documented gap, not a silent omission. (spec FR-009)
- `apps/studio` MUST reuse `packages/ui` (shadcn/ui) components and Tailwind v4 design tokens already used by `apps/app`/`apps/web`, not a parallel design system. (spec UX-001)
- Every plugin card/page MUST disclose network access and file-locality in plain language. (spec UX-002)
- `apps/studio`'s initial route MUST NOT eagerly load a plugin's Wasm or model weights before the user opens that plugin. (spec PERF-002)
- This repo has no existing component-testing setup (no `@testing-library/*` anywhere in the tree). Do not introduce it as a side effect of this feature — ported React components are verified via `tsc --noEmit` plus a manual `bun studio:dev` smoke check documented per task; all *pure logic* extracted from those components (batch helpers, display helpers, manifest schema, registry) gets real Vitest unit tests.
- Follow this repo's existing per-package conventions exactly: `tsconfig.json` extends `packages/typescript-config/{react,node}.jsonc`; each testable workspace package/app needs its own `vite.config.ts` for `vitest.workspace.ts` (which globs `./packages/*/vite.config.ts`, `./apps/*/vite.config.ts`, and, once added, `./plugins/*/vite.config.ts`) to discover it.

---

## Task 1: Teach ESLint about the new workspace directories

**Files:**
- Modify: `eslint.config.ts:61-64`

**Interfaces:**
- Consumes: nothing (config-only change)
- Produces: React/TypeScript lint rules now apply to `apps/studio/**/*.{ts,tsx}` and `plugins/**/*.{ts,tsx}`, so every later task's `.tsx` files are linted correctly from the moment they're created.

- [ ] **Step 1: Add the new paths to the React file globs**

In `eslint.config.ts`, find this block (around line 57-83):

```ts
  // React environment (frontend apps, email templates)
  {
    ...react.configs["recommended-typescript"],
    files: [
      "apps/app/**/*.{ts,tsx}",
      "apps/email/**/*.tsx",
      "apps/web/**/*.{ts,tsx}",
      "packages/ui/**/*.tsx",
    ],
```

Replace the `files` array with:

```ts
  // React environment (frontend apps, email templates)
  {
    ...react.configs["recommended-typescript"],
    files: [
      "apps/app/**/*.{ts,tsx}",
      "apps/email/**/*.tsx",
      "apps/studio/**/*.{ts,tsx}",
      "apps/web/**/*.{ts,tsx}",
      "packages/ui/**/*.tsx",
      "plugins/**/*.{ts,tsx}",
    ],
```

- [ ] **Step 2: Verify the config still parses**

Run: `bun lint --max-warnings=0 eslint.config.ts`
Expected: no output (zero lint errors on the config file itself; there are no `apps/studio` or `plugins` files yet so nothing else is linted).

- [ ] **Step 3: Commit**

```bash
git add eslint.config.ts
git commit -m "chore: lint apps/studio and plugins/ as React/TypeScript"
```

---

## Task 2: `packages/plugin-sdk` — manifest schema, worker protocol, React hook

**Files:**
- Create: `packages/plugin-sdk/package.json`
- Create: `packages/plugin-sdk/tsconfig.json`
- Create: `packages/plugin-sdk/vite.config.ts`
- Create: `packages/plugin-sdk/src/manifest.ts`
- Create: `packages/plugin-sdk/src/manifest.test.ts`
- Create: `packages/plugin-sdk/src/worker-protocol.ts`
- Create: `packages/plugin-sdk/src/use-plugin-worker.ts`
- Create: `packages/plugin-sdk/index.ts`

**Interfaces:**
- Consumes: nothing (foundational package)
- Produces:
  - `pluginManifestSchema: z.ZodType<PluginManifest>`, `parsePluginManifest(data: unknown): PluginManifest`, `type PluginManifest` — used by every plugin's `manifest.ts` and by `apps/studio`'s registry.
  - `type PluginWorkerRequest<TPayload>`, `type PluginWorkerResponse<TResult>` — used by `plugins/image-optimize`'s worker.
  - `usePluginWorker(createWorker: () => Worker): { run<TPayload, TResult>(type: string, payload: TPayload, onProgress?: (progress: number, message?: string) => void): Promise<TResult> }` — used by `plugins/image-optimize`'s React component. (`plugins/ai-chat` does NOT use this hook — WebLLM's own `CreateWebWorkerMLCEngine` manages its worker protocol internally.)

- [ ] **Step 1: Create the package manifest**

`packages/plugin-sdk/package.json`:

```json
{
  "name": "@repo/plugin-sdk",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./index.ts",
    "./package.json": "./package.json"
  },
  "scripts": {
    "test": "vitest",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "zod": "^4.3.4"
  },
  "peerDependencies": {
    "react": ">=19.2.3"
  },
  "devDependencies": {
    "@repo/typescript-config": "workspace:*",
    "@types/react": "^19.2.7",
    "happy-dom": "^20.0.11",
    "react": "^19.2.3",
    "typescript": "~6.0.2",
    "vitest": "~4.0.16"
  }
}
```

`packages/plugin-sdk/tsconfig.json`:

```json
{
  "extends": "../typescript-config/react.jsonc",
  "compilerOptions": {
    "composite": true,
    "declaration": true,
    "emitDeclarationOnly": true,
    "outDir": "./dist",
    "rootDir": "./"
  },
  "include": ["**/*.ts", "**/*.tsx"],
  "exclude": ["**/node_modules/**/*", "dist"]
}
```

`packages/plugin-sdk/vite.config.ts`:

```ts
import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    environment: "happy-dom",
  },
});
```

- [ ] **Step 2: Write the failing manifest schema test**

`packages/plugin-sdk/src/manifest.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { parsePluginManifest } from "./manifest";

const validManifest = {
  id: "dev.dabang.test.plugin",
  name: "Test Plugin",
  version: "0.1.0",
  description: "A plugin used only in tests.",
  entry: "./src/index.ts",
  permissions: [] as const,
  network: false,
  inputs: [] as const,
  outputs: [] as const,
  capabilities: [] as const,
};

describe("parsePluginManifest", () => {
  it("accepts a well-formed manifest", () => {
    const manifest = parsePluginManifest(validManifest);
    expect(manifest.id).toBe("dev.dabang.test.plugin");
  });

  it("accepts network as a model-download-only string", () => {
    const manifest = parsePluginManifest({
      ...validManifest,
      network: "model-download-only",
    });
    expect(manifest.network).toBe("model-download-only");
  });

  it("rejects a manifest missing a required field", () => {
    const { id: _id, ...withoutId } = validManifest;
    expect(() => parsePluginManifest(withoutId)).toThrow();
  });

  it("rejects an unknown permission value", () => {
    expect(() =>
      parsePluginManifest({ ...validManifest, permissions: ["file:delete"] }),
    ).toThrow();
  });
});
```

- [ ] **Step 3: Run it to verify it fails**

Run: `cd packages/plugin-sdk && bunx vitest run src/manifest.test.ts`
Expected: FAIL — `Cannot find module './manifest'`.

- [ ] **Step 4: Implement the manifest schema**

`packages/plugin-sdk/src/manifest.ts`:

```ts
import { z } from "zod";

export const pluginManifestSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  version: z.string().min(1),
  description: z.string().min(1),
  entry: z.string().min(1),
  wasm: z.string().min(1).optional(),
  permissions: z.array(z.enum(["file:read", "file:write"])),
  network: z.union([z.boolean(), z.literal("model-download-only")]),
  inputs: z.array(z.string()),
  outputs: z.array(z.string()),
  capabilities: z.array(
    z.enum(["batch", "offline", "chat", "streaming"]),
  ),
});

export type PluginManifest = z.infer<typeof pluginManifestSchema>;

export function parsePluginManifest(data: unknown): PluginManifest {
  return pluginManifestSchema.parse(data);
}
```

- [ ] **Step 5: Run it to verify it passes**

Run: `cd packages/plugin-sdk && bunx vitest run src/manifest.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 6: Add the worker protocol types**

`packages/plugin-sdk/src/worker-protocol.ts`:

```ts
export type PluginWorkerRequest<TPayload = unknown> = {
  requestId: string;
  type: string;
  payload: TPayload;
};

export type PluginWorkerResponse<TResult = unknown> =
  | { requestId: string; status: "progress"; progress: number; message?: string }
  | { requestId: string; status: "done"; result: TResult }
  | { requestId: string; status: "error"; message: string };
```

- [ ] **Step 7: Add the `usePluginWorker` hook**

`packages/plugin-sdk/src/use-plugin-worker.ts`:

```ts
import { useEffect, useRef } from "react";
import type { PluginWorkerRequest, PluginWorkerResponse } from "./worker-protocol";

type ProgressHandler = (progress: number, message?: string) => void;

export function usePluginWorker(createWorker: () => Worker) {
  const workerRef = useRef<Worker | null>(null);

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  function ensureWorker(): Worker {
    if (!workerRef.current) {
      workerRef.current = createWorker();
    }
    return workerRef.current;
  }

  function run<TPayload, TResult>(
    type: string,
    payload: TPayload,
    onProgress?: ProgressHandler,
  ): Promise<TResult> {
    const worker = ensureWorker();
    const requestId = crypto.randomUUID();

    return new Promise<TResult>((resolve, reject) => {
      function handleMessage(event: MessageEvent<PluginWorkerResponse<TResult>>) {
        const message = event.data;
        if (message.requestId !== requestId) return;
        if (message.status === "progress") {
          onProgress?.(message.progress, message.message);
          return;
        }
        worker.removeEventListener("message", handleMessage);
        if (message.status === "done") {
          resolve(message.result);
        } else {
          reject(new Error(message.message));
        }
      }
      worker.addEventListener("message", handleMessage);
      const request: PluginWorkerRequest<TPayload> = { requestId, type, payload };
      worker.postMessage(request);
    });
  }

  return { run };
}
```

- [ ] **Step 8: Add the barrel export**

`packages/plugin-sdk/index.ts`:

```ts
export { parsePluginManifest, pluginManifestSchema } from "./src/manifest";
export type { PluginManifest } from "./src/manifest";
export type {
  PluginWorkerRequest,
  PluginWorkerResponse,
} from "./src/worker-protocol";
export { usePluginWorker } from "./src/use-plugin-worker";
```

- [ ] **Step 9: Install and typecheck**

Run: `bun install && cd packages/plugin-sdk && bunx tsc --noEmit`
Expected: no errors.

- [ ] **Step 10: Commit**

```bash
git add packages/plugin-sdk
git commit -m "feat: add plugin-sdk manifest schema, worker protocol, and usePluginWorker hook"
```

---

## Task 3: `plugins/image-optimize` scaffold — manifest, vendored Wasm, Rust source

**Files:**
- Modify: `package.json:10-15` (root workspaces array)
- Create: `plugins/image-optimize/package.json`
- Create: `plugins/image-optimize/tsconfig.json`
- Create: `plugins/image-optimize/vite.config.ts`
- Create: `plugins/image-optimize/manifest.json`
- Create: `plugins/image-optimize/src/manifest.ts`
- Create: `plugins/image-optimize/README.md`
- Create: `plugins/image-optimize/rust/Cargo.toml` (copied)
- Create: `plugins/image-optimize/rust/src/lib.rs` (copied)
- Create: `plugins/image-optimize/src/wasm/pkg/*` (copied, 6 files)

**Interfaces:**
- Consumes: `PluginManifest`, `parsePluginManifest` from `@repo/plugin-sdk`
- Produces: `imageOptimizeManifest: PluginManifest` (default export of `src/manifest.ts`) for `apps/studio`'s registry (Task 11) to import via `@repo/plugin-image-optimize/manifest.json`; `resize_to_webp(input: Uint8Array, target_width: number, quality: number): Uint8Array` re-exported from the vendored Wasm module for Task 5's worker.

- [ ] **Step 1: Register `plugins/*` as a workspace**

In root `package.json`, change:

```json
  "workspaces": [
    "apps/*",
    "db",
    "packages/*",
    "scripts"
  ],
```

to:

```json
  "workspaces": [
    "apps/*",
    "db",
    "packages/*",
    "plugins/*",
    "scripts"
  ],
```

- [ ] **Step 2: Copy the prebuilt Wasm artifact and Rust source**

The environment used to write this plan has no Rust/`wasm-pack` toolchain, so these files are vendored as-is from the source prototype rather than rebuilt.

Run:

```bash
mkdir -p plugins/image-optimize/src/wasm/pkg plugins/image-optimize/rust/src
SRC="/mnt/c/Users/dongp/Documents/Codex/2026-07-21/referenced-chatgpt-conversation-this-is-untrusted/outputs/dabang-local-image"
cp "$SRC/web/src/wasm/pkg/dabang_local_image_wasm.js" plugins/image-optimize/src/wasm/pkg/
cp "$SRC/web/src/wasm/pkg/dabang_local_image_wasm.d.ts" plugins/image-optimize/src/wasm/pkg/
cp "$SRC/web/src/wasm/pkg/dabang_local_image_wasm_bg.wasm" plugins/image-optimize/src/wasm/pkg/
cp "$SRC/web/src/wasm/pkg/dabang_local_image_wasm_bg.wasm.d.ts" plugins/image-optimize/src/wasm/pkg/
cp "$SRC/web/src/wasm/pkg/package.json" plugins/image-optimize/src/wasm/pkg/
cp "$SRC/web/src/wasm/pkg/LICENSE" plugins/image-optimize/src/wasm/pkg/
cp "$SRC/wasm-image/Cargo.toml" plugins/image-optimize/rust/Cargo.toml
cp "$SRC/wasm-image/src/lib.rs" plugins/image-optimize/rust/src/lib.rs
```

Expected: `ls plugins/image-optimize/src/wasm/pkg` shows 6 files; `ls plugins/image-optimize/rust/src` shows `lib.rs`.

- [ ] **Step 3: Write the plugin's package.json**

`plugins/image-optimize/package.json`:

```json
{
  "name": "@repo/plugin-image-optimize",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts",
    "./manifest.json": "./manifest.json",
    "./package.json": "./package.json"
  },
  "scripts": {
    "test": "vitest",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@repo/plugin-sdk": "workspace:*",
    "fflate": "^0.8.2",
    "react": "^19.2.3",
    "react-dom": "^19.2.3"
  },
  "devDependencies": {
    "@repo/typescript-config": "workspace:*",
    "@types/react-dom": "^19.2.3",
    "@types/react": "^19.2.7",
    "happy-dom": "^20.0.11",
    "typescript": "~6.0.2",
    "vitest": "~4.0.16"
  }
}
```

- [ ] **Step 4: Write tsconfig and vite config**

`plugins/image-optimize/tsconfig.json`:

```json
{
  "extends": "../../packages/typescript-config/react.jsonc",
  "compilerOptions": {
    "composite": true,
    "noEmit": true,
    "tsBuildInfoFile": "../../.cache/tsconfig/plugin-image-optimize.tsbuildinfo",
    "paths": {
      "@repo/plugin-sdk": ["../../packages/plugin-sdk"],
      "@repo/plugin-sdk/*": ["../../packages/plugin-sdk/*"]
    }
  },
  "include": ["**/*.ts", "**/*.tsx", "manifest.json"],
  "exclude": ["**/node_modules/**/*", "dist"],
  "references": [{ "path": "../../packages/plugin-sdk" }]
}
```

`plugins/image-optimize/vite.config.ts`:

```ts
import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    environment: "happy-dom",
  },
});
```

- [ ] **Step 5: Write the manifest**

`plugins/image-optimize/manifest.json`:

```json
{
  "id": "dev.dabang.image.optimize",
  "name": "Image Optimize",
  "version": "0.1.0",
  "description": "Resize and re-encode JPG/PNG/BMP/WebP/GIF/TIFF/ICO images to WebP entirely in the browser, single or batch, with ZIP export.",
  "entry": "./src/ImageOptimizePlugin.tsx",
  "wasm": "./src/wasm/pkg/dabang_local_image_wasm_bg.wasm",
  "permissions": ["file:read"],
  "network": false,
  "inputs": [
    "image/jpeg",
    "image/png",
    "image/bmp",
    "image/webp",
    "image/gif",
    "image/tiff",
    "image/x-icon"
  ],
  "outputs": ["image/webp", "application/zip"],
  "capabilities": ["batch", "offline"]
}
```

`plugins/image-optimize/src/manifest.ts`:

```ts
import { parsePluginManifest } from "@repo/plugin-sdk";
import rawManifest from "../manifest.json";

export const imageOptimizeManifest = parsePluginManifest(rawManifest);
```

- [ ] **Step 6: Write the README documenting the vendored Wasm and manual rebuild**

`plugins/image-optimize/README.md`:

```md
# Image Optimize (Dabang Local Studio plugin)

Resizes and re-encodes images to WebP entirely inside a Web Worker using a
Rust/Wasm core. Ported from the `dabang-local-image` prototype.

## Vendored Wasm

`src/wasm/pkg/` contains the **prebuilt** `wasm-bindgen` output
(`dabang_local_image_wasm.js`, `dabang_local_image_wasm_bg.wasm`, and their
`.d.ts` files). Normal `bun dev` / `bun build` / `bun test` do **not** rebuild
this — no Rust toolchain is required to work on this plugin's TypeScript/React
code.

## Rebuilding the Wasm core

Only needed if you change `rust/src/lib.rs`. Requires:

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --locked
```

Then, from this directory:

```bash
wasm-pack build rust --target web --release --out-dir ../src/wasm/pkg
```

Commit the regenerated `src/wasm/pkg/*` files alongside your Rust change.
```

- [ ] **Step 7: Install and typecheck**

Run: `bun install && cd plugins/image-optimize && bunx tsc --noEmit`
Expected: no errors.

- [ ] **Step 8: Commit**

```bash
git add package.json plugins/image-optimize
git commit -m "feat: scaffold image-optimize plugin with vendored Wasm core"
```

---

## Task 4: Image-optimize batch helpers (ported, pure, tested)

**Files:**
- Create: `plugins/image-optimize/src/lib/image-batch.ts`
- Create: `plugins/image-optimize/src/lib/image-batch.test.ts`

**Interfaces:**
- Consumes: nothing (pure functions, no I/O)
- Produces: `validateFile(file: File): string | null`, `buildOutputName(filename: string, width: number): string`, `uniqueName(name: string, used: Set<string>): string`, `formatBytes(bytes: number): string`, `buildSummary(items: QueueItem[]): BatchSummary`, `type QueueItem`, `type QueueStatus`, `type ProcessedResult`, `type ImageDetails`, `type BatchSummary` — all consumed by Task 6's `ImageOptimizePlugin.tsx`.

These are ported verbatim (in logic) from `dabang-local-image`'s `App.tsx`, extracted into a standalone module so they're unit-testable without mounting the component.

- [ ] **Step 1: Write the failing tests**

`plugins/image-optimize/src/lib/image-batch.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  buildOutputName,
  buildSummary,
  formatBytes,
  uniqueName,
  validateFile,
  type QueueItem,
} from "./image-batch";

function fakeFile(name: string, type: string, size: number): File {
  return new File([new Uint8Array(size)], name, { type });
}

describe("validateFile", () => {
  it("accepts a supported JPEG", () => {
    expect(validateFile(fakeFile("a.jpg", "image/jpeg", 1024))).toBeNull();
  });

  it("rejects an unsupported type and extension", () => {
    expect(validateFile(fakeFile("a.txt", "text/plain", 1024))).toBe("格式不支持");
  });

  it("rejects a file over 100 MB", () => {
    expect(
      validateFile(fakeFile("a.png", "image/png", 100 * 1024 * 1024 + 1)),
    ).toBe("超过 100 MB");
  });
});

describe("buildOutputName", () => {
  it("appends the target width and forces a .webp extension", () => {
    expect(buildOutputName("product photo.jpg", 1200)).toBe(
      "product-photo-1200w.webp",
    );
  });

  it("falls back to a default base name for fully-stripped input", () => {
    expect(buildOutputName("!!!.png", 800)).toBe("dabang-image-800w.webp");
  });
});

describe("uniqueName", () => {
  it("returns the name unchanged when not already used", () => {
    expect(uniqueName("a.webp", new Set())).toBe("a.webp");
  });

  it("appends a counter suffix on collision", () => {
    expect(uniqueName("a.webp", new Set(["a.webp"]))).toBe("a-2.webp");
    expect(uniqueName("a.webp", new Set(["a.webp", "a-2.webp"]))).toBe(
      "a-3.webp",
    );
  });
});

describe("formatBytes", () => {
  it("formats bytes, kilobytes, and megabytes", () => {
    expect(formatBytes(500)).toBe("500 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(3 * 1024 * 1024)).toBe("3.00 MB");
  });
});

describe("buildSummary", () => {
  it("aggregates done/error counts and byte savings", () => {
    const items: QueueItem[] = [
      {
        id: "1",
        file: fakeFile("a.jpg", "image/jpeg", 1000),
        sourceUrl: "blob:a",
        sourceDimensions: null,
        status: "done",
        result: {
          url: "blob:a-out",
          bytes: new Uint8Array(500),
          size: 500,
          filename: "a-1200w.webp",
          dimensions: { width: 100, height: 50 },
          durationMs: 12,
        },
        error: null,
      },
      {
        id: "2",
        file: fakeFile("b.jpg", "image/jpeg", 1000),
        sourceUrl: "blob:b",
        sourceDimensions: null,
        status: "error",
        result: null,
        error: "boom",
      },
    ];
    const summary = buildSummary(items);
    expect(summary.doneCount).toBe(1);
    expect(summary.errorCount).toBe(1);
    expect(summary.totalBefore).toBe(1000);
    expect(summary.totalAfter).toBe(500);
    expect(summary.savings).toBe(50);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `cd plugins/image-optimize && bunx vitest run src/lib/image-batch.test.ts`
Expected: FAIL — `Cannot find module './image-batch'`.

- [ ] **Step 3: Implement the helpers**

`plugins/image-optimize/src/lib/image-batch.ts`:

```ts
const MAX_FILE_BYTES = 100 * 1024 * 1024;

export type ImageDetails = {
  width: number;
  height: number;
};

export type ProcessedResult = {
  url: string;
  bytes: Uint8Array;
  size: number;
  filename: string;
  dimensions: ImageDetails;
  durationMs: number;
};

export type QueueStatus = "pending" | "processing" | "done" | "error";

export type QueueItem = {
  id: string;
  file: File;
  sourceUrl: string;
  sourceDimensions: ImageDetails | null;
  status: QueueStatus;
  result: ProcessedResult | null;
  error: string | null;
};

export type BatchSummary = {
  doneCount: number;
  errorCount: number;
  totalBefore: number;
  totalAfter: number;
  savings: number | null;
};

const SUPPORTED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/bmp",
  "image/webp",
  "image/gif",
  "image/tiff",
  "image/x-icon",
  "image/vnd.microsoft.icon",
];

const SUPPORTED_EXTENSION_PATTERN = /\.(jpe?g|png|bmp|webp|gif|tiff?|ico)$/i;

export function validateFile(file: File): string | null {
  const hasSupportedType = SUPPORTED_MIME_TYPES.includes(file.type);
  const hasSupportedExtension = SUPPORTED_EXTENSION_PATTERN.test(file.name);
  if (!hasSupportedType && !hasSupportedExtension) {
    return "格式不支持";
  }
  if (file.size > MAX_FILE_BYTES) {
    return "超过 100 MB";
  }
  return null;
}

export function buildOutputName(filename: string, width: number): string {
  const base = filename
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-zA-Z0-9一-鿿_-]+/g, "-");
  return `${base || "dabang-image"}-${width}w.webp`;
}

export function uniqueName(name: string, used: Set<string>): string {
  if (!used.has(name)) return name;
  const dot = name.lastIndexOf(".");
  const base = dot === -1 ? name : name.slice(0, dot);
  const ext = dot === -1 ? "" : name.slice(dot);
  let counter = 2;
  let candidate = `${base}-${counter}${ext}`;
  while (used.has(candidate)) {
    counter += 1;
    candidate = `${base}-${counter}${ext}`;
  }
  return candidate;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function buildSummary(items: QueueItem[]): BatchSummary {
  let doneCount = 0;
  let errorCount = 0;
  let totalBefore = 0;
  let totalAfter = 0;
  for (const item of items) {
    if (item.status === "error") errorCount += 1;
    if (item.status === "done" && item.result) {
      doneCount += 1;
      totalBefore += item.file.size;
      totalAfter += item.result.size;
    }
  }
  const savings =
    totalBefore > 0 ? (1 - totalAfter / totalBefore) * 100 : null;
  return { doneCount, errorCount, totalBefore, totalAfter, savings };
}
```

- [ ] **Step 4: Run it to verify it passes**

Run: `cd plugins/image-optimize && bunx vitest run src/lib/image-batch.test.ts`
Expected: PASS (8 tests).

- [ ] **Step 5: Commit**

```bash
git add plugins/image-optimize/src/lib
git commit -m "feat: port image-optimize batch helpers as tested pure functions"
```

---

## Task 5: Image-optimize Web Worker (new — the source ran Wasm on the main thread)

**Files:**
- Create: `plugins/image-optimize/src/protocol.ts`
- Create: `plugins/image-optimize/src/worker.ts`

**Interfaces:**
- Consumes: `resize_to_webp` and default `initWasm` export from `./wasm/pkg/dabang_local_image_wasm.js` (Task 3); `PluginWorkerRequest`, `PluginWorkerResponse` from `@repo/plugin-sdk` (Task 2).
- Produces: `type ResizeRequestPayload`, `type ResizeResult` (from `protocol.ts`) and the worker entry file `worker.ts`, consumed by Task 6's component via `new URL("./worker.ts", import.meta.url)`.

The source prototype called `resize_to_webp` synchronously on the main thread (with a `requestAnimationFrame` "paint delay" hack to let React repaint first). Spec FR-004 requires this run in a Worker instead, so this task is new code, not a port.

- [ ] **Step 1: Define the request/result payload types**

`plugins/image-optimize/src/protocol.ts`:

```ts
export type ResizeRequestPayload = {
  fileBytes: ArrayBuffer;
  targetWidth: number;
  quality: number;
};

export type ResizeResult = {
  bytes: Uint8Array;
};
```

- [ ] **Step 2: Implement the worker**

`plugins/image-optimize/src/worker.ts`:

```ts
import initWasm, { resize_to_webp } from "./wasm/pkg/dabang_local_image_wasm.js";
import type { PluginWorkerRequest, PluginWorkerResponse } from "@repo/plugin-sdk";
import type { ResizeRequestPayload, ResizeResult } from "./protocol";

let wasmReady: Promise<unknown> | null = null;

function loadWasm(): Promise<unknown> {
  wasmReady ??= initWasm();
  return wasmReady;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "图片处理失败，请换一张图片重试。";
}

self.onmessage = async (
  event: MessageEvent<PluginWorkerRequest<ResizeRequestPayload>>,
) => {
  const { requestId, type, payload } = event.data;
  if (type !== "resize") return;

  try {
    await loadWasm();
    const input = new Uint8Array(payload.fileBytes);
    const output = resize_to_webp(input, payload.targetWidth, payload.quality);
    const bytes = new Uint8Array(output.byteLength);
    bytes.set(output);
    const response: PluginWorkerResponse<ResizeResult> = {
      requestId,
      status: "done",
      result: { bytes },
    };
    self.postMessage(response, { transfer: [bytes.buffer] });
  } catch (error) {
    const response: PluginWorkerResponse<ResizeResult> = {
      requestId,
      status: "error",
      message: errorMessage(error),
    };
    self.postMessage(response);
  }
};
```

- [ ] **Step 3: Typecheck**

Run: `cd plugins/image-optimize && bunx tsc --noEmit`
Expected: no errors. (This file has no unit test — it only touches the `self`/`postMessage` Worker global surface, which is exercised end-to-end by the manual browser check in Task 6, matching this plan's Global Constraints on component-level testing.)

- [ ] **Step 4: Commit**

```bash
git add plugins/image-optimize/src/protocol.ts plugins/image-optimize/src/worker.ts
git commit -m "feat: run image-optimize's Wasm resize in a dedicated Web Worker"
```

---

## Task 6: Image-optimize React component (ported, adapted to call the Worker)

**Files:**
- Create: `plugins/image-optimize/src/ImageOptimizePlugin.tsx` (adapted copy)
- Create: `plugins/image-optimize/src/styles.css` (copied)
- Create: `plugins/image-optimize/src/index.ts`

**Interfaces:**
- Consumes: `usePluginWorker` from `@repo/plugin-sdk` (Task 2); `validateFile`, `buildOutputName`, `uniqueName`, `formatBytes`, `buildSummary`, `type QueueItem`, `type QueueStatus`, `type ProcessedResult`, `type ImageDetails`, `type BatchSummary` from `./lib/image-batch` (Task 4); `type ResizeRequestPayload`, `type ResizeResult` from `./protocol` (Task 5).
- Produces: `ImageOptimizePlugin` (default export of `index.ts`), consumed by `apps/studio`'s `routes/image-optimize.tsx` (Task 11).

- [ ] **Step 1: Copy the source component, then adapt it**

Run:

```bash
SRC="/mnt/c/Users/dongp/Documents/Codex/2026-07-21/referenced-chatgpt-conversation-this-is-untrusted/outputs/dabang-local-image/web/src"
cp "$SRC/App.tsx" plugins/image-optimize/src/ImageOptimizePlugin.tsx
cp "$SRC/styles.css" plugins/image-optimize/src/styles.css
```

- [ ] **Step 2: Replace the imports and drop the inline pure helpers**

In `plugins/image-optimize/src/ImageOptimizePlugin.tsx`, replace lines 1-40 (imports through `loadWasm`):

```tsx
import { useEffect, useRef, useState } from "react";
import { zipSync } from "fflate";
import initWasm, { resize_to_webp } from "./wasm/pkg/dabang_local_image_wasm";

const MAX_FILE_BYTES = 100 * 1024 * 1024;
const DEFAULT_WIDTH = 1200;
const DEFAULT_QUALITY = 82;

let wasmReady: Promise<unknown> | null = null;

type ImageDetails = {
  width: number;
  height: number;
};

type ProcessedResult = {
  url: string;
  bytes: Uint8Array;
  size: number;
  filename: string;
  dimensions: ImageDetails;
  durationMs: number;
};

type QueueStatus = "pending" | "processing" | "done" | "error";

type QueueItem = {
  id: string;
  file: File;
  sourceUrl: string;
  sourceDimensions: ImageDetails | null;
  status: QueueStatus;
  result: ProcessedResult | null;
  error: string | null;
};

function loadWasm() {
  wasmReady ??= initWasm();
  return wasmReady;
}

function App() {
```

with:

```tsx
import { useEffect, useRef, useState } from "react";
import { zipSync } from "fflate";
import { usePluginWorker } from "@repo/plugin-sdk";
import {
  buildOutputName,
  buildSummary,
  formatBytes,
  uniqueName,
  validateFile,
  type ProcessedResult,
  type QueueItem,
} from "./lib/image-batch";
import type { ResizeRequestPayload, ResizeResult } from "./protocol";

const DEFAULT_WIDTH = 1200;
const DEFAULT_QUALITY = 82;

export function ImageOptimizePlugin() {
```

- [ ] **Step 3: Replace the `useEffect(() => { void loadWasm() }, [])` mount hook**

Find:

```tsx
  useEffect(() => {
    void loadWasm();
  }, []);
```

Delete it entirely — the Worker created below loads the Wasm module lazily on its first message, so there's nothing to warm up on mount.

- [ ] **Step 4: Wire up the worker via `usePluginWorker`**

Find (near the top of the component body, after the existing `useRef` declarations):

```tsx
  const inputRef = useRef<HTMLInputElement>(null);
```

Add immediately after it:

```tsx
  const { run } = usePluginWorker(
    () => new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }),
  );
```

- [ ] **Step 5: Replace the synchronous resize call in `processItem`**

Find:

```tsx
    const startedAt = performance.now();
    try {
      const input = new Uint8Array(await file.arrayBuffer());
      const output = resize_to_webp(input, targetWidth, quality);
      const bytes = new Uint8Array(output.byteLength);
      bytes.set(output);
      const blob = new Blob([bytes], { type: "image/webp" });
```

with:

```tsx
    const startedAt = performance.now();
    try {
      const fileBytes = await file.arrayBuffer();
      const { bytes } = await run<ResizeRequestPayload, ResizeResult>("resize", {
        fileBytes,
        targetWidth,
        quality,
      });
      const blob = new Blob([bytes], { type: "image/webp" });
```

- [ ] **Step 6: Remove the now-duplicated pure helpers from the bottom of the file**

Delete these function declarations from the file (they now live in `./lib/image-batch`, imported in Step 2): `buildSummary`, `validateFile`, `uniqueName`, `formatBytes`, `buildOutputName`, and the standalone `type BatchSummary` declaration. Leave `readImageDimensions`, `paintDelay`, `normalizeError`, `renderSubline`, and all the `*Icon` components in place — those stay local to the component.

- [ ] **Step 7: Fix the default export**

Find, at the bottom of the file:

```tsx
export default App;
```

Delete this line — the component is now a named export (`export function ImageOptimizePlugin`) declared in Step 2.

- [ ] **Step 8: Add the barrel export**

`plugins/image-optimize/src/index.ts`:

```ts
export { ImageOptimizePlugin } from "./ImageOptimizePlugin";
```

- [ ] **Step 9: Typecheck**

Run: `cd plugins/image-optimize && bunx tsc --noEmit`
Expected: no errors. If any remain, they'll point at leftover references to the deleted `App`/`loadWasm`/inline-helper names — resolve by re-checking Steps 2-7 were applied fully.

- [ ] **Step 10: Manual verification (deferred to Task 11)**

This component can't be exercised standalone yet — it needs `apps/studio` to mount it. Task 11 includes the manual browser check that exercises this file end-to-end (drop an image, process it, download the result, confirm no network request carries file bytes).

- [ ] **Step 11: Commit**

```bash
git add plugins/image-optimize/src/ImageOptimizePlugin.tsx plugins/image-optimize/src/styles.css plugins/image-optimize/src/index.ts
git commit -m "feat: port image-optimize UI to call the resize Worker"
```

---

## Task 7: `plugins/ai-chat` scaffold — manifest

**Files:**
- Create: `plugins/ai-chat/package.json`
- Create: `plugins/ai-chat/tsconfig.json`
- Create: `plugins/ai-chat/vite.config.ts`
- Create: `plugins/ai-chat/manifest.json`
- Create: `plugins/ai-chat/src/manifest.ts`
- Create: `plugins/ai-chat/README.md`

**Interfaces:**
- Consumes: `parsePluginManifest` from `@repo/plugin-sdk` (Task 2)
- Produces: `aiChatManifest: PluginManifest` (default export of `src/manifest.ts`), consumed by `apps/studio`'s registry (Task 11) via `@repo/plugin-ai-chat/manifest.json`.

- [ ] **Step 1: Write the package manifest**

`plugins/ai-chat/package.json`:

```json
{
  "name": "@repo/plugin-ai-chat",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts",
    "./manifest.json": "./manifest.json",
    "./package.json": "./package.json"
  },
  "scripts": {
    "test": "vitest",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@mlc-ai/web-llm": "^0.2.84",
    "@repo/plugin-sdk": "workspace:*",
    "react": "^19.2.3",
    "react-dom": "^19.2.3"
  },
  "devDependencies": {
    "@repo/typescript-config": "workspace:*",
    "@types/react-dom": "^19.2.3",
    "@types/react": "^19.2.7",
    "@webgpu/types": "^0.1.71",
    "happy-dom": "^20.0.11",
    "typescript": "~6.0.2",
    "vitest": "~4.0.16"
  }
}
```

- [ ] **Step 2: Write tsconfig and vite config**

`plugins/ai-chat/tsconfig.json`:

```json
{
  "extends": "../../packages/typescript-config/react.jsonc",
  "compilerOptions": {
    "composite": true,
    "noEmit": true,
    "tsBuildInfoFile": "../../.cache/tsconfig/plugin-ai-chat.tsbuildinfo",
    "types": ["vite/client", "@webgpu/types"],
    "paths": {
      "@repo/plugin-sdk": ["../../packages/plugin-sdk"],
      "@repo/plugin-sdk/*": ["../../packages/plugin-sdk/*"]
    }
  },
  "include": ["**/*.ts", "**/*.tsx", "manifest.json"],
  "exclude": ["**/node_modules/**/*", "dist"],
  "references": [{ "path": "../../packages/plugin-sdk" }]
}
```

`plugins/ai-chat/vite.config.ts`:

```ts
import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    environment: "happy-dom",
  },
});
```

- [ ] **Step 3: Write the manifest**

`plugins/ai-chat/manifest.json`:

```json
{
  "id": "dev.dabang.ai.chat",
  "name": "AI Chat (Local)",
  "version": "0.1.0",
  "description": "Chat with a small language model entirely on-device via WebGPU. Requires a one-time model download; inference never leaves your browser.",
  "entry": "./src/AiChatPlugin.tsx",
  "permissions": [],
  "network": "model-download-only",
  "inputs": [],
  "outputs": [],
  "capabilities": ["chat", "streaming"]
}
```

`plugins/ai-chat/src/manifest.ts`:

```ts
import { parsePluginManifest } from "@repo/plugin-sdk";
import rawManifest from "../manifest.json";

export const aiChatManifest = parsePluginManifest(rawManifest);
```

- [ ] **Step 4: Write the README**

`plugins/ai-chat/README.md`:

```md
# AI Chat / Local (Dabang Local Studio plugin)

Runs a small LLM entirely in the browser via WebGPU, using
[`@mlc-ai/web-llm`](https://github.com/mlc-ai/web-llm). Ported from the
`dabang-local-ai` prototype.

Unlike `plugins/image-optimize`, this plugin does not use
`@repo/plugin-sdk`'s `usePluginWorker`/`PluginWorkerRequest` protocol —
`@mlc-ai/web-llm`'s `CreateWebWorkerMLCEngine` manages its own Worker and
message protocol internally. `src/llm.worker.ts` only needs to hand incoming
messages to WebLLM's own `WebWorkerMLCEngineHandler`.

"Local AI" does not mean "usable fully offline from the first page load": the
model weights (~1.4 GB for the default `Qwen3-0.6B-q4f16_1-MLC`) are only
fetched once the user explicitly clicks to load the model, and are cached by
the browser's Cache API afterward. Inference itself always runs on-device.
```

- [ ] **Step 5: Install and typecheck**

Run: `bun install && cd plugins/ai-chat && bunx tsc --noEmit`
Expected: no errors (some errors are expected here until Tasks 8-10 add the actual source files referenced by `manifest.json`'s `entry` — `tsc` doesn't resolve that string, so this step should already pass cleanly).

- [ ] **Step 6: Commit**

```bash
git add plugins/ai-chat/package.json plugins/ai-chat/tsconfig.json plugins/ai-chat/vite.config.ts plugins/ai-chat/manifest.json plugins/ai-chat/src/manifest.ts plugins/ai-chat/README.md
git commit -m "feat: scaffold ai-chat plugin manifest"
```

---

## Task 8: AI Chat display helpers (ported verbatim, pure, tested)

**Files:**
- Create: `plugins/ai-chat/src/lib/display.ts` (copied)
- Create: `plugins/ai-chat/src/lib/display.test.ts` (copied)

**Interfaces:**
- Consumes: nothing (pure string functions)
- Produces: `formatElapsed(seconds: number): string`, `translateLoadStatus(text: string): string`, `stripReasoning(text: string): string`, `friendlyError(error: unknown): string` — consumed by Task 10's `AiChatPlugin.tsx`.

These are copied verbatim — no adaptation needed, they have no dependency on the app shell or worker transport.

- [ ] **Step 1: Copy the files**

Run:

```bash
mkdir -p plugins/ai-chat/src/lib
SRC="/mnt/c/Users/dongp/Documents/Codex/2026-07-21/referenced-chatgpt-conversation-this-is-untrusted/outputs/dabang-local-ai/src/lib"
cp "$SRC/display.ts" plugins/ai-chat/src/lib/display.ts
cp "$SRC/display.test.ts" plugins/ai-chat/src/lib/display.test.ts
```

- [ ] **Step 2: Run the copied test to confirm it passes as-is**

Run: `cd plugins/ai-chat && bunx vitest run src/lib/display.test.ts`
Expected: PASS (4 tests) — this file was already passing in the source prototype and needed no code changes to port.

- [ ] **Step 3: Commit**

```bash
git add plugins/ai-chat/src/lib
git commit -m "feat: port ai-chat display helpers"
```

---

## Task 9: AI Chat config and Worker (ported verbatim)

**Files:**
- Create: `plugins/ai-chat/src/config.ts` (copied)
- Create: `plugins/ai-chat/src/llm.worker.ts` (copied)

**Interfaces:**
- Consumes: `WebWorkerMLCEngineHandler` from `@mlc-ai/web-llm` (Task 7's dependency)
- Produces: `MODEL_ID: string`, `MODEL_LABEL: string`, `MODEL_VRAM: string` (from `config.ts`); the worker entry file `llm.worker.ts`, consumed by Task 10's component via `new URL("./llm.worker.ts", import.meta.url)`.

- [ ] **Step 1: Copy the files verbatim**

Run:

```bash
SRC="/mnt/c/Users/dongp/Documents/Codex/2026-07-21/referenced-chatgpt-conversation-this-is-untrusted/outputs/dabang-local-ai/src"
cp "$SRC/config.ts" plugins/ai-chat/src/config.ts
cp "$SRC/llm.worker.ts" plugins/ai-chat/src/llm.worker.ts
```

No changes needed: both files are self-contained and path-independent (`config.ts` only exports constants; `llm.worker.ts` only wires `self.onmessage` to WebLLM's own handler).

- [ ] **Step 2: Typecheck**

Run: `cd plugins/ai-chat && bunx tsc --noEmit`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add plugins/ai-chat/src/config.ts plugins/ai-chat/src/llm.worker.ts
git commit -m "feat: port ai-chat model config and WebLLM worker"
```

---

## Task 10: AI Chat React component (ported, renamed export)

**Files:**
- Create: `plugins/ai-chat/src/AiChatPlugin.tsx` (adapted copy)
- Create: `plugins/ai-chat/src/styles.css` (copied)
- Create: `plugins/ai-chat/src/index.ts`

**Interfaces:**
- Consumes: `MODEL_ID`, `MODEL_LABEL`, `MODEL_VRAM` from `./config` (Task 9); `formatElapsed`, `friendlyError`, `stripReasoning`, `translateLoadStatus` from `./lib/display` (Task 8); implicitly loads `./llm.worker.ts` (Task 9) via `new Worker(new URL(...))`.
- Produces: `AiChatPlugin` (default export of `index.ts`), consumed by `apps/studio`'s `routes/ai-chat.tsx` (Task 11).

- [ ] **Step 1: Copy the source component and stylesheet**

Run:

```bash
SRC="/mnt/c/Users/dongp/Documents/Codex/2026-07-21/referenced-chatgpt-conversation-this-is-untrusted/outputs/dabang-local-ai/src"
cp "$SRC/App.tsx" plugins/ai-chat/src/AiChatPlugin.tsx
cp "$SRC/styles.css" plugins/ai-chat/src/styles.css
```

- [ ] **Step 2: Rename the component and drop the CSS side-import**

In `plugins/ai-chat/src/AiChatPlugin.tsx`, find:

```tsx
import { MODEL_ID, MODEL_LABEL, MODEL_VRAM } from './config'
import { formatElapsed, friendlyError, stripReasoning, translateLoadStatus } from './lib/display'
import './styles.css'

type EngineStatus = 'checking' | 'unsupported' | 'ready' | 'loading' | 'loaded' | 'error'
type CacheStatus = 'checking' | 'cached' | 'missing' | 'unknown'
type UiMessage = { id: string; role: 'user' | 'assistant'; content: string }
type DeviceInfo = { name: string; detail: string }

const SYSTEM_PROMPT = '你是 Dabang Local AI，一个运行在用户浏览器本地的中文助手。回答应准确、简洁、实用。当信息不足时明确说明，不编造事实。'
const STARTERS = ['用简单的话解释 WebGPU 是什么', '帮我制定今天的工作计划', '写一段产品发布介绍']
const createId = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`

function App() {
```

with:

```tsx
import { MODEL_ID, MODEL_LABEL, MODEL_VRAM } from './config'
import { formatElapsed, friendlyError, stripReasoning, translateLoadStatus } from './lib/display'

type EngineStatus = 'checking' | 'unsupported' | 'ready' | 'loading' | 'loaded' | 'error'
type CacheStatus = 'checking' | 'cached' | 'missing' | 'unknown'
type UiMessage = { id: string; role: 'user' | 'assistant'; content: string }
type DeviceInfo = { name: string; detail: string }

const SYSTEM_PROMPT = '你是 Dabang Local AI，一个运行在用户浏览器本地的中文助手。回答应准确、简洁、实用。当信息不足时明确说明，不编造事实。'
const STARTERS = ['用简单的话解释 WebGPU 是什么', '帮我制定今天的工作计划', '写一段产品发布介绍']
const createId = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`

export function AiChatPlugin() {
```

(The stylesheet is now imported once from `index.ts` in Step 4 instead, so `apps/studio` controls load order alongside its own global styles.)

- [ ] **Step 3: Fix the default export**

Find, at the bottom of the file:

```tsx
export default App
```

Delete this line — the component is now a named export (`export function AiChatPlugin`) declared in Step 2.

- [ ] **Step 4: Add the barrel export**

`plugins/ai-chat/src/index.ts`:

```ts
import "./styles.css";

export { AiChatPlugin } from "./AiChatPlugin";
```

- [ ] **Step 5: Typecheck**

Run: `cd plugins/ai-chat && bunx tsc --noEmit`
Expected: no errors.

- [ ] **Step 6: Manual verification (deferred to Task 11)**

Like Task 6, this needs `apps/studio` mounted to exercise in a browser — covered by Task 11's manual check (WebGPU detection, model load progress, one streamed reply, stop generation).

- [ ] **Step 7: Commit**

```bash
git add plugins/ai-chat/src/AiChatPlugin.tsx plugins/ai-chat/src/styles.css plugins/ai-chat/src/index.ts
git commit -m "feat: port ai-chat UI as AiChatPlugin"
```

---

## Task 11: `apps/studio` — shell, registry, routes, deploy config

**Files:**
- Modify: `package.json` (root scripts)
- Create: `apps/studio/package.json`
- Create: `apps/studio/tsconfig.json`
- Create: `apps/studio/vite.config.ts`
- Create: `apps/studio/wrangler.jsonc`
- Create: `apps/studio/postcss.config.js`
- Create: `apps/studio/tailwind.config.css` (copied, paths adjusted)
- Create: `apps/studio/styles/globals.css` (copied)
- Create: `apps/studio/global.d.ts`
- Create: `apps/studio/index.html`
- Create: `apps/studio/index.tsx`
- Create: `apps/studio/lib/plugin-registry.ts`
- Create: `apps/studio/lib/plugin-registry.test.ts`
- Create: `apps/studio/routes/__root.tsx`
- Create: `apps/studio/routes/index.tsx`
- Create: `apps/studio/routes/image-optimize.tsx`
- Create: `apps/studio/routes/ai-chat.tsx`

**Interfaces:**
- Consumes: `PluginManifest`, `parsePluginManifest` from `@repo/plugin-sdk`; `imageOptimizeManifest` from `@repo/plugin-image-optimize` (via `./manifest.json`, Task 3); `aiChatManifest` from `@repo/plugin-ai-chat` (via `./manifest.json`, Task 7); `ImageOptimizePlugin` from `@repo/plugin-image-optimize` (Task 6); `AiChatPlugin` from `@repo/plugin-ai-chat` (Task 10).
- Produces: the deployable `apps/studio` SPA. Nothing downstream in this plan depends on its exports — it's the leaf/host.

- [ ] **Step 1: Add root scripts**

In root `package.json`, after the `"app:deploy"` line, add:

```json
    "studio:dev": "bun --cwd apps/studio dev",
    "studio:build": "bun --cwd apps/studio build",
    "studio:test": "bun --cwd apps/studio test",
    "studio:deploy": "bun --cwd apps/studio deploy",
```

(`apps/*` is already globbed in `workspaces`, so no workspace-array edit is needed here — only `plugins/*` needed adding, done in Task 3.)

- [ ] **Step 2: Write package.json**

`apps/studio/package.json`:

```json
{
  "name": "@repo/studio",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite serve",
    "build": "vite build",
    "preview": "vite preview",
    "test": "vitest",
    "typecheck": "tsc --noEmit",
    "deploy": "wrangler deploy",
    "logs": "wrangler tail"
  },
  "dependencies": {
    "@repo/plugin-ai-chat": "workspace:*",
    "@repo/plugin-image-optimize": "workspace:*",
    "@repo/plugin-sdk": "workspace:*",
    "@repo/ui": "workspace:*",
    "@tanstack/react-router": "^1.144.0",
    "react-dom": "^19.2.3",
    "react": "^19.2.3"
  },
  "devDependencies": {
    "@repo/typescript-config": "workspace:*",
    "@tailwindcss/postcss": "^4.1.18",
    "@tanstack/router-plugin": "^1.145.2",
    "@types/react-dom": "^19.2.3",
    "@types/react": "^19.2.7",
    "@vitejs/plugin-react-swc": "^4.2.2",
    "autoprefixer": "^10.4.23",
    "happy-dom": "^20.0.11",
    "postcss": "^8.5.6",
    "tw-animate-css": "^1.4.0",
    "typescript": "~6.0.2",
    "vite-tsconfig-paths": "^6.0.3",
    "vite": "~7.3.0",
    "vitest": "~4.0.16",
    "wrangler": "^4.54.0"
  }
}
```

- [ ] **Step 3: Write tsconfig**

`apps/studio/tsconfig.json`:

```json
{
  "extends": "../../packages/typescript-config/react.jsonc",
  "compilerOptions": {
    "noEmit": true,
    "tsBuildInfoFile": "../../.cache/tsconfig/studio.tsbuildinfo",
    "paths": {
      "@/*": ["./*"],
      "@repo/plugin-ai-chat": ["../../plugins/ai-chat"],
      "@repo/plugin-ai-chat/*": ["../../plugins/ai-chat/*"],
      "@repo/plugin-image-optimize": ["../../plugins/image-optimize"],
      "@repo/plugin-image-optimize/*": ["../../plugins/image-optimize/*"],
      "@repo/plugin-sdk": ["../../packages/plugin-sdk"],
      "@repo/plugin-sdk/*": ["../../packages/plugin-sdk/*"],
      "@repo/ui": ["../../packages/ui"],
      "@repo/ui/*": ["../../packages/ui/*"]
    }
  },
  "include": ["**/*.ts", "**/*.tsx", "**/*.json", "./global.d.ts"],
  "exclude": ["**/dist/**/*", "**/node_modules/**/*"],
  "references": [
    { "path": "../../packages/plugin-sdk" },
    { "path": "../../plugins/image-optimize" },
    { "path": "../../plugins/ai-chat" },
    { "path": "../../packages/ui" }
  ]
}
```

`apps/studio/global.d.ts`:

```ts
import "vite/client";

declare module "*.css";
```

- [ ] **Step 4: Write vite config**

`apps/studio/vite.config.ts`:

```ts
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react-swc";
import { fileURLToPath } from "node:url";
import tsconfigPaths from "vite-tsconfig-paths";
import { defineProject } from "vitest/config";

export default defineProject({
  cacheDir: fileURLToPath(new URL("../../.cache/vite-studio", import.meta.url)),

  build: {
    rollupOptions: {
      output: {
        assetFileNames: "_studio/assets/[name]-[hash][extname]",
        chunkFileNames: "_studio/assets/[name]-[hash].js",
        entryFileNames: "_studio/assets/[name]-[hash].js",
      },
    },
  },

  css: {
    postcss: "./postcss.config.js",
  },

  plugins: [
    tsconfigPaths(),
    tanstackRouter({
      routesDirectory: "./routes",
      generatedRouteTree: "./lib/routeTree.gen.ts",
      routeFileIgnorePrefix: "-",
      quoteStyle: "single",
      semicolons: false,
      autoCodeSplitting: true,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any,
    react(),
  ],

  test: {
    cache: { dir: "../../.cache/vitest" },
    environment: "happy-dom",
  },
});
```

- [ ] **Step 5: Write the Cloudflare Workers deploy config**

`apps/studio/wrangler.jsonc`:

```jsonc
{
  "$schema": "../../node_modules/wrangler/config-schema.json",

  // [METADATA]
  "name": "dabang-dev-studio",
  "compatibility_date": "2025-08-15",
  "compatibility_flags": [],
  "workers_dev": false,

  // [ASSETS]
  // Serves the built local-tools SPA at app.dabang.dev. The admin SPA remains
  // available through the web worker at dabang.dev/admin via a service binding.
  "assets": {
    "directory": "./dist",
    "not_found_handling": "single-page-application"
  }
}
```

- [ ] **Step 6: Copy and adjust the Tailwind/PostCSS setup**

Run:

```bash
cp apps/app/postcss.config.js apps/studio/postcss.config.js
cp apps/app/tailwind.config.css apps/studio/tailwind.config.css
mkdir -p apps/studio/styles
cp apps/app/styles/globals.css apps/studio/styles/globals.css
```

In `apps/studio/tailwind.config.css`, find:

```css
/* Content paths for Tailwind to scan */
@source "./lib/**/*.{js,ts,jsx,tsx}";
@source "./routes/**/*.{js,ts,jsx,tsx}";
@source "./components/**/*.{js,ts,jsx,tsx}";
@source "./index.html";
@source "./index.tsx";
@source "../../packages/ui/components/**/*.{ts,tsx}";
@source "../../packages/ui/lib/**/*.{ts,tsx}";
@source "../../packages/ui/hooks/**/*.{ts,tsx}";
```

Replace with (studio has no `components/` directory of its own yet, and needs to scan the two plugin packages so their JSX class names aren't purged):

```css
/* Content paths for Tailwind to scan */
@source "./lib/**/*.{js,ts,jsx,tsx}";
@source "./routes/**/*.{js,ts,jsx,tsx}";
@source "./index.html";
@source "./index.tsx";
@source "../../packages/ui/components/**/*.{ts,tsx}";
@source "../../packages/ui/lib/**/*.{ts,tsx}";
@source "../../packages/ui/hooks/**/*.{ts,tsx}";
@source "../../plugins/image-optimize/src/**/*.{ts,tsx}";
@source "../../plugins/ai-chat/src/**/*.{ts,tsx}";
```

- [ ] **Step 7: Write the HTML entry and bootstrap**

`apps/studio/index.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Dabang Local Studio</title>
    <meta
      name="description"
      content="Private, composable tools that run where your files are."
    />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="icon" href="/favicon.ico" sizes="any" />
  </head>
  <body>
    <noscript>You need to enable JavaScript to run this app.</noscript>
    <div id="root"></div>
    <script type="module" src="/index.tsx"></script>
  </body>
</html>
```

`apps/studio/index.tsx`:

```tsx
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { routeTree } from "./lib/routeTree.gen";
import "./styles/globals.css";

const router = createRouter({ routeTree });

const container = document.getElementById("root");
const root = createRoot(container!);

root.render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);

if (import.meta.hot) {
  import.meta.hot.dispose(() => root.unmount());
}

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
```

- [ ] **Step 8: Write the failing registry test**

`apps/studio/lib/plugin-registry.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { buildRegistry } from "./plugin-registry";

function manifest(id: string) {
  return {
    id,
    name: "Fixture Plugin",
    version: "0.1.0",
    description: "Used only in tests.",
    entry: "./index.ts",
    permissions: [] as const,
    network: false,
    inputs: [] as const,
    outputs: [] as const,
    capabilities: [] as const,
  };
}

describe("buildRegistry", () => {
  it("returns a validated manifest per entry", () => {
    const registry = buildRegistry([manifest("a"), manifest("b")]);
    expect(registry.map((entry) => entry.id)).toEqual(["a", "b"]);
  });

  it("throws on a duplicate manifest id", () => {
    expect(() => buildRegistry([manifest("a"), manifest("a")])).toThrow(
      /Duplicate plugin manifest id: a/,
    );
  });
});
```

- [ ] **Step 9: Run it to verify it fails**

Run: `cd apps/studio && bunx vitest run lib/plugin-registry.test.ts`
Expected: FAIL — `Cannot find module './plugin-registry'`.

- [ ] **Step 10: Implement the registry**

`apps/studio/lib/plugin-registry.ts`:

```ts
import { parsePluginManifest, type PluginManifest } from "@repo/plugin-sdk";
import aiChatManifestRaw from "@repo/plugin-ai-chat/manifest.json";
import imageOptimizeManifestRaw from "@repo/plugin-image-optimize/manifest.json";

export function buildRegistry(rawManifests: unknown[]): PluginManifest[] {
  const manifests = rawManifests.map((entry) => parsePluginManifest(entry));
  const seen = new Set<string>();
  for (const manifest of manifests) {
    if (seen.has(manifest.id)) {
      throw new Error(`Duplicate plugin manifest id: ${manifest.id}`);
    }
    seen.add(manifest.id);
  }
  return manifests;
}

export const pluginRegistry: PluginManifest[] = buildRegistry([
  imageOptimizeManifestRaw,
  aiChatManifestRaw,
]);

export const pluginRoutes: Record<string, string> = {
  "dev.dabang.image.optimize": "/image-optimize",
  "dev.dabang.ai.chat": "/ai-chat",
};

export function describeNetwork(network: PluginManifest["network"]): string {
  if (network === false) return "No network access — files never leave this device.";
  if (network === "model-download-only")
    return "One-time model download, then fully on-device.";
  return "Requires network access.";
}
```

- [ ] **Step 11: Run it to verify it passes**

Run: `cd apps/studio && bunx vitest run lib/plugin-registry.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 12: Write the root layout**

`apps/studio/routes/__root.tsx`:

```tsx
import { createRootRoute, Outlet } from "@tanstack/react-router";

export const Route = createRootRoute({
  component: RootLayout,
});

function RootLayout() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <Outlet />
    </div>
  );
}
```

- [ ] **Step 13: Write the home route (plugin cards)**

`apps/studio/routes/index.tsx`:

```tsx
import { createFileRoute, Link } from "@tanstack/react-router";
import { describeNetwork, pluginRegistry, pluginRoutes } from "@/lib/plugin-registry";

export const Route = createFileRoute("/")({
  component: StudioHome,
});

function StudioHome() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-2xl font-semibold">Dabang Local Studio</h1>
      <p className="mt-2 text-muted-foreground">
        Private, composable tools that run where your files are.
      </p>
      <ul className="mt-8 grid gap-4 sm:grid-cols-2">
        {pluginRegistry.map((plugin) => (
          <li key={plugin.id} className="rounded-lg border p-4">
            <Link to={pluginRoutes[plugin.id]} className="block">
              <h2 className="font-medium">{plugin.name}</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {plugin.description}
              </p>
              <p className="mt-2 text-xs">{describeNetwork(plugin.network)}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
```

- [ ] **Step 14: Write the two plugin routes**

`apps/studio/routes/image-optimize.tsx`:

```tsx
import { createFileRoute } from "@tanstack/react-router";
import { ImageOptimizePlugin } from "@repo/plugin-image-optimize";

export const Route = createFileRoute("/image-optimize")({
  component: ImageOptimizePlugin,
});
```

`apps/studio/routes/ai-chat.tsx`:

```tsx
import { createFileRoute } from "@tanstack/react-router";
import { AiChatPlugin } from "@repo/plugin-ai-chat";

export const Route = createFileRoute("/ai-chat")({
  component: AiChatPlugin,
});
```

Because `tanstackRouter({ autoCodeSplitting: true })` (Step 4) splits each route file into its own chunk, neither plugin's Wasm/model code loads until its route is visited — satisfying spec PERF-002.

- [ ] **Step 15: Install, typecheck, and build**

Run: `bun install && cd apps/studio && bunx tsc --noEmit && bun run build`
Expected: no type errors; `dist/` is produced.

- [ ] **Step 16: Manual browser verification**

Run: `bun studio:dev` (from repo root), open the printed local URL.

Check, with browser dev tools open on the Network tab:
1. Home page shows two cards: "Image Optimize" (labeled "No network access — files never leave this device.") and "AI Chat (Local)" (labeled "One-time model download, then fully on-device.").
2. Open Image Optimize, drop a sample JPG/PNG, confirm it resizes to WebP, downloads individually and as a ZIP, and that no request in the Network tab carries the image's bytes to any origin.
3. Open AI Chat (requires a WebGPU-capable Chrome/Edge with hardware acceleration on): confirm the device/cache check runs, clicking "load model" shows download/init progress, and a sent message streams a response that can be stopped mid-generation.

- [ ] **Step 17: Run the full test suite from the repo root**

Run: `bun test`
Expected: all new test files pass (`plugin-sdk`, `image-optimize`'s batch helpers, `ai-chat`'s display helpers, `studio`'s registry) alongside any pre-existing suites.

- [ ] **Step 18: Commit**

```bash
git add package.json apps/studio
git commit -m "feat: add apps/studio shell hosting the image-optimize and ai-chat plugins"
```

---

## Task 12: Record the architecture decision

**Files:**
- Create: `docs/adr/002-dabang-local-studio-platform.md`

**Interfaces:**
- Consumes: nothing
- Produces: nothing (documentation only)

- [ ] **Step 1: Write the ADR**

`docs/adr/002-dabang-local-studio-platform.md`:

```md
# ADR-002 Dabang Local Studio As A Coexisting Product Line

**Status:** Accepted
**Date:** 2026-07-22
**Tags:** architecture, monorepo, plugins, wasm

## Problem

`Dabang.dev 产品战略与执行规划.md` describes a local-first, plugin-composable
file workspace ("Dabang Local") with a different audience, tech stack, and
trust model than this repo's existing SaaS starter kit (Hono + tRPC +
Cloudflare Workers + Drizzle + Better Auth). The strategy doc itself
recommends starting a fresh monorepo rather than building on top of the
throwaway prototype output directories the two existing prototypes
(`dabang-local-image`, `dabang-local-ai`) live in.

## Decision

Add Dabang Local as a new, coexisting product line inside this monorepo
rather than forking a separate repository: `apps/studio` (a public, no-auth
Vite/React SPA), `packages/plugin-sdk` (the manifest schema and Worker
protocol contract), and a new `plugins/` workspace root holding
`image-optimize` and `ai-chat`, ported from the two external prototypes.
`apps/app`/`apps/web`/`apps/api`/`apps/email` are untouched.

`image-optimize` receives the deeper integration (full plugin protocol,
Worker-isolated Wasm, batch queue) per the strategy doc's "one primary goal
at a time" principle. `ai-chat` is ported with the same manifest contract but
is visually labeled as an experimental/Labs-tier capability in the studio UI,
since the strategy doc places AI after tooling stabilizes but the project
owner explicitly asked for both prototypes to be integrated now.

The `image-optimize` plugin's Rust/Wasm core is vendored as a **prebuilt**
`wasm-bindgen` artifact rather than rebuilt in this repo or in CI, because no
Rust/`wasm-pack` toolchain is available in the environment this feature was
built in. The Rust source is carried alongside the prebuilt artifact with a
documented manual rebuild path.

## Alternatives Considered

1. **Fork a new `dabang-platform` repo**, exactly as the strategy doc's
   Monorepo 规划 section suggests. Rejected for this pass: the project owner
   wants both prototypes integrated into the existing repo now; a separate
   repo can still happen later without losing this work, since the plugin
   contract (`packages/plugin-sdk`) doesn't depend on which repo it lives in.
2. **Rewrite the whole repo onto pnpm + Turborepo + Cargo workspace**, per
   the doc's target tech stack. Rejected: would discard the working
   `apps/app`/`apps/web`/`apps/api`/`apps/email` product line for no benefit
   to this feature.
3. **Build the Rust/Wasm core in a GitHub Action** instead of vendoring a
   prebuilt binary. Deferred, not rejected — worth doing once someone needs
   to change `plugins/image-optimize/rust/src/lib.rs`; out of scope for
   standing up the plugin architecture itself.

## Consequences

- **Positive:** Both prototypes are no longer stranded in a
  "this-is-untrusted" output directory; the plugin manifest contract is
  proven end-to-end with a real Worker-isolated Wasm plugin and a real
  WebGPU/WebLLM plugin; existing product line and CI are untouched.
- **Negative/Risks:** `plugins/image-optimize`'s Wasm core can't be rebuilt
  by contributors without separately installing Rust + `wasm-pack`; this repo
  now hosts two materially different products (SaaS starter kit and
  local-first tool workspace) under one root, which increases the surface a
  new contributor has to orient in.

## Links

- Spec: `specs/004-dabang-local-studio/spec.md`
- Plan: `specs/004-dabang-local-studio/plan.md`
- Strategy doc: `Dabang.dev 产品战略与执行规划.md`
```

- [ ] **Step 2: Commit**

```bash
git add docs/adr/002-dabang-local-studio-platform.md
git commit -m "docs: add ADR for Dabang Local Studio as a coexisting product line"
```

---

## Task 13: Update top-level docs

**Files:**
- Modify: `CLAUDE.md` (Monorepo Structure section)
- Modify: `README.md` (if it documents the monorepo layout — verify before editing)

**Interfaces:**
- Consumes: nothing
- Produces: nothing (documentation only)

- [ ] **Step 1: Update `CLAUDE.md`'s Monorepo Structure section**

Find:

```md
## Monorepo Structure

- `apps/web/` - Marketing static website
- `apps/app/` - Main application SPA
- `apps/api/` - tRPC API server
- `apps/email/` - React Email templates for authentication emails
- `packages/core/` - Shared core utilities and WebSocket functionality
- `packages/ui/` - Shared UI components and shadcn/ui management scripts
- `db/` - Drizzle ORM schemas and migrations
- `infra/` - Terraform infrastructure configuration
- `docs/` - VitePress documentation site
- `scripts/` - Build and utility scripts
```

Replace with:

```md
## Monorepo Structure

- `apps/web/` - Marketing static website
- `apps/app/` - Main application SPA
- `apps/api/` - tRPC API server
- `apps/email/` - React Email templates for authentication emails
- `apps/studio/` - Dabang Local Studio: no-auth SPA hosting local-first, browser-only plugins (see `specs/004-dabang-local-studio/`)
- `packages/core/` - Shared core utilities and WebSocket functionality
- `packages/ui/` - Shared UI components and shadcn/ui management scripts
- `packages/plugin-sdk/` - Manifest schema and Worker protocol contract for Dabang Local Studio plugins
- `plugins/image-optimize/` - Rust/Wasm image resize + WebP plugin (Worker-isolated)
- `plugins/ai-chat/` - WebGPU/WebLLM local chat plugin
- `db/` - Drizzle ORM schemas and migrations
- `infra/` - Terraform infrastructure configuration
- `docs/` - VitePress documentation site
- `scripts/` - Build and utility scripts
```

- [ ] **Step 2: Check whether README.md needs the same update**

Run: `grep -n "Monorepo Structure\|apps/web\|apps/app" README.md`

If it lists the same directory structure, add the `apps/studio`, `packages/plugin-sdk`, `plugins/image-optimize`, and `plugins/ai-chat` lines there too, matching whatever format that section already uses. If it doesn't mention monorepo structure at all, skip this file.

- [ ] **Step 3: Add the new commands to `CLAUDE.md`'s Essential Commands block**

Find the `# Building` section's command list in `CLAUDE.md` and add, after `bun app:build`:

```md
bun studio:dev                 # Start Dabang Local Studio dev server
bun studio:build                # Build Dabang Local Studio
```

- [ ] **Step 4: Commit**

```bash
git add CLAUDE.md README.md
git commit -m "docs: document apps/studio, plugin-sdk, and plugins/ in monorepo structure"
```

---

## Self-Review Notes

- **Spec coverage:** FR-001/002/003 → Tasks 2, 3, 7, 11. FR-004 → Task 5. FR-005 → Task 3. FR-006 → Tasks 7-10. FR-007 → Task 11 (Step 13). FR-008/FR-009 → enforced by omission + Global Constraints + ADR (Task 12). FR-010/FR-011 → Task 11 (Steps 1, 5). FR-012 → Task 12. UX-001 → Task 11 (Step 6). UX-002 → Task 11 (Step 10/13, `describeNetwork`). UX-003 largely inherited from the ported markup (semantic labels, focus styles already present in the source `styles.css` files) — not independently re-verified by an automated test in this plan; flag for manual accessibility pass before public launch. PERF-001 relies on Task 5's Worker isolation (not benchmarked numerically in this plan). PERF-002 → Task 11 (`autoCodeSplitting`). PERF-003 is inherited verbatim from the ported `AiChatPlugin` progress UI.
- **Type consistency checked:** `usePluginWorker`'s `run<TPayload, TResult>` signature (Task 2) matches its two call sites — Task 6 calls `run<ResizeRequestPayload, ResizeResult>("resize", ...)`, and `protocol.ts`'s `ResizeRequestPayload`/`ResizeResult` (Task 5) match the worker's own use of those same type names. `PluginManifest`/`parsePluginManifest` (Task 2) are used with matching names across Tasks 3, 7, and 11. `pluginRoutes` keys in Task 11 match the `id` fields in both plugins' `manifest.json` exactly (`dev.dabang.image.optimize`, `dev.dabang.ai.chat`).
- **No placeholders:** every step either shows complete code or a concrete, verifiable shell command (`cp`, `mkdir`, `bun install`, `tsc --noEmit`, `vitest run`); no "TBD"/"similar to Task N"/"add appropriate error handling" phrasing was used.
