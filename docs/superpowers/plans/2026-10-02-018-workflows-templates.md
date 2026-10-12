# 018 Workflows & Templates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a workflow engine plus five free image-scenario templates (Amazon, TikTok Shop, Shopify, Xiaohongshu, YouTube) that run end-to-end in the browser, and replace the homepage "coming soon" cards with real entry points.

**Architecture:**
- A new pure package `@repo/workflow-core` holds four pieces: capability contracts (typed `bytes`/`image` ports with zod options), workflow validation, a per-file runner, and the template data.
- Pixel work goes through injected adapters (`Raster`, `Codecs`, `Segmenter`). Unit tests use fakes. The browser adapters (OffscreenCanvas, jsquash WebP) live in `@repo/workflow-core/browser`.
- A dedicated Studio Worker runs the pipeline. It reuses the existing `usePluginWorker` request/response protocol, with three requests: `prepare`, then `run` (one per file), and `cancel`.
- Background removal is extracted from the background-remover plugin into `@repo/segment-core` and loaded lazily only when a workflow needs it.

**Tech Stack:** Bun, TypeScript, React 19, TanStack Router file routes, zod 4, OffscreenCanvas, `@jsquash/webp`, onnxruntime-web (via segment-core), fflate (via image-core `buildZip`), Vitest + happy-dom.

**Spec:** `specs/018-workflows-templates/spec.md`. Read it first.

## Global Constraints

- Test command: **`bun run test <path>`**, never `bun test`. Results under `.claude/worktrees/` are stale copies; ignore them. 8 failures in `apps/studio/routes/models.test.tsx` pre-exist on main and are not ours.
- Before `apps/studio` typecheck run `cd packages/plugin-sdk && npx tsc -b` and `cd packages/watermark-core && npx tsc -b` (studio resolves their types from gitignored `dist/`). The only accepted studio typecheck error is the pre-existing `routes/models.test.tsx` TS2339.
- Code under `apps/studio` that tests import uses **relative imports, never `@/`** (the repo-root vitest run cannot resolve the alias). `vi.mock` paths must match.
- Worker code imports image-core only from `@repo/image-core/io` / `@repo/image-core/pixels`, never the root barrel (React Refresh preamble kills workers).
- Every capability `optionsSchema`: JSON-only, every field `.describe()`d in English, `z.toJSONSchema(schema)` must not throw (no `.transform`, no `z.custom`).
- Error codes (exact): `decode_failed`, `model_not_ready`, `size_limit_unreachable`, `invalid_workflow`, `unknown_capability`, `cancelled`, `internal_error`. Workers throw/post codes only; UI localizes.
- Encode quality range 0.5–1, step 0.05 when shrinking toward `maxBytes`; PNG ignores quality (one attempt).
- Pixel budget: reuse image-core `MAX_IMAGE_PIXELS` (30 000 000) and `MAX_IMAGE_SIDE` (10 000).
- No network requests unless a workflow contains `image.remove-background` and the user consented to the model download.
- Built-in templates run free; "复制并编辑" is a Pro upsell (free) / disabled "coming in 019" (Pro).
- All user-facing strings via `defineMessages` (en + zh). Named imports only; functions < ~50 lines; immutable updates; no `console.log`.
- Commit format: `<type>: <description>` + blank line + `Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>`.

## Review Focus

1. **Tiny or extreme-aspect sources** (e.g. 300×300 into Amazon, 4000×200 banner into 1:1 contain): output must never be 0-sized or exceed the pixel budget; small sources are not upscaled and get the "not upscaled" note. Tests: Task 2.
2. **PNG with `maxBytes`**: quality has no effect on PNG, so the shrink loop must not spin; it fails fast with `size_limit_unreachable`. Test: Task 3.
3. **Cancel between files and mid-file**: already-finished results stay downloadable, the running item becomes `cancelled`, later items stay `pending`, and a new run can start afterwards. Tests: Task 4 (runner) and Task 9 (hook).
4. **Background toggle on, model not yet downloaded / download refused**: running must not start silently without the model; refusing turns the toggle off and the template still runs. Test: Task 9.
5. **Unknown `/workflows/$templateId`** and **a Worker crash mid-batch**: show "template not found" with a back link; a crash marks unfinished items `internal_error` and allows re-run. Tests: Task 11 and Task 9.

---

## File Map

| Path | Responsibility |
|---|---|
| `packages/workflow-core/src/kinds.ts` | `bytes` / `image` port values |
| `packages/workflow-core/src/errors.ts` | error codes, `failure()`, `codeOf()` |
| `packages/workflow-core/src/capability.ts` | `Capability`, adapters (`Raster`, `Codecs`, `Segmenter`), `defineCapability` |
| `packages/workflow-core/src/workflow.ts` | workflow schema, `validateWorkflow` |
| `packages/workflow-core/src/geometry.ts` | pure `planFit`, `planResize`, `aspectRatio` |
| `packages/workflow-core/src/capabilities/*.ts` | decode, fit, resize, encode, remove-background |
| `packages/workflow-core/src/registry.ts` | `capabilityRegistry` |
| `packages/workflow-core/src/runner.ts` | `runFile`, `runBatch` |
| `packages/workflow-core/src/templates/*.ts` | 5 templates, `effectiveWorkflow`, `WORKFLOW_TEMPLATES` |
| `packages/workflow-core/src/browser/*.ts` | canvas raster + browser codecs |
| `packages/segment-core/src/*` | moved from background-remover: config, errors, preprocess, postprocess, mask, session, cutout |
| `apps/studio/workers/workflow-handler.ts` | testable prepare/run/cancel logic |
| `apps/studio/workers/workflow.worker.ts` | thin `onmessage` wrapper |
| `apps/studio/lib/workflows/*.ts` | messages, step descriptions, model hook, run hook, filenames |
| `apps/studio/components/workflows/*.tsx` | list, run page, step list, queue, background toggle |
| `apps/studio/routes/workflows/{index,$templateId}.tsx` | file routes |

---

### Task 1: workflow-core package, contracts and validation

**Files:**
- Create: `packages/workflow-core/{package.json,tsconfig.json,vite.config.ts,index.ts}`
- Create: `packages/workflow-core/src/{kinds,errors,capability,workflow}.ts`
- Test: `packages/workflow-core/src/workflow.test.ts`, `packages/workflow-core/src/errors.test.ts`

**Interfaces:**
- Produces:
  - `Kind = "bytes" | "image"`, `BytesValue`, `ImageValue`, `AnyValue`, `KindValue<K>`
  - `WORKFLOW_ERROR_CODES`, `WorkflowErrorCode`, `failure(code): Error`, `codeOf(error: unknown): WorkflowErrorCode`
  - `Rect`, `ImageFormat`, `Raster`, `Codecs`, `Segmenter`, `Resources`, `RunContext`, `Capability<I,O,Opt>`, `AnyCapability`, `defineCapability()`
  - `workflowSchema`, `Workflow`, `WorkflowStep`, `Registry`, `ResolvedStep`, `ValidationResult`, `validateWorkflow(input, registry)`

- [ ] **Step 1: Scaffold the package**

`packages/workflow-core/package.json`:

```json
{
  "name": "@repo/workflow-core",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./index.ts",
    "./browser": "./browser.ts",
    "./package.json": "./package.json"
  },
  "scripts": {
    "test": "vitest",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@repo/image-core": "workspace:*",
    "zod": "^4.3.4"
  },
  "devDependencies": {
    "@repo/typescript-config": "workspace:*",
    "happy-dom": "^20.0.11",
    "typescript": "~6.0.2",
    "vitest": "~4.0.16"
  }
}
```

`packages/workflow-core/tsconfig.json` (same shape as `packages/model-core/tsconfig.json`):

```json
{
  "extends": "../typescript-config/react.jsonc",
  "compilerOptions": {
    "composite": true,
    "declaration": true,
    "emitDeclarationOnly": true,
    "outDir": "./dist",
    "rootDir": "./",
    "tsBuildInfoFile": "../../.cache/tsconfig/workflow-core.tsbuildinfo"
  },
  "include": ["**/*.ts", "**/*.tsx"],
  "exclude": ["**/node_modules/**/*", "dist"],
  "references": [{ "path": "../image-core" }]
}
```

`packages/workflow-core/vite.config.ts`:

```ts
import { defineProject } from "vitest/config";

export default defineProject({
  test: { environment: "happy-dom" },
});
```

Then run `bun install` at the repo root so the workspace link exists. Commit `bun.lock` with this task.

- [ ] **Step 2: Write `kinds.ts`, `errors.ts`, `capability.ts`**

```ts
// packages/workflow-core/src/kinds.ts
import type { Pixels } from "@repo/image-core/pixels";

export type Kind = "bytes" | "image";

export type BytesValue = {
  kind: "bytes";
  name: string;
  mime: string;
  data: Uint8Array<ArrayBuffer>;
};

export type ImageValue = {
  kind: "image";
  name: string;
  pixels: Pixels;
  /** True once a resize kept a source smaller than the target (never upscaled). */
  upscaleSkipped: boolean;
};

export type AnyValue = BytesValue | ImageValue;
export type KindValue<K extends Kind> = K extends "bytes" ? BytesValue : ImageValue;
```

```ts
// packages/workflow-core/src/errors.ts
export const WORKFLOW_ERROR_CODES = [
  "decode_failed",
  "model_not_ready",
  "size_limit_unreachable",
  "invalid_workflow",
  "unknown_capability",
  "cancelled",
  "internal_error",
] as const;
export type WorkflowErrorCode = (typeof WORKFLOW_ERROR_CODES)[number];

// Only the message string survives postMessage, so codes travel as a prefixed message.
const PREFIX = "wf:";

export function failure(code: WorkflowErrorCode): Error {
  return new Error(`${PREFIX}${code}`);
}

export function codeOf(error: unknown): WorkflowErrorCode {
  if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
  const message = error instanceof Error ? error.message : String(error);
  const code = message.startsWith(PREFIX) ? message.slice(PREFIX.length) : "";
  return (WORKFLOW_ERROR_CODES as readonly string[]).includes(code)
    ? (code as WorkflowErrorCode)
    : "internal_error";
}
```

```ts
// packages/workflow-core/src/capability.ts
import type { ZodType } from "zod";
import type { Pixels } from "@repo/image-core/pixels";
import type { AnyValue, Kind, KindValue } from "./kinds";

export type ImageFormat = "jpeg" | "png" | "webp";
export type Rect = { x: number; y: number; width: number; height: number };

/** Pixel compositing, injected so capabilities stay testable without a canvas. */
export type Raster = {
  compose(input: {
    source: Pixels;
    sourceRect: Rect;
    width: number;
    height: number;
    drawRect: Rect;
    /** "#rrggbb" fill painted first, or null for a transparent canvas. */
    background: string | null;
  }): Promise<Pixels>;
};

export type Codecs = {
  decode(data: Uint8Array<ArrayBuffer>, mime: string): Promise<{ pixels: Pixels; clamped: boolean }>;
  encode(
    pixels: Pixels,
    format: ImageFormat,
    options: { quality: number; background: string },
  ): Promise<Uint8Array<ArrayBuffer>>;
};

export type Segmenter = { cutout(pixels: Pixels): Promise<Pixels> };

export type Resources = { raster: Raster; codecs: Codecs; segmenter: Segmenter | null };
export type RunContext = { signal: AbortSignal; resources: Resources };

export type Capability<I extends Kind, O extends Kind, Opt> = {
  id: string;
  input: I;
  output: O;
  optionsSchema: ZodType<Opt>;
  run(value: KindValue<I>, options: Opt, ctx: RunContext): Promise<KindValue<O>>;
};

export type AnyCapability = {
  id: string;
  input: Kind;
  output: Kind;
  optionsSchema: ZodType<unknown>;
  run(value: AnyValue, options: unknown, ctx: RunContext): Promise<AnyValue>;
};

// Erases the generics for the registry. Sound because validateWorkflow only ever
// passes a capability values of its declared input kind and options its schema accepted.
export function defineCapability<I extends Kind, O extends Kind, Opt>(
  capability: Capability<I, O, Opt>,
): AnyCapability {
  return capability as unknown as AnyCapability;
}
```

- [ ] **Step 3: Write the failing tests**

```ts
// packages/workflow-core/src/errors.test.ts
import { describe, expect, it } from "vitest";
import { codeOf, failure } from "./errors";

describe("workflow errors", () => {
  it("round-trips a code through an Error message", () => {
    expect(codeOf(failure("decode_failed"))).toBe("decode_failed");
  });
  it("maps AbortError to cancelled", () => {
    expect(codeOf(new DOMException("x", "AbortError"))).toBe("cancelled");
  });
  it.each([new Error("boom"), "string", null, new Error("wf:not_a_code")])(
    "maps unknown %j to internal_error",
    (error) => {
      expect(codeOf(error)).toBe("internal_error");
    },
  );
});
```

```ts
// packages/workflow-core/src/workflow.test.ts
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { defineCapability, type AnyCapability } from "./capability";
import { validateWorkflow, type Registry } from "./workflow";

const passthrough = <I extends "bytes" | "image", O extends "bytes" | "image">(
  id: string,
  input: I,
  output: O,
): AnyCapability =>
  defineCapability({
    id,
    input,
    output,
    optionsSchema: z.object({ n: z.number().min(0).describe("n") }),
    run: async (value) => value as never,
  });

const registry: Registry = new Map(
  [
    passthrough("a.decode", "bytes", "image"),
    passthrough("a.edit", "image", "image"),
    passthrough("a.encode", "image", "bytes"),
  ].map((c) => [c.id, c]),
);

const workflow = (steps: { capability: string; options: unknown }[]) => ({
  id: "w",
  version: 1,
  name: "W",
  steps,
});
const step = (capability: string, options: unknown = { n: 1 }) => ({ capability, options });

describe("validateWorkflow", () => {
  it("accepts a well-typed chain and returns parsed options", () => {
    const result = validateWorkflow(
      workflow([step("a.decode"), step("a.edit"), step("a.encode")]),
      registry,
    );
    expect(result.ok && result.steps.map((s) => s.capability.id)).toEqual([
      "a.decode",
      "a.edit",
      "a.encode",
    ]);
  });

  it.each([
    ["not an object", null, null],
    ["no steps", workflow([]), null],
    ["first step not bytes", workflow([step("a.edit"), step("a.encode")]), 0],
    ["broken chain", workflow([step("a.decode"), step("a.decode")]), 1],
    ["ends with image", workflow([step("a.decode"), step("a.edit")]), 1],
    ["bad options", workflow([step("a.decode", { n: -1 }), step("a.encode")]), 0],
  ])("rejects %s as invalid_workflow", (_label, input, stepIndex) => {
    expect(validateWorkflow(input, registry)).toEqual({
      ok: false,
      code: "invalid_workflow",
      stepIndex,
    });
  });

  it("reports unknown capabilities with their index", () => {
    expect(validateWorkflow(workflow([step("a.decode"), step("nope")]), registry)).toEqual({
      ok: false,
      code: "unknown_capability",
      stepIndex: 1,
    });
  });
});
```

- [ ] **Step 4: Run the tests to verify they fail**

Run: `bun run test packages/workflow-core`. Expected: FAIL (`./workflow` missing).

- [ ] **Step 5: Implement `workflow.ts`**

```ts
// packages/workflow-core/src/workflow.ts
import { z } from "zod";
import type { AnyCapability } from "./capability";
import type { Kind } from "./kinds";

export const workflowSchema = z.object({
  id: z.string().min(1).max(80),
  version: z.literal(1),
  name: z.string().min(1).max(80),
  steps: z
    .array(z.object({ capability: z.string().min(1), options: z.unknown() }))
    .min(1)
    .max(20),
});
export type Workflow = z.infer<typeof workflowSchema>;
export type WorkflowStep = Workflow["steps"][number];

export type Registry = ReadonlyMap<string, AnyCapability>;
export type ResolvedStep = { capability: AnyCapability; options: unknown };
export type ValidationResult =
  | { ok: true; steps: ResolvedStep[] }
  | { ok: false; code: "invalid_workflow" | "unknown_capability"; stepIndex: number | null };

const invalid = (stepIndex: number | null): ValidationResult => ({
  ok: false,
  code: "invalid_workflow",
  stepIndex,
});

/** Parses the workflow and checks that every step's input kind matches the previous output. */
export function validateWorkflow(input: unknown, registry: Registry): ValidationResult {
  const parsed = workflowSchema.safeParse(input);
  if (!parsed.success) return invalid(null);

  const steps: ResolvedStep[] = [];
  let expected: Kind = "bytes";
  for (const [index, step] of parsed.data.steps.entries()) {
    const capability = registry.get(step.capability);
    if (!capability) return { ok: false, code: "unknown_capability", stepIndex: index };
    if (capability.input !== expected) return invalid(index);
    const options = capability.optionsSchema.safeParse(step.options);
    if (!options.success) return invalid(index);
    steps.push({ capability, options: options.data });
    expected = capability.output;
  }
  return expected === "bytes" ? { ok: true, steps } : invalid(steps.length - 1);
}
```

`packages/workflow-core/index.ts` (later tasks extend this barrel):

```ts
export type { AnyValue, BytesValue, ImageValue, Kind, KindValue } from "./src/kinds";
export { WORKFLOW_ERROR_CODES, codeOf, failure } from "./src/errors";
export type { WorkflowErrorCode } from "./src/errors";
export { defineCapability } from "./src/capability";
export type {
  AnyCapability,
  Capability,
  Codecs,
  ImageFormat,
  Raster,
  Rect,
  Resources,
  RunContext,
  Segmenter,
} from "./src/capability";
export { validateWorkflow, workflowSchema } from "./src/workflow";
export type { Registry, ResolvedStep, ValidationResult, Workflow, WorkflowStep } from "./src/workflow";
```

- [ ] **Step 6: Run the tests and typecheck**

Run: `bun run test packages/workflow-core`. Expected: PASS.
Run: `cd packages/workflow-core && bun run typecheck`. Expected: clean.

- [ ] **Step 7: Commit**

```bash
git add packages/workflow-core bun.lock
git commit -m "feat: add workflow-core contracts and workflow validation"
```

---

### Task 2: Geometry, `image.fit` and `image.resize`

**Files:**
- Create: `packages/workflow-core/src/geometry.ts`, `src/capabilities/fit.ts`, `src/capabilities/resize.ts`
- Create: `packages/workflow-core/src/test-support/fakes.ts`
- Test: `src/geometry.test.ts`, `src/capabilities/fit.test.ts`, `src/capabilities/resize.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `ASPECTS`, `Aspect`, `aspectRatio(aspect): number`
  - `FitPlan = { width; height; sourceRect: Rect; drawRect: Rect }`, `planFit(srcW, srcH, { aspect, mode, marginPct }): FitPlan`
  - `ResizePlan = { width; height; skipped: boolean }`, `planResize(w, h, { longSide, upscale }): ResizePlan`
  - `fitCapability` (id `image.fit`), `resizeCapability` (id `image.resize`)
  - test fakes: `fakePixels(w, h)`, `fakeRaster()` recording calls, `fakeCodecs(opts)`, `fakeResources(overrides?)`, `imageValue(w, h)`

- [ ] **Step 1: Write test fakes**

```ts
// packages/workflow-core/src/test-support/fakes.ts
import type { Pixels } from "@repo/image-core/pixels";
import type { Codecs, Raster, Resources } from "../capability";
import type { ImageValue } from "../kinds";

export function fakePixels(width: number, height: number): Pixels {
  // 1 byte buffer: the fakes only track dimensions, real pixel data is browser-verified.
  return { data: new Uint8ClampedArray(4) as Uint8ClampedArray<ArrayBuffer>, width, height };
}

export function imageValue(width: number, height: number): ImageValue {
  return { kind: "image", name: "photo.jpg", pixels: fakePixels(width, height), upscaleSkipped: false };
}

export type ComposeCall = Parameters<Raster["compose"]>[0];

export function fakeRaster(): Raster & { calls: ComposeCall[] } {
  const calls: ComposeCall[] = [];
  return {
    calls,
    async compose(input) {
      calls.push(input);
      return fakePixels(input.width, input.height);
    },
  };
}

/** Encoded size shrinks linearly with quality: bytesAtFull * quality. */
export function fakeCodecs(options: { decodeTo?: [number, number]; bytesAtFull?: number; failDecode?: boolean } = {}): Codecs & { encodeCalls: { format: string; quality: number; background: string }[] } {
  const encodeCalls: { format: string; quality: number; background: string }[] = [];
  return {
    encodeCalls,
    async decode() {
      if (options.failDecode) throw new Error("bad image");
      const [w, h] = options.decodeTo ?? [3000, 2000];
      return { pixels: fakePixels(w, h), clamped: false };
    },
    async encode(_pixels, format, { quality, background }) {
      encodeCalls.push({ format, quality, background });
      const size = Math.round((options.bytesAtFull ?? 1000) * (format === "png" ? 1 : quality));
      return new Uint8Array(size);
    },
  };
}

export function fakeResources(overrides: Partial<Resources> = {}): Resources {
  return { raster: fakeRaster(), codecs: fakeCodecs(), segmenter: null, ...overrides };
}
```

- [ ] **Step 2: Write the failing geometry tests**

```ts
// packages/workflow-core/src/geometry.test.ts
import { MAX_IMAGE_PIXELS } from "@repo/image-core/io";
import { describe, expect, it } from "vitest";
import { aspectRatio, planFit, planResize } from "./geometry";

describe("aspectRatio", () => {
  it.each([["1:1", 1], ["3:4", 0.75], ["4:3", 4 / 3], ["16:9", 16 / 9], ["9:16", 9 / 16]] as const)(
    "%s", (aspect, ratio) => expect(aspectRatio(aspect)).toBeCloseTo(ratio),
  );
});

describe("planFit cover", () => {
  it("crops a landscape source to a centered square", () => {
    expect(planFit(3000, 2000, { aspect: "1:1", mode: "cover", marginPct: 0 })).toEqual({
      width: 2000, height: 2000,
      sourceRect: { x: 500, y: 0, width: 2000, height: 2000 },
      drawRect: { x: 0, y: 0, width: 2000, height: 2000 },
    });
  });
  it("crops a portrait source to 16:9", () => {
    const plan = planFit(1000, 2000, { aspect: "16:9", mode: "cover", marginPct: 0 });
    expect(plan.sourceRect).toEqual({ x: 0, y: 718, width: 1000, height: 563 });
    expect(plan.width / plan.height).toBeCloseTo(16 / 9, 1);
  });
});

describe("planFit contain", () => {
  it("pads a landscape source to a square with no margin", () => {
    expect(planFit(3000, 2000, { aspect: "1:1", mode: "contain", marginPct: 0 })).toEqual({
      width: 3000, height: 3000,
      sourceRect: { x: 0, y: 0, width: 3000, height: 2000 },
      drawRect: { x: 0, y: 500, width: 3000, height: 2000 },
    });
  });
  it("leaves the requested margin on the limiting side", () => {
    const plan = planFit(1000, 1000, { aspect: "1:1", mode: "contain", marginPct: 7.5 });
    // 1000 / (1 - 0.15) = 1176.47 → 1176; (1176 - 1000) / 2 = 88
    expect(plan.width).toBe(1176);
    expect(plan.drawRect).toEqual({ x: 88, y: 88, width: 1000, height: 1000 });
  });
  it("handles an extreme banner without zero-sized output", () => {
    const plan = planFit(4000, 200, { aspect: "1:1", mode: "contain", marginPct: 5 });
    expect(plan.width).toBe(plan.height);
    expect(plan.drawRect.height).toBeGreaterThan(0);
  });
  it("scales everything down to stay inside the pixel budget", () => {
    const plan = planFit(6000, 5000, { aspect: "16:9", mode: "contain", marginPct: 20 });
    expect(plan.width * plan.height).toBeLessThanOrEqual(MAX_IMAGE_PIXELS);
    expect(plan.drawRect.width).toBeLessThan(6000);
  });
});

describe("planResize", () => {
  it("scales the long side down", () => {
    expect(planResize(3000, 2000, { longSide: 1500, upscale: false })).toEqual({ width: 1500, height: 1000, skipped: false });
  });
  it("keeps a smaller source and flags it when upscale is off", () => {
    expect(planResize(300, 300, { longSide: 2000, upscale: false })).toEqual({ width: 300, height: 300, skipped: true });
  });
  it("upscales when allowed", () => {
    expect(planResize(300, 150, { longSide: 600, upscale: true })).toEqual({ width: 600, height: 300, skipped: false });
  });
  it("never returns a zero dimension", () => {
    expect(planResize(10000, 1, { longSide: 100, upscale: false }).height).toBe(1);
  });
});
```

- [ ] **Step 3: Run and verify failure**: `bun run test packages/workflow-core/src/geometry.test.ts` → FAIL.

- [ ] **Step 4: Implement `geometry.ts`**

```ts
// packages/workflow-core/src/geometry.ts
import { MAX_IMAGE_PIXELS, MAX_IMAGE_SIDE } from "@repo/image-core/io";
import type { Rect } from "./capability";

export const ASPECTS = ["1:1", "3:4", "4:3", "16:9", "9:16"] as const;
export type Aspect = (typeof ASPECTS)[number];
export type FitMode = "cover" | "contain";
export type FitPlan = { width: number; height: number; sourceRect: Rect; drawRect: Rect };
export type ResizePlan = { width: number; height: number; skipped: boolean };

export function aspectRatio(aspect: Aspect): number {
  const [w, h] = aspect.split(":").map(Number);
  return w / h;
}

function full(width: number, height: number): Rect {
  return { x: 0, y: 0, width, height };
}

function planCover(srcW: number, srcH: number, ratio: number): FitPlan {
  const wide = srcW / srcH > ratio;
  const width = wide ? Math.max(1, Math.round(srcH * ratio)) : srcW;
  const height = wide ? srcH : Math.max(1, Math.round(srcW / ratio));
  const sourceRect = {
    x: Math.floor((srcW - width) / 2),
    y: Math.floor((srcH - height) / 2),
    width,
    height,
  };
  return { width, height, sourceRect, drawRect: full(width, height) };
}

function planContain(srcW: number, srcH: number, ratio: number, marginPct: number): FitPlan {
  const inner = 1 - (2 * marginPct) / 100;
  const width = Math.round(Math.max(srcW / inner, (srcH * ratio) / inner));
  const height = Math.max(1, Math.round(width / ratio));
  return {
    width,
    height,
    sourceRect: full(srcW, srcH),
    drawRect: {
      x: Math.round((width - srcW) / 2),
      y: Math.round((height - srcH) / 2),
      width: srcW,
      height: srcH,
    },
  };
}

// Padding can push a budget-sized source past the budget; shrink the whole plan uniformly.
function withinBudget(plan: FitPlan): FitPlan {
  const scale = Math.min(
    1,
    Math.sqrt(MAX_IMAGE_PIXELS / (plan.width * plan.height)),
    MAX_IMAGE_SIDE / Math.max(plan.width, plan.height),
  );
  if (scale >= 1) return plan;
  const s = (n: number) => Math.max(1, Math.floor(n * scale));
  return {
    width: s(plan.width),
    height: s(plan.height),
    sourceRect: plan.sourceRect,
    drawRect: {
      x: Math.floor(plan.drawRect.x * scale),
      y: Math.floor(plan.drawRect.y * scale),
      width: s(plan.drawRect.width),
      height: s(plan.drawRect.height),
    },
  };
}

export function planFit(
  srcW: number,
  srcH: number,
  options: { aspect: Aspect; mode: FitMode; marginPct: number },
): FitPlan {
  const ratio = aspectRatio(options.aspect);
  const plan =
    options.mode === "cover"
      ? planCover(srcW, srcH, ratio)
      : planContain(srcW, srcH, ratio, options.marginPct);
  return withinBudget(plan);
}

export function planResize(
  width: number,
  height: number,
  options: { longSide: number; upscale: boolean },
): ResizePlan {
  const long = Math.max(width, height);
  if (long <= options.longSide && !options.upscale) {
    return { width, height, skipped: long < options.longSide };
  }
  const scale = options.longSide / long;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    skipped: false,
  };
}
```

Arithmetic check for the literals above: `round(1000 / (16/9)) = round(562.5) = 563`, `floor((2000 - 563) / 2) = 718`. If a literal disagrees with the formula, recompute by hand — never bend the formula to a literal.

- [ ] **Step 5: Write the failing capability tests**

```ts
// packages/workflow-core/src/capabilities/fit.test.ts
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { fakeRaster, fakeResources, imageValue } from "../test-support/fakes";
import { fitCapability } from "./fit";

const ctx = (raster = fakeRaster()) => ({ signal: new AbortController().signal, resources: fakeResources({ raster }) });

describe("image.fit", () => {
  it("composes with the plan and a white background", async () => {
    const raster = fakeRaster();
    const out = await fitCapability.run(
      imageValue(3000, 2000),
      { aspect: "1:1", mode: "contain", background: "#ffffff", marginPct: 0 },
      ctx(raster),
    );
    expect(out.kind === "image" && [out.pixels.width, out.pixels.height]).toEqual([3000, 3000]);
    expect(raster.calls[0]).toMatchObject({ background: "#ffffff", drawRect: { y: 500 } });
  });
  it("passes null background for transparent", async () => {
    const raster = fakeRaster();
    await fitCapability.run(imageValue(100, 100), { aspect: "1:1", mode: "contain", background: "transparent", marginPct: 0 }, ctx(raster));
    expect(raster.calls[0]?.background).toBeNull();
  });
  it("rejects bad options and exports JSON Schema", () => {
    expect(fitCapability.optionsSchema.safeParse({ aspect: "2:1", mode: "cover", background: "#fff", marginPct: 0 }).success).toBe(false);
    expect(() => z.toJSONSchema(fitCapability.optionsSchema)).not.toThrow();
  });
});
```

```ts
// packages/workflow-core/src/capabilities/resize.test.ts
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { fakeRaster, fakeResources, imageValue } from "../test-support/fakes";
import { resizeCapability } from "./resize";

const ctx = (raster = fakeRaster()) => ({ signal: new AbortController().signal, resources: fakeResources({ raster }) });

describe("image.resize", () => {
  it("scales via the raster", async () => {
    const raster = fakeRaster();
    const out = await resizeCapability.run(imageValue(4000, 3000), { longSide: 2000, upscale: false }, ctx(raster));
    expect(out.kind === "image" && [out.pixels.width, out.pixels.height]).toEqual([2000, 1500]);
    expect(raster.calls).toHaveLength(1);
  });
  it("returns the same pixels and flags upscaleSkipped for small sources", async () => {
    const raster = fakeRaster();
    const input = imageValue(300, 300);
    const out = await resizeCapability.run(input, { longSide: 2000, upscale: false }, ctx(raster));
    expect(raster.calls).toHaveLength(0);
    expect(out.kind === "image" && out.pixels).toBe(input.pixels);
    expect(out.kind === "image" && out.upscaleSkipped).toBe(true);
  });
  it("exports JSON Schema", () => {
    expect(() => z.toJSONSchema(resizeCapability.optionsSchema)).not.toThrow();
  });
});
```

- [ ] **Step 6: Implement the capabilities**

```ts
// packages/workflow-core/src/capabilities/fit.ts
import { z } from "zod";
import { defineCapability } from "../capability";
import { ASPECTS, planFit } from "../geometry";

export const fitOptionsSchema = z
  .object({
    aspect: z.enum(ASPECTS).describe("Target aspect ratio, width:height."),
    mode: z
      .enum(["cover", "contain"])
      .describe("cover crops to the ratio; contain pads around the whole image."),
    background: z
      .union([z.string().regex(/^#[0-9a-fA-F]{6}$/), z.literal("transparent")])
      .describe("Padding colour for contain, as #rrggbb, or transparent."),
    marginPct: z
      .number()
      .min(0)
      .max(20)
      .describe("contain only: empty margin on each side, as a percentage of the canvas."),
  })
  .describe("Fit the image to an aspect ratio by cropping or padding.");
export type FitOptions = z.infer<typeof fitOptionsSchema>;

export const fitCapability = defineCapability<"image", "image", FitOptions>({
  id: "image.fit",
  input: "image",
  output: "image",
  optionsSchema: fitOptionsSchema,
  async run(value, options, ctx) {
    const plan = planFit(value.pixels.width, value.pixels.height, options);
    const pixels = await ctx.resources.raster.compose({
      source: value.pixels,
      sourceRect: plan.sourceRect,
      width: plan.width,
      height: plan.height,
      drawRect: plan.drawRect,
      background: options.background === "transparent" ? null : options.background,
    });
    return { ...value, pixels };
  },
});
```

```ts
// packages/workflow-core/src/capabilities/resize.ts
import { z } from "zod";
import { defineCapability } from "../capability";
import { planResize } from "../geometry";

export const resizeOptionsSchema = z
  .object({
    longSide: z.number().int().min(64).max(8192).describe("Target length of the longer side, in pixels."),
    upscale: z.boolean().describe("Enlarge images smaller than the target. Off keeps them as-is."),
  })
  .describe("Resize so the longer side matches the target.");
export type ResizeOptions = z.infer<typeof resizeOptionsSchema>;

export const resizeCapability = defineCapability<"image", "image", ResizeOptions>({
  id: "image.resize",
  input: "image",
  output: "image",
  optionsSchema: resizeOptionsSchema,
  async run(value, options, ctx) {
    const { width, height } = value.pixels;
    const plan = planResize(width, height, options);
    const upscaleSkipped = value.upscaleSkipped || plan.skipped;
    if (plan.width === width && plan.height === height) return { ...value, upscaleSkipped };
    const pixels = await ctx.resources.raster.compose({
      source: value.pixels,
      sourceRect: { x: 0, y: 0, width, height },
      width: plan.width,
      height: plan.height,
      drawRect: { x: 0, y: 0, width: plan.width, height: plan.height },
      background: null,
    });
    return { ...value, pixels, upscaleSkipped };
  },
});
```

The `run` in each `defineCapability` call reads `value.pixels`. TS infers the `KindValue<"image">` param from the explicit generics.

- [ ] **Step 7: Run tests** — `bun run test packages/workflow-core`, then `cd packages/workflow-core && bun run typecheck`. Expected: PASS, clean.

- [ ] **Step 8: Commit**

```bash
git add packages/workflow-core
git commit -m "feat: add fit and resize workflow capabilities"
```

---

### Task 3: `image.decode` and `image.encode` (with size limit)

**Files:**
- Create: `packages/workflow-core/src/capabilities/decode.ts`, `src/capabilities/encode.ts`, `src/filename.ts`
- Test: `src/capabilities/decode.test.ts`, `src/capabilities/encode.test.ts`, `src/filename.test.ts`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces:
  - `decodeCapability` (id `image.decode`)
  - `encodeCapability` (id `image.encode`), `encodeOptionsSchema`, `MIN_QUALITY = 0.5`, `QUALITY_STEP = 0.05`
  - `encodeWithLimit(encodeAt: (q: number) => Promise<Uint8Array<ArrayBuffer>>, quality: number, maxBytes: number | undefined, qualityAware: boolean): Promise<Uint8Array<ArrayBuffer>>`
  - `FORMAT_INFO: Record<ImageFormat, { mime: string; ext: string }>`, `baseName(name): string`, `withExtension(name, ext): string`

- [ ] **Step 1: Write the failing tests**

```ts
// packages/workflow-core/src/filename.test.ts
import { describe, expect, it } from "vitest";
import { baseName, withExtension } from "./filename";

describe("filename", () => {
  it.each([["a.jpg", "a"], ["a.b.png", "a.b"], ["noext", "noext"], [".hidden", ".hidden"]])("baseName(%s)", (name, base) => {
    expect(baseName(name)).toBe(base);
  });
  it("swaps the extension", () => expect(withExtension("photo.HEIC.jpeg", "webp")).toBe("photo.HEIC.webp"));
});
```

```ts
// packages/workflow-core/src/capabilities/decode.test.ts
import { describe, expect, it } from "vitest";
import { codeOf } from "../errors";
import { fakeCodecs, fakeResources } from "../test-support/fakes";
import { decodeCapability } from "./decode";

const bytes = { kind: "bytes" as const, name: "a.jpg", mime: "image/jpeg", data: new Uint8Array(4) };
const ctx = (codecs = fakeCodecs()) => ({ signal: new AbortController().signal, resources: fakeResources({ codecs }) });

describe("image.decode", () => {
  it("decodes bytes into an image value", async () => {
    const out = await decodeCapability.run(bytes, {}, ctx(fakeCodecs({ decodeTo: [640, 480] })));
    expect(out).toMatchObject({ kind: "image", name: "a.jpg", upscaleSkipped: false, pixels: { width: 640, height: 480 } });
  });
  it("maps any decoder error to decode_failed", async () => {
    await expect(decodeCapability.run(bytes, {}, ctx(fakeCodecs({ failDecode: true })))).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "decode_failed",
    );
  });
});
```

```ts
// packages/workflow-core/src/capabilities/encode.test.ts
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { codeOf } from "../errors";
import { fakeCodecs, fakeResources, imageValue } from "../test-support/fakes";
import { encodeCapability, encodeWithLimit } from "./encode";

const ctx = (codecs = fakeCodecs()) => ({ signal: new AbortController().signal, resources: fakeResources({ codecs }) });

describe("encodeWithLimit", () => {
  const sized = (bytesAtFull: number) => async (q: number) => new Uint8Array(Math.round(bytesAtFull * q));

  it("returns the first attempt when there is no limit", async () => {
    expect((await encodeWithLimit(sized(1000), 0.9, undefined, true)).byteLength).toBe(900);
  });
  it("steps quality down by 0.05 until it fits", async () => {
    const attempts: number[] = [];
    const out = await encodeWithLimit(async (q) => (attempts.push(q), new Uint8Array(Math.round(1000 * q))), 0.9, 760, true);
    expect(out.byteLength).toBeLessThanOrEqual(760);
    expect(attempts).toEqual([0.9, 0.85, 0.8, 0.75]);
  });
  it("fails with size_limit_unreachable below the minimum quality", async () => {
    await expect(encodeWithLimit(sized(1000), 0.9, 100, true)).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "size_limit_unreachable",
    );
  });
  it("tries quality-unaware formats exactly once", async () => {
    let calls = 0;
    await expect(
      encodeWithLimit(async () => (calls++, new Uint8Array(1000)), 0.9, 10, false),
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === "size_limit_unreachable");
    expect(calls).toBe(1);
  });
});

describe("image.encode", () => {
  it("encodes JPEG with the background and renames the file", async () => {
    const codecs = fakeCodecs();
    const out = await encodeCapability.run(imageValue(10, 10), { format: "jpeg", quality: 0.9, background: "#ffffff" }, ctx(codecs));
    expect(out).toMatchObject({ kind: "bytes", name: "photo.jpg", mime: "image/jpeg" });
    expect(codecs.encodeCalls[0]).toEqual({ format: "jpeg", quality: 0.9, background: "#ffffff" });
  });
  it.each([["png", "image/png", "photo.png"], ["webp", "image/webp", "photo.webp"]] as const)(
    "%s output", async (format, mime, name) => {
      const out = await encodeCapability.run(imageValue(10, 10), { format, quality: 0.9, background: "#ffffff" }, ctx());
      expect(out).toMatchObject({ mime, name });
    },
  );
  it("PNG with an unreachable maxBytes fails fast", async () => {
    const codecs = fakeCodecs({ bytesAtFull: 5000 });
    await expect(
      encodeCapability.run(imageValue(10, 10), { format: "png", quality: 1, background: "#ffffff", maxBytes: 100 }, ctx(codecs)),
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === "size_limit_unreachable");
    expect(codecs.encodeCalls).toHaveLength(1);
  });
  it("exports JSON Schema and rejects quality below 0.5", () => {
    expect(() => z.toJSONSchema(encodeCapability.optionsSchema)).not.toThrow();
    expect(encodeCapability.optionsSchema.safeParse({ format: "jpeg", quality: 0.4, background: "#ffffff" }).success).toBe(false);
  });
});
```

- [ ] **Step 2: Run and verify failure** — `bun run test packages/workflow-core` → FAIL (modules missing).

- [ ] **Step 3: Implement**

```ts
// packages/workflow-core/src/filename.ts
import type { ImageFormat } from "./capability";

export const FORMAT_INFO: Record<ImageFormat, { mime: string; ext: string }> = {
  jpeg: { mime: "image/jpeg", ext: "jpg" },
  png: { mime: "image/png", ext: "png" },
  webp: { mime: "image/webp", ext: "webp" },
};

export function baseName(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

export function withExtension(name: string, ext: string): string {
  return `${baseName(name)}.${ext}`;
}
```

```ts
// packages/workflow-core/src/capabilities/decode.ts
import { z } from "zod";
import { defineCapability } from "../capability";
import { failure } from "../errors";

export const decodeCapability = defineCapability<"bytes", "image", Record<string, never>>({
  id: "image.decode",
  input: "bytes",
  output: "image",
  optionsSchema: z.object({}).describe("Decode an image file into pixels.") as z.ZodType<Record<string, never>>,
  async run(value, _options, ctx) {
    try {
      const { pixels } = await ctx.resources.codecs.decode(value.data, value.mime);
      return { kind: "image", name: value.name, pixels, upscaleSkipped: false };
    } catch {
      throw failure("decode_failed");
    }
  },
});
```

```ts
// packages/workflow-core/src/capabilities/encode.ts
import { z } from "zod";
import { defineCapability } from "../capability";
import { failure } from "../errors";
import { FORMAT_INFO, withExtension } from "../filename";

export const MIN_QUALITY = 0.5;
export const QUALITY_STEP = 0.05;

export const encodeOptionsSchema = z
  .object({
    format: z.enum(["jpeg", "png", "webp"]).describe("Output file format."),
    quality: z.number().min(MIN_QUALITY).max(1).describe("Lossy quality from 0.5 to 1; ignored for PNG."),
    background: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .describe("Colour behind transparent pixels for JPEG, as #rrggbb."),
    maxBytes: z
      .number()
      .int()
      .positive()
      .optional()
      .describe("Upper bound on the output size; quality is lowered step by step to fit."),
  })
  .describe("Encode pixels into an image file. Metadata such as EXIF is not carried over.");
export type EncodeOptions = z.infer<typeof encodeOptionsSchema>;

export async function encodeWithLimit(
  encodeAt: (quality: number) => Promise<Uint8Array<ArrayBuffer>>,
  quality: number,
  maxBytes: number | undefined,
  qualityAware: boolean,
): Promise<Uint8Array<ArrayBuffer>> {
  let current = quality;
  for (;;) {
    const bytes = await encodeAt(current);
    if (maxBytes === undefined || bytes.byteLength <= maxBytes) return bytes;
    // Rounded to avoid 0.8500000001-style drift skipping the 0.5 floor.
    const next = Math.round((current - QUALITY_STEP) * 100) / 100;
    if (!qualityAware || next < MIN_QUALITY) throw failure("size_limit_unreachable");
    current = next;
  }
}

export const encodeCapability = defineCapability<"image", "bytes", EncodeOptions>({
  id: "image.encode",
  input: "image",
  output: "bytes",
  optionsSchema: encodeOptionsSchema,
  async run(value, options, ctx) {
    const info = FORMAT_INFO[options.format];
    const data = await encodeWithLimit(
      (quality) =>
        ctx.resources.codecs.encode(value.pixels, options.format, {
          quality,
          background: options.background,
        }),
      options.quality,
      options.maxBytes,
      options.format !== "png",
    );
    return { kind: "bytes", name: withExtension(value.name, info.ext), mime: info.mime, data };
  },
});
```

If the `z.object({}) as z.ZodType<Record<string, never>>` cast fails to typecheck, use `Record<string, unknown>` as the options type instead. Behavior is identical.

- [ ] **Step 4: Run tests and typecheck** → PASS / clean.

- [ ] **Step 5: Commit**

```bash
git add packages/workflow-core
git commit -m "feat: add decode and encode capabilities with size limit"
```

---

### Task 4: Runner and registry

**Files:**
- Create: `packages/workflow-core/src/runner.ts`, `src/registry.ts`
- Modify: `packages/workflow-core/index.ts`
- Test: `src/runner.test.ts`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
  - `FileInput = { name; mime; data: Uint8Array<ArrayBuffer> }`
  - `FileResult = { name; mime; bytes: Uint8Array<ArrayBuffer>; width; height; upscaleSkipped }`
  - `runFile(steps, file, ctx, onStep?: (index, count) => void): Promise<FileResult>`
  - `ItemStatus = "pending" | "running" | "done" | "failed" | "cancelled"`, `BatchEvent = { index; status; result?: FileResult; error?: WorkflowErrorCode }`
  - `runBatch<F>(files, execute: (file: F, index: number) => Promise<FileResult>, { signal, onItem }): Promise<void>`
  - `capabilityRegistry: Registry`. It holds decode, fit, resize and encode; Task 6 adds remove-background.

- [ ] **Step 1: Write the failing tests**

```ts
// packages/workflow-core/src/runner.test.ts
import { describe, expect, it, vi } from "vitest";
import { codeOf, failure } from "./errors";
import { capabilityRegistry } from "./registry";
import { runBatch, runFile, type BatchEvent, type FileResult } from "./runner";
import { fakeCodecs, fakeResources } from "./test-support/fakes";
import { validateWorkflow } from "./workflow";

const workflow = {
  id: "t",
  version: 1,
  name: "T",
  steps: [
    { capability: "image.decode", options: {} },
    { capability: "image.fit", options: { aspect: "1:1", mode: "contain", background: "#ffffff", marginPct: 0 } },
    { capability: "image.resize", options: { longSide: 1000, upscale: false } },
    { capability: "image.encode", options: { format: "jpeg", quality: 0.9, background: "#ffffff" } },
  ],
};
const resolved = () => {
  const result = validateWorkflow(workflow, capabilityRegistry);
  if (!result.ok) throw new Error("fixture invalid");
  return result.steps;
};
const file = { name: "shoe.png", mime: "image/png", data: new Uint8Array(8) };

describe("runFile", () => {
  it("runs every step and reports the final size", async () => {
    const onStep = vi.fn();
    const result = await runFile(resolved(), file, { signal: new AbortController().signal, resources: fakeResources() }, onStep);
    expect(result).toMatchObject({ name: "shoe.jpg", mime: "image/jpeg", width: 1000, height: 1000, upscaleSkipped: false });
    expect(onStep.mock.calls).toEqual([[0, 4], [1, 4], [2, 4], [3, 4]]);
  });
  it("stops at a step boundary when aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(runFile(resolved(), file, { signal: controller.signal, resources: fakeResources() })).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "cancelled",
    );
  });
  it("carries upscaleSkipped for small sources", async () => {
    const resources = fakeResources({ codecs: fakeCodecs({ decodeTo: [300, 300] }) });
    const result = await runFile(resolved(), file, { signal: new AbortController().signal, resources });
    expect(result).toMatchObject({ width: 300, height: 300, upscaleSkipped: true });
  });
});

describe("runBatch", () => {
  const ok = (name: string): FileResult => ({ name, mime: "image/jpeg", bytes: new Uint8Array(1), width: 1, height: 1, upscaleSkipped: false });

  it("continues after a failed file", async () => {
    const events: BatchEvent[] = [];
    await runBatch(["a", "b", "c"], async (f) => {
      if (f === "b") throw failure("decode_failed");
      return ok(f);
    }, { signal: new AbortController().signal, onItem: (e) => events.push(e) });
    expect(events.map((e) => [e.index, e.status, e.error])).toEqual([
      [0, "running", undefined], [0, "done", undefined],
      [1, "running", undefined], [1, "failed", "decode_failed"],
      [2, "running", undefined], [2, "done", undefined],
    ]);
  });

  it("marks the running file cancelled and leaves later files untouched", async () => {
    const controller = new AbortController();
    const events: BatchEvent[] = [];
    await runBatch(["a", "b", "c"], async (f) => {
      if (f === "b") {
        controller.abort();
        throw failure("cancelled");
      }
      return ok(f);
    }, { signal: controller.signal, onItem: (e) => events.push(e) });
    expect(events.filter((e) => e.status !== "running").map((e) => [e.index, e.status])).toEqual([[0, "done"], [1, "cancelled"]]);
    expect(events.some((e) => e.index === 2)).toBe(false);
  });
});
```

- [ ] **Step 2: Run and verify failure.**

- [ ] **Step 3: Implement**

```ts
// packages/workflow-core/src/runner.ts
import type { RunContext } from "./capability";
import { codeOf, failure, type WorkflowErrorCode } from "./errors";
import type { AnyValue } from "./kinds";
import type { ResolvedStep } from "./workflow";

export type FileInput = { name: string; mime: string; data: Uint8Array<ArrayBuffer> };
export type FileResult = {
  name: string;
  mime: string;
  bytes: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
  upscaleSkipped: boolean;
};
export type ItemStatus = "pending" | "running" | "done" | "failed" | "cancelled";
export type BatchEvent = {
  index: number;
  status: ItemStatus;
  result?: FileResult;
  error?: WorkflowErrorCode;
};

export async function runFile(
  steps: readonly ResolvedStep[],
  file: FileInput,
  ctx: RunContext,
  onStep?: (index: number, count: number) => void,
): Promise<FileResult> {
  let value: AnyValue = { kind: "bytes", ...file };
  let size = { width: 0, height: 0 };
  let upscaleSkipped = false;
  for (const [index, step] of steps.entries()) {
    if (ctx.signal.aborted) throw failure("cancelled");
    onStep?.(index, steps.length);
    value = await step.capability.run(value, step.options, ctx);
    if (value.kind === "image") {
      size = { width: value.pixels.width, height: value.pixels.height };
      upscaleSkipped = value.upscaleSkipped;
    }
  }
  if (value.kind !== "bytes") throw failure("invalid_workflow");
  return { name: value.name, mime: value.mime, bytes: value.data, ...size, upscaleSkipped };
}

/** One file at a time keeps peak memory at a single decoded image. */
export async function runBatch<F>(
  files: readonly F[],
  execute: (file: F, index: number) => Promise<FileResult>,
  options: { signal: AbortSignal; onItem(event: BatchEvent): void },
): Promise<void> {
  for (const [index, file] of files.entries()) {
    if (options.signal.aborted) return;
    options.onItem({ index, status: "running" });
    try {
      const result = await execute(file, index);
      options.onItem({ index, status: "done", result });
    } catch (error) {
      const code = codeOf(error);
      options.onItem({ index, status: code === "cancelled" ? "cancelled" : "failed", error: code });
    }
  }
}
```

```ts
// packages/workflow-core/src/registry.ts
import type { AnyCapability } from "./capability";
import { decodeCapability } from "./capabilities/decode";
import { encodeCapability } from "./capabilities/encode";
import { fitCapability } from "./capabilities/fit";
import { resizeCapability } from "./capabilities/resize";
import type { Registry } from "./workflow";

const CAPABILITIES: readonly AnyCapability[] = [
  decodeCapability,
  fitCapability,
  resizeCapability,
  encodeCapability,
];

export const capabilityRegistry: Registry = new Map(CAPABILITIES.map((c) => [c.id, c]));
```

Append to `packages/workflow-core/index.ts`:

```ts
export { capabilityRegistry } from "./src/registry";
export { runBatch, runFile } from "./src/runner";
export type { BatchEvent, FileInput, FileResult, ItemStatus } from "./src/runner";
export { FORMAT_INFO, baseName, withExtension } from "./src/filename";
export { ASPECTS, aspectRatio, planFit, planResize } from "./src/geometry";
export type { Aspect } from "./src/geometry";
```

- [ ] **Step 4: Run tests and typecheck** → PASS / clean.

- [ ] **Step 5: Commit**

```bash
git add packages/workflow-core
git commit -m "feat: add workflow runner and capability registry"
```

---

### Task 5: Templates and `effectiveWorkflow`

**Files:**
- Create: `packages/workflow-core/src/templates/{types,amazon-main,tiktok-shop,shopify-product,xiaohongshu-note,youtube-thumbnail,index,effective}.ts`
- Modify: `packages/workflow-core/index.ts`
- Test: `src/templates/templates.test.ts`, `src/templates/effective.test.ts`

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces:
  - `Localized = { en: string; zh: string }`
  - `WorkflowTemplate = { id; slug; name: Localized; description: Localized; platformNote: Localized; sourceUrl; supportsBackgroundRemoval: boolean; summary: { aspect: string; size: string; format: string }; workflow: Workflow }`
  - `WORKFLOW_TEMPLATES: readonly WorkflowTemplate[]`, `findTemplate(id): WorkflowTemplate | null`
  - `REMOVE_BACKGROUND_STEP = { capability: "image.remove-background", options: {} }`
  - `effectiveWorkflow(template, { removeBackground: boolean }): Workflow`

- [ ] **Step 1: Write the template data**

```ts
// packages/workflow-core/src/templates/types.ts
import type { Workflow } from "../workflow";

export type Localized = { en: string; zh: string };

export type WorkflowTemplate = {
  id: string;
  slug: string;
  name: Localized;
  description: Localized;
  platformNote: Localized;
  /** Where the platform spec came from; re-verify against official docs before launch (spec FR-016). */
  sourceUrl: string;
  supportsBackgroundRemoval: boolean;
  summary: { aspect: string; size: string; format: string };
  workflow: Workflow;
};
```

```ts
// packages/workflow-core/src/templates/amazon-main.ts
import type { WorkflowTemplate } from "./types";

export const amazonMain: WorkflowTemplate = {
  id: "amazon-main",
  slug: "amazon",
  name: { en: "Amazon listing images", zh: "亚马逊商品详情图" },
  description: {
    en: "Pure white background, square, product filling about 85% of the frame.",
    zh: "纯白背景、正方形，主体约占画面 85%。",
  },
  platformNote: {
    en: "Main image: RGB 255 white, longest side ≥ 1000 px (2000 recommended), JPEG preferred.",
    zh: "主图：纯白 RGB 255，最长边 ≥1000px（推荐 2000），优先 JPEG。",
  },
  sourceUrl: "https://www.sellerlabs.com/blog/amazon-product-image-requirements-2026/",
  supportsBackgroundRemoval: true,
  summary: { aspect: "1:1", size: "2000×2000", format: "JPEG" },
  workflow: {
    id: "amazon-main",
    version: 1,
    name: "Amazon listing images",
    steps: [
      { capability: "image.decode", options: {} },
      { capability: "image.fit", options: { aspect: "1:1", mode: "contain", background: "#ffffff", marginPct: 7.5 } },
      { capability: "image.resize", options: { longSide: 2000, upscale: false } },
      { capability: "image.encode", options: { format: "jpeg", quality: 0.9, background: "#ffffff" } },
    ],
  },
};
```

Create the other four the same way, each in its own file with these exact values:

| File / export | id, slug | name en / zh | supportsBackgroundRemoval | fit options | resize longSide | encode options | summary | sourceUrl |
|---|---|---|---|---|---|---|---|---|
| `tiktok-shop.ts` / `tiktokShop` | `tiktok-shop`, `tiktok-shop` | "TikTok Shop product images" / "TikTok Shop 商品图" | true | 1:1 contain `#ffffff` margin 5 | 1200 | jpeg 0.9 `#ffffff` maxBytes 5000000 | 1:1, 1200×1200, JPEG | https://www.pixel-prep.com/blog/tiktok-shop-product-image-requirements-2026 |
| `shopify-product.ts` / `shopifyProduct` | `shopify-product`, `shopify` | "Shopify product photos" / "Shopify 商品照片" | true | 1:1 contain `#ffffff` margin 5 | 2048 | jpeg 0.85 `#ffffff` | 1:1, 2048×2048, JPEG | https://pixc.com/blog/shopify-image-sizes-guide/ |
| `xiaohongshu-note.ts` / `xiaohongshuNote` | `xiaohongshu-note`, `xiaohongshu` | "Xiaohongshu post images" / "小红书笔记配图" | false | 3:4 cover `#ffffff` margin 0 | 1440 | jpeg 0.9 `#ffffff` | 3:4, 1080×1440, JPEG | https://www.cardcrafter.cn/blog/xiaohongshu-image-size-faq |
| `youtube-thumbnail.ts` / `youtubeThumbnail` | `youtube-thumbnail`, `youtube` | "YouTube thumbnails" / "YouTube 缩略图" | false | 16:9 cover `#ffffff` margin 0 | 1280 | jpeg 0.9 `#ffffff` maxBytes 2000000 | 16:9, 1280×720, JPEG | https://thumbnailtest.com/guides/youtube-thumbnail-size/ |

Write `description` and `platformNote` (en + zh) from the spec FR-016 table's 依据 column. Examples:
- TikTok: "1:1, at least 600 px (800+ recommended), JPG/PNG up to 5 MB." / "1:1，≥600px（推荐 ≥800），JPG/PNG ≤5MB。"
- YouTube: "1280×720, under 2 MB." / "1280×720，小于 2MB。"

Every template's `workflow.id` equals its template `id`, and `workflow.name` equals `name.en`.

```ts
// packages/workflow-core/src/templates/index.ts
import { amazonMain } from "./amazon-main";
import { shopifyProduct } from "./shopify-product";
import { tiktokShop } from "./tiktok-shop";
import type { WorkflowTemplate } from "./types";
import { xiaohongshuNote } from "./xiaohongshu-note";
import { youtubeThumbnail } from "./youtube-thumbnail";

// Order matches the homepage chips.
export const WORKFLOW_TEMPLATES: readonly WorkflowTemplate[] = [
  tiktokShop,
  amazonMain,
  shopifyProduct,
  xiaohongshuNote,
  youtubeThumbnail,
];

export function findTemplate(id: string): WorkflowTemplate | null {
  return WORKFLOW_TEMPLATES.find((template) => template.id === id) ?? null;
}
```

```ts
// packages/workflow-core/src/templates/effective.ts
import type { Workflow } from "../workflow";
import type { WorkflowTemplate } from "./types";

export const REMOVE_BACKGROUND_STEP = { capability: "image.remove-background", options: {} } as const;

/** The workflow actually run: the template plus the user's toggles. Never mutates the template. */
export function effectiveWorkflow(
  template: WorkflowTemplate,
  toggles: { removeBackground: boolean },
): Workflow {
  if (!toggles.removeBackground || !template.supportsBackgroundRemoval) return template.workflow;
  const steps = template.workflow.steps.flatMap((step) =>
    step.capability === "image.decode" ? [step, REMOVE_BACKGROUND_STEP] : [step],
  );
  return { ...template.workflow, steps };
}
```

- [ ] **Step 2: Write the tests**

```ts
// packages/workflow-core/src/templates/templates.test.ts
import { describe, expect, it } from "vitest";
import { capabilityRegistry } from "../registry";
import { runFile } from "../runner";
import { fakeCodecs, fakeResources } from "../test-support/fakes";
import { validateWorkflow } from "../workflow";
import { WORKFLOW_TEMPLATES, findTemplate } from "./index";

const file = { name: "p.jpg", mime: "image/jpeg", data: new Uint8Array(4) };
const expected: Record<string, [number, number, string]> = {
  "amazon-main": [2000, 2000, "image/jpeg"],
  "tiktok-shop": [1200, 1200, "image/jpeg"],
  "shopify-product": [2048, 2048, "image/jpeg"],
  "xiaohongshu-note": [1080, 1440, "image/jpeg"],
  "youtube-thumbnail": [1280, 720, "image/jpeg"],
};

describe("built-in templates", () => {
  it("has unique ids and slugs", () => {
    expect(new Set(WORKFLOW_TEMPLATES.map((t) => t.id)).size).toBe(WORKFLOW_TEMPLATES.length);
    expect(new Set(WORKFLOW_TEMPLATES.map((t) => t.slug)).size).toBe(WORKFLOW_TEMPLATES.length);
  });

  it.each(WORKFLOW_TEMPLATES.map((t) => [t.id, t] as const))("%s validates and yields the documented size", async (id, template) => {
    const result = validateWorkflow(template.workflow, capabilityRegistry);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const out = await runFile(result.steps, file, {
      signal: new AbortController().signal,
      resources: fakeResources({ codecs: fakeCodecs({ decodeTo: [4000, 3000] }) }),
    });
    const [w, h, mime] = expected[id]!;
    expect([out.width, out.height, out.mime]).toEqual([w, h, mime]);
  });

  it("YouTube lowers quality to stay under 2 MB", async () => {
    const template = findTemplate("youtube-thumbnail")!;
    const result = validateWorkflow(template.workflow, capabilityRegistry);
    if (!result.ok) throw new Error("invalid");
    const codecs = fakeCodecs({ bytesAtFull: 2_400_000 });
    const out = await runFile(result.steps, file, { signal: new AbortController().signal, resources: fakeResources({ codecs }) });
    expect(out.bytes.byteLength).toBeLessThanOrEqual(2_000_000);
    expect(codecs.encodeCalls.at(-1)?.quality).toBeLessThan(0.9);
  });

  it("findTemplate returns null for unknown ids", () => {
    expect(findTemplate("nope")).toBeNull();
  });
});
```

```ts
// packages/workflow-core/src/templates/effective.test.ts
import { describe, expect, it } from "vitest";
import { effectiveWorkflow } from "./effective";
import { findTemplate } from "./index";

describe("effectiveWorkflow", () => {
  const amazon = findTemplate("amazon-main")!;
  it("inserts background removal right after decode when toggled on", () => {
    expect(effectiveWorkflow(amazon, { removeBackground: true }).steps.map((s) => s.capability)).toEqual([
      "image.decode", "image.remove-background", "image.fit", "image.resize", "image.encode",
    ]);
  });
  it("returns the template workflow unchanged when off", () => {
    expect(effectiveWorkflow(amazon, { removeBackground: false })).toBe(amazon.workflow);
  });
  it("ignores the toggle for templates without support", () => {
    const youtube = findTemplate("youtube-thumbnail")!;
    expect(effectiveWorkflow(youtube, { removeBackground: true })).toBe(youtube.workflow);
  });
  it("does not mutate the template", () => {
    const before = JSON.stringify(amazon.workflow);
    effectiveWorkflow(amazon, { removeBackground: true });
    expect(JSON.stringify(amazon.workflow)).toBe(before);
  });
});
```

The "inserts background removal" test only checks capability ids. The remove-background capability is registered in Task 6, so do not validate the effective workflow here.

- [ ] **Step 3: Run tests (RED → write files → GREEN), then typecheck.**

Append to `index.ts`:

```ts
export { WORKFLOW_TEMPLATES, findTemplate } from "./src/templates/index";
export { REMOVE_BACKGROUND_STEP, effectiveWorkflow } from "./src/templates/effective";
export type { Localized, WorkflowTemplate } from "./src/templates/types";
```

- [ ] **Step 4: Commit**

```bash
git add packages/workflow-core
git commit -m "feat: add five scenario templates and effective workflow"
```

---

### Task 6: Extract `@repo/segment-core` and add `image.remove-background`

**Files:**
- Create: `packages/segment-core/{package.json,tsconfig.json,vite.config.ts,index.ts,global.d.ts}`
- Move (git mv): `plugins/background-remover/src/config.ts` and `config.test.ts` → `packages/segment-core/src/`; `src/lib/preprocess.ts` and `preprocess.test.ts`, `src/lib/postprocess.ts` and `postprocess.test.ts` → `packages/segment-core/src/`
- Create: `packages/segment-core/src/{errors,mask,session,cutout}.ts`
- Modify: `plugins/background-remover/src/{errors.ts,segment.worker.ts,BackgroundRemoverPlugin.tsx,package.json}`
- Create: `packages/workflow-core/src/capabilities/remove-background.ts` and its test
- Modify: `packages/workflow-core/src/registry.ts`, `index.ts`

**Interfaces:**
- Produces (segment-core):
  - `BG_ERRORS` (same codes as before), `ISNET_ASSET`, `PREPROCESS_CONFIG`, `toTensor`, `normalizeMask`, `composite`, `Background`
  - `resizeMask(mask, size, width, height): Uint8ClampedArray` (moved out of BackgroundRemoverPlugin.tsx unchanged)
  - `SegmentSession = { backend: Backend; fallbackReason: string | null; infer(rgba: Uint8ClampedArray, width: number, height: number): Promise<{ output: Float32Array; size: number }>; release(): Promise<void> }`
  - `createSegmentSession(modelBytes: ArrayBuffer, backend: Backend): Promise<SegmentSession>`
  - `cutout(session: SegmentSession, pixels: Pixels): Promise<Pixels>`: infer → normalizeMask → resizeMask → composite with `{ kind: "transparent" }`
- Produces (workflow-core): `removeBackgroundCapability` (id `image.remove-background`), now registered.

- [ ] **Step 1: Scaffold segment-core.** Use the same package.json/tsconfig/vite.config shape as workflow-core. Name: `@repo/segment-core`. Dependencies: `@repo/image-core`, `@repo/model-core`, `onnxruntime-web` (copy the exact version string from `plugins/background-remover/package.json`). `exports`: `"."` only. `tsconfig.references`: image-core, model-core. Add `global.d.ts` with `/// <reference types="vite/client" />` so `?url` imports typecheck; check how background-remover types them first and copy that. Run `bun install`.

- [ ] **Step 2: Move the files** with `git mv` to keep history. In segment-core `src/errors.ts`, move the `BG_ERRORS` object out of the plugin, keeping the exact code strings. The plugin's `errors.ts` becomes:

```ts
import { BG_ERRORS } from "@repo/segment-core";
export { BG_ERRORS };
export type BgErrorKey = keyof typeof BG_ERRORS;
// …keep KEY_BY_CODE and bgErrorKeyOf exactly as they are today.
```

Fix relative imports in the moved files. For example, `../errors` becomes `./errors`.

- [ ] **Step 3: Extract the ORT session.**
  - `src/session.ts`: move the `ort` imports, the `?url` artifact imports, `ARTIFACTS`, `configureRuntime`, the WebGPU→wasm fallback and the `segment()` body out of `segment.worker.ts` into `createSegmentSession`. It returns `{ backend, fallbackReason, infer, release }`. `infer` does what `segment()` does today: `toTensor` → `session.run` → Float32Array check.
  - `src/mask.ts`: move `resizeMask` verbatim out of `BackgroundRemoverPlugin.tsx`.
  - `src/cutout.ts`:

```ts
import type { Pixels } from "@repo/image-core/pixels";
import { resizeMask } from "./mask";
import { composite, normalizeMask } from "./postprocess";
import type { SegmentSession } from "./session";

export async function cutout(session: SegmentSession, pixels: Pixels): Promise<Pixels> {
  const { output, size } = await session.infer(pixels.data, pixels.width, pixels.height);
  const mask = resizeMask(normalizeMask(output, size), size, pixels.width, pixels.height);
  const data = composite(pixels.data, mask, pixels.width, pixels.height, { kind: "transparent" });
  return { data: data as Uint8ClampedArray<ArrayBuffer>, width: pixels.width, height: pixels.height };
}
```

  - `index.ts` exports everything listed in Interfaces.

- [ ] **Step 4: Rewire the plugin.**
  - `segment.worker.ts` keeps its message handler and module-level caching: reuse the session when the backend matches, release it otherwise. It delegates `init` to `createSegmentSession` and `segment` to `session.infer`. Its response shapes (`InitResult`, `SegmentResult`) are unchanged.
  - `BackgroundRemoverPlugin.tsx` imports `ISNET_ASSET`, `composite`, `normalizeMask`, `Background` and `resizeMask` from `@repo/segment-core`, and its local `resizeMask` is deleted.
  - Add `"@repo/segment-core": "workspace:*"` to the plugin's dependencies. Remove `onnxruntime-web` only if nothing in the plugin imports it any more.

- [ ] **Step 5: Verify that the plugin's behavior is unchanged.**

Run `bun run test plugins/background-remover packages/segment-core`. Expected: every previously existing test passes, including the moved ones, with no test edits beyond import paths.

Then run `cd plugins/background-remover && bun run typecheck` and `cd packages/segment-core && bun run typecheck`. Both should be clean.

Then run `bun studio:build`. It should succeed, with the ORT wasm assets still emitted.

- [ ] **Step 6: Add the capability (TDD).**

```ts
// packages/workflow-core/src/capabilities/remove-background.test.ts
import { describe, expect, it } from "vitest";
import { codeOf } from "../errors";
import { fakePixels, fakeResources, imageValue } from "../test-support/fakes";
import { removeBackgroundCapability } from "./remove-background";

describe("image.remove-background", () => {
  it("needs a segmenter", async () => {
    await expect(
      removeBackgroundCapability.run(imageValue(10, 10), {}, { signal: new AbortController().signal, resources: fakeResources() }),
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === "model_not_ready");
  });
  it("replaces pixels with the cutout", async () => {
    const cut = fakePixels(10, 10);
    const out = await removeBackgroundCapability.run(imageValue(10, 10), {}, {
      signal: new AbortController().signal,
      resources: fakeResources({ segmenter: { cutout: async () => cut } }),
    });
    expect(out.kind === "image" && out.pixels).toBe(cut);
  });
});
```

```ts
// packages/workflow-core/src/capabilities/remove-background.ts
import { z } from "zod";
import { defineCapability } from "../capability";
import { failure } from "../errors";

export const removeBackgroundCapability = defineCapability<"image", "image", Record<string, never>>({
  id: "image.remove-background",
  input: "image",
  output: "image",
  optionsSchema: z
    .object({})
    .describe("Cut out the main subject; the background becomes transparent.") as z.ZodType<Record<string, never>>,
  async run(value, _options, ctx) {
    const segmenter = ctx.resources.segmenter;
    if (!segmenter) throw failure("model_not_ready");
    return { ...value, pixels: await segmenter.cutout(value.pixels) };
  },
});
```

Add it to `CAPABILITIES` in `registry.ts`, after decode. Add to `effective.test.ts`: "the toggled amazon workflow validates against capabilityRegistry".

- [ ] **Step 7: Run all affected tests and typechecks, then commit**

```bash
git add packages/segment-core packages/workflow-core plugins/background-remover bun.lock
git commit -m "refactor: extract segment-core and add remove-background capability"
```

---

### Task 7: Browser adapters (`@repo/workflow-core/browser`)

**Files:**
- Create: `packages/workflow-core/browser.ts`, `src/browser/raster.ts`, `src/browser/codecs.ts`
- Modify: `packages/workflow-core/package.json` (add `"@jsquash/webp": "1.5.0"`, the same version image-optimize uses)
- Test: `src/browser/codecs.test.ts`

**Interfaces:**
- Produces:
  - `createCanvasRaster(): Raster`
  - `CodecDeps = { decode: typeof decodeToImageData; encodeCanvas: typeof encodeImageDataToBytes; encodeWebp: (image: ImageData, options: { quality: number }) => Promise<ArrayBuffer> }`
  - `createBrowserCodecs(deps?: CodecDeps): Codecs`

- [ ] **Step 1: Write the failing codec routing test.** happy-dom has no OffscreenCanvas, so only routing is unit-tested; real pixels are browser-verified in Task 12.

```ts
// packages/workflow-core/src/browser/codecs.test.ts
import { describe, expect, it, vi } from "vitest";
import { createBrowserCodecs } from "./codecs";

// happy-dom has no ImageData constructor; a structural stand-in is enough for routing.
vi.stubGlobal("ImageData", class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} });

const pixels = { data: new Uint8ClampedArray(16) as Uint8ClampedArray<ArrayBuffer>, width: 2, height: 2 };

function deps() {
  return {
    decode: vi.fn(async () => ({ data: pixels as unknown as ImageData, clamped: true, sourceWidth: 2, sourceHeight: 2 })),
    encodeCanvas: vi.fn(async () => new Uint8Array(3)),
    encodeWebp: vi.fn(async () => new ArrayBuffer(5)),
  };
}

describe("createBrowserCodecs", () => {
  it("decodes through a typed Blob", async () => {
    const d = deps();
    const out = await createBrowserCodecs(d).decode(new Uint8Array([1, 2]), "image/png");
    const blob = d.decode.mock.calls[0]![0] as Blob;
    expect(blob.type).toBe("image/png");
    expect(out).toMatchObject({ clamped: true, pixels: { width: 2, height: 2 } });
  });
  it("encodes JPEG on canvas with the background", async () => {
    const d = deps();
    await createBrowserCodecs(d).encode(pixels, "jpeg", { quality: 0.8, background: "#ffffff" });
    expect(d.encodeCanvas).toHaveBeenCalledWith(expect.anything(), "jpeg", { quality: 0.8, background: "#ffffff" });
  });
  it("encodes PNG on canvas without a background (keeps alpha)", async () => {
    const d = deps();
    await createBrowserCodecs(d).encode(pixels, "png", { quality: 1, background: "#ffffff" });
    expect(d.encodeCanvas).toHaveBeenCalledWith(expect.anything(), "png", { quality: 1 });
  });
  it("encodes WebP with jsquash on a 0–100 scale", async () => {
    const d = deps();
    const out = await createBrowserCodecs(d).encode(pixels, "webp", { quality: 0.85, background: "#ffffff" });
    expect(d.encodeWebp).toHaveBeenCalledWith(expect.anything(), { quality: 85 });
    expect(out.byteLength).toBe(5);
  });
});
```

- [ ] **Step 2: Implement**

```ts
// packages/workflow-core/src/browser/codecs.ts
import encodeWebpDefault from "@jsquash/webp/encode";
import { decodeToImageData, encodeImageDataToBytes } from "@repo/image-core/io";
import type { Pixels } from "@repo/image-core/pixels";
import type { Codecs } from "../capability";

export type CodecDeps = {
  decode: typeof decodeToImageData;
  encodeCanvas: typeof encodeImageDataToBytes;
  encodeWebp: (image: ImageData, options: { quality: number }) => Promise<ArrayBuffer>;
};

const DEFAULT_DEPS: CodecDeps = {
  decode: decodeToImageData,
  encodeCanvas: encodeImageDataToBytes,
  encodeWebp: (image, options) => encodeWebpDefault(image, options),
};

function toImageData(pixels: Pixels): ImageData {
  return new ImageData(pixels.data, pixels.width, pixels.height);
}

export function createBrowserCodecs(deps: CodecDeps = DEFAULT_DEPS): Codecs {
  return {
    async decode(data, mime) {
      const decoded = await deps.decode(new Blob([data], { type: mime }));
      return { pixels: decoded.data as Pixels, clamped: decoded.clamped };
    },
    async encode(pixels, format, { quality, background }) {
      // Safari's canvas cannot encode WebP; jsquash's libwebp works everywhere.
      if (format === "webp") {
        return new Uint8Array(await deps.encodeWebp(toImageData(pixels), { quality: Math.round(quality * 100) }));
      }
      const options = format === "jpeg" ? { quality, background } : { quality };
      return deps.encodeCanvas(toImageData(pixels), format, options) as Promise<Uint8Array<ArrayBuffer>>;
    },
  };
}
```

```ts
// packages/workflow-core/src/browser/raster.ts
import type { Pixels } from "@repo/image-core/pixels";
import type { Raster } from "../capability";

function context(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("wf:internal_error");
  return ctx;
}

export function createCanvasRaster(): Raster {
  return {
    async compose({ source, sourceRect, width, height, drawRect, background }) {
      const sourceCanvas = new OffscreenCanvas(source.width, source.height);
      context(sourceCanvas).putImageData(new ImageData(source.data, source.width, source.height), 0, 0);

      const target = new OffscreenCanvas(width, height);
      const ctx = context(target);
      if (background) {
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, width, height);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(
        sourceCanvas,
        sourceRect.x, sourceRect.y, sourceRect.width, sourceRect.height,
        drawRect.x, drawRect.y, drawRect.width, drawRect.height,
      );
      const out = ctx.getImageData(0, 0, width, height);
      return { data: out.data, width, height } as Pixels;
    },
  };
}
```

```ts
// packages/workflow-core/browser.ts
// Worker-only entry: OffscreenCanvas + jsquash adapters. Never import from UI code.
export { createCanvasRaster } from "./src/browser/raster";
export { createBrowserCodecs } from "./src/browser/codecs";
export type { CodecDeps } from "./src/browser/codecs";
```

- [ ] **Step 3: Run tests and typecheck, then commit**

```bash
git add packages/workflow-core bun.lock
git commit -m "feat: add browser raster and codec adapters for workflows"
```

---

### Task 8: Workflow Worker

**Files:**
- Create: `apps/studio/workers/workflow-handler.ts`, `apps/studio/workers/workflow.worker.ts`
- Modify: `apps/studio/package.json` (add `@repo/workflow-core`, `@repo/segment-core` as `workspace:*`)
- Test: `apps/studio/workers/workflow-handler.test.ts`

**Interfaces:**
- Consumes: workflow-core (validateWorkflow, capabilityRegistry, runFile, failure, Resources, Segmenter), segment-core (createSegmentSession, cutout).
- Produces:
  - `PreparePayload = { workflow: unknown; model: { bytes: ArrayBuffer; backend: Backend } | null }`
  - `PrepareResult = { stepCount: number; backend: Backend | null; fallbackReason: string | null }`
  - `RunPayload = { name: string; mime: string; data: ArrayBuffer }`
  - `WorkflowHandlerDeps = { createBase(): Pick<Resources, "raster" | "codecs">; loadSegmenter(bytes: ArrayBuffer, backend: Backend): Promise<{ segmenter: Segmenter; backend: Backend; fallbackReason: string | null }> }`
  - `createWorkflowHandler(deps) => { prepare(payload): Promise<PrepareResult>; run(payload, onStep): Promise<FileResult>; cancel(): void }`
  - Worker request types: `"prepare"`, `"run"`, `"cancel"`. Progress `message` is the step index as a string; `progress` is `(index + 1) / count`.

- [ ] **Step 1: Write the failing handler tests**

```ts
// apps/studio/workers/workflow-handler.test.ts
// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { codeOf } from "@repo/workflow-core";
import { createWorkflowHandler } from "./workflow-handler";

const fakePixels = (w: number, h: number) => ({ data: new Uint8ClampedArray(4) as Uint8ClampedArray<ArrayBuffer>, width: w, height: h });
const base = () => ({
  raster: { compose: async (i: { width: number; height: number }) => fakePixels(i.width, i.height) },
  codecs: {
    decode: async () => ({ pixels: fakePixels(800, 600), clamped: false }),
    encode: async () => new Uint8Array(10),
  },
});
const plain = {
  id: "p", version: 1, name: "P",
  steps: [
    { capability: "image.decode", options: {} },
    { capability: "image.encode", options: { format: "png", quality: 1, background: "#ffffff" } },
  ],
};
const withCutout = { ...plain, steps: [plain.steps[0], { capability: "image.remove-background", options: {} }, plain.steps[1]] };
const file = { name: "a.jpg", mime: "image/jpeg", data: new ArrayBuffer(4) };

function handler(loadSegmenter = vi.fn()) {
  return { h: createWorkflowHandler({ createBase: base as never, loadSegmenter }), loadSegmenter };
}

describe("workflow handler", () => {
  it("rejects run before prepare", async () => {
    const { h } = handler();
    await expect(h.run(file, () => {})).rejects.toSatisfy((e: unknown) => codeOf(e) === "invalid_workflow");
  });
  it("prepares and runs a plain workflow without loading the model", async () => {
    const { h, loadSegmenter } = handler();
    expect(await h.prepare({ workflow: plain, model: null })).toEqual({ stepCount: 2, backend: null, fallbackReason: null });
    const steps: number[] = [];
    const result = await h.run(file, (i) => steps.push(i));
    expect(result).toMatchObject({ name: "a.png", mime: "image/png", width: 800, height: 600 });
    expect(steps).toEqual([0, 1]);
    expect(loadSegmenter).not.toHaveBeenCalled();
  });
  it("requires model bytes when the workflow removes backgrounds", async () => {
    const { h } = handler();
    await expect(h.prepare({ workflow: withCutout, model: null })).rejects.toSatisfy((e: unknown) => codeOf(e) === "model_not_ready");
  });
  it("loads the segmenter once and reuses it across prepares", async () => {
    const loadSegmenter = vi.fn(async () => ({ segmenter: { cutout: async (p: never) => p }, backend: "wasm" as const, fallbackReason: null }));
    const { h } = handler(loadSegmenter);
    const model = { bytes: new ArrayBuffer(1), backend: "wasm" as const };
    await h.prepare({ workflow: withCutout, model });
    await h.prepare({ workflow: withCutout, model });
    expect(loadSegmenter).toHaveBeenCalledTimes(1);
  });
  it("reports invalid workflows", async () => {
    const { h } = handler();
    await expect(h.prepare({ workflow: { nope: true }, model: null })).rejects.toSatisfy((e: unknown) => codeOf(e) === "invalid_workflow");
  });
  it("cancel aborts the in-flight file", async () => {
    let release!: () => void;
    const slow = () => ({
      ...base(),
      codecs: { ...base().codecs, decode: () => new Promise<never>((_, reject) => { release = () => reject(new DOMException("x", "AbortError")); }) },
    });
    const h = createWorkflowHandler({ createBase: slow as never, loadSegmenter: vi.fn() });
    await h.prepare({ workflow: plain, model: null });
    const running = h.run(file, () => {});
    h.cancel();
    release();
    await expect(running).rejects.toSatisfy((e: unknown) => ["cancelled", "decode_failed"].includes(codeOf(e)));
  });
});
```

The last test accepts either code: decode maps any decoder error to `decode_failed`, and the aborted signal is only checked at the next boundary. The hook (Task 9) treats a run rejected after `cancel()` as `cancelled` regardless.

- [ ] **Step 2: Implement**

```ts
// apps/studio/workers/workflow-handler.ts
import type { Backend } from "@repo/model-core";
import {
  capabilityRegistry,
  failure,
  runFile,
  validateWorkflow,
  type FileResult,
  type ResolvedStep,
  type Resources,
  type Segmenter,
} from "@repo/workflow-core";

export type PreparePayload = { workflow: unknown; model: { bytes: ArrayBuffer; backend: Backend } | null };
export type PrepareResult = { stepCount: number; backend: Backend | null; fallbackReason: string | null };
export type RunPayload = { name: string; mime: string; data: ArrayBuffer };
export type WorkflowHandlerDeps = {
  createBase(): Pick<Resources, "raster" | "codecs">;
  loadSegmenter(
    bytes: ArrayBuffer,
    backend: Backend,
  ): Promise<{ segmenter: Segmenter; backend: Backend; fallbackReason: string | null }>;
};

const CUTOUT = "image.remove-background";

export function createWorkflowHandler(deps: WorkflowHandlerDeps) {
  let steps: ResolvedStep[] | null = null;
  let segmenter: { segmenter: Segmenter; backend: Backend; fallbackReason: string | null } | null = null;
  let controller: AbortController | null = null;
  const base = deps.createBase();

  async function prepare(payload: PreparePayload): Promise<PrepareResult> {
    const result = validateWorkflow(payload.workflow, capabilityRegistry);
    if (!result.ok) throw failure(result.code);
    const needsModel = result.steps.some((step) => step.capability.id === CUTOUT);
    if (needsModel && !segmenter) {
      if (!payload.model) throw failure("model_not_ready");
      segmenter = await deps.loadSegmenter(payload.model.bytes, payload.model.backend);
    }
    steps = result.steps;
    return {
      stepCount: result.steps.length,
      backend: needsModel ? (segmenter?.backend ?? null) : null,
      fallbackReason: needsModel ? (segmenter?.fallbackReason ?? null) : null,
    };
  }

  async function run(payload: RunPayload, onStep: (index: number, count: number) => void): Promise<FileResult> {
    if (!steps) throw failure("invalid_workflow");
    controller = new AbortController();
    const resources: Resources = { ...base, segmenter: segmenter?.segmenter ?? null };
    try {
      return await runFile(
        steps,
        { name: payload.name, mime: payload.mime, data: new Uint8Array(payload.data) },
        { signal: controller.signal, resources },
        onStep,
      );
    } finally {
      controller = null;
    }
  }

  return { prepare, run, cancel: () => controller?.abort() };
}
```

```ts
// apps/studio/workers/workflow.worker.ts
import type { Backend } from "@repo/model-core";
import type { PluginWorkerRequest, PluginWorkerResponse } from "@repo/plugin-sdk";
import { createBrowserCodecs, createCanvasRaster } from "@repo/workflow-core/browser";
import { createWorkflowHandler, type PreparePayload, type RunPayload } from "./workflow-handler";

const handler = createWorkflowHandler({
  createBase: () => ({ raster: createCanvasRaster(), codecs: createBrowserCodecs() }),
  // ORT is ~MBs of wasm; only workflows that remove backgrounds pay for it.
  async loadSegmenter(bytes: ArrayBuffer, backend: Backend) {
    const { createSegmentSession, cutout } = await import("@repo/segment-core");
    const session = await createSegmentSession(bytes, backend);
    return {
      segmenter: { cutout: (pixels) => cutout(session, pixels) },
      backend: session.backend,
      fallbackReason: session.fallbackReason,
    };
  },
});

function reply(response: PluginWorkerResponse<unknown>, transfer: Transferable[] = []): void {
  self.postMessage(response, { transfer });
}

self.onmessage = async (event: MessageEvent<PluginWorkerRequest>) => {
  const { requestId, type, payload } = event.data;
  try {
    if (type === "cancel") {
      handler.cancel();
      reply({ requestId, status: "done", result: null });
    } else if (type === "prepare") {
      reply({ requestId, status: "done", result: await handler.prepare(payload as PreparePayload) });
    } else if (type === "run") {
      const result = await handler.run(payload as RunPayload, (index, count) =>
        reply({ requestId, status: "progress", progress: (index + 1) / count, message: String(index) }),
      );
      reply({ requestId, status: "done", result }, [result.bytes.buffer]);
    }
  } catch (error) {
    reply({ requestId, status: "error", message: error instanceof Error ? error.message : "wf:internal_error" });
  }
};
```

- [ ] **Step 3: Run tests, rebuild declarations, typecheck, and build**

1. `bun run test apps/studio/workers`
2. `cd packages/plugin-sdk && npx tsc -b`
3. `cd apps/studio && bun run typecheck`
4. `bun studio:build`. The worker is not referenced yet, which is fine.

- [ ] **Step 4: Commit**

```bash
git add apps/studio/workers apps/studio/package.json bun.lock
git commit -m "feat: add workflow worker with lazy background removal"
```

---

### Task 9: Run state hooks (model consent + batch)

**Files:**
- Create: `apps/studio/lib/workflows/use-segment-model.ts`, `apps/studio/lib/workflows/use-workflow-run.ts`, `apps/studio/lib/workflows/output-name.ts`
- Test: `apps/studio/lib/workflows/use-workflow-run.test.tsx`, `apps/studio/lib/workflows/use-segment-model.test.tsx`, `apps/studio/lib/workflows/output-name.test.ts`

**Interfaces:**
- Consumes: Task 8 payload types; `runBatch`, `codeOf`, `effectiveWorkflow`, `WorkflowTemplate`; model-core (`detectBackend`, `getCacheStatus`, `fetchModel`, `Backend`); segment-core `ISNET_ASSET`; image-core `downloadZip`, `downloadBlob`.
- Produces:
  - `slugName(resultName, slug): string`: `"shoe.jpg", "amazon"` gives `"shoe-amazon.jpg"`.
  - `ModelStatus = "idle" | "checking" | "needs-consent" | "downloading" | "ready" | "unsupported" | "error"`
  - `useSegmentModel(deps?)` returns `{ status, progress: { received: number; total: number } | null, sizeBytes, error: string | null, check(): Promise<void>, download(): Promise<void>, cancel(): void, load(): Promise<{ bytes: ArrayBuffer; backend: Backend }> }`
  - `RunItem = { id; file: File; status: ItemStatus; step: number | null; stepCount: number; result: (FileResult & { filename: string }) | null; error: WorkflowErrorCode | null }`
  - `useWorkflowRun({ template, run? })` returns `{ items, running, addFiles(files: File[]), remove(id), clear(), start(options: { removeBackground: boolean; model: { bytes: ArrayBuffer; backend: Backend } | null }): Promise<WorkflowErrorCode | null>, cancel(): Promise<void>, retry(id, options): Promise<WorkflowErrorCode | null>, downloadOne(id), downloadAll() }`

- [ ] **Step 1: `output-name.ts` (TDD)**

```ts
// apps/studio/lib/workflows/output-name.ts
import { baseName } from "@repo/workflow-core";

export function slugName(resultName: string, slug: string): string {
  const dot = resultName.lastIndexOf(".");
  const ext = dot > 0 ? resultName.slice(dot) : "";
  return `${baseName(resultName)}-${slug}${ext}`;
}

export function zipName(slug: string, now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${slug}-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.zip`;
}
```

Test: `slugName("shoe.jpg","amazon") === "shoe-amazon.jpg"`, `slugName("noext","x") === "noext-x"`, `zipName("amazon", new Date(2026, 9, 2, 9, 5)) === "amazon-20261002-0905.zip"`.

- [ ] **Step 2: `use-segment-model.ts`**

```ts
// apps/studio/lib/workflows/use-segment-model.ts
import { useCallback, useRef, useState } from "react";
import { detectBackend, fetchModel, getCacheStatus, type Backend } from "@repo/model-core";
import { ISNET_ASSET } from "@repo/segment-core";

export type ModelStatus = "idle" | "checking" | "needs-consent" | "downloading" | "ready" | "unsupported" | "error";

type Deps = {
  detectBackend: typeof detectBackend;
  getCacheStatus: typeof getCacheStatus;
  fetchModel: typeof fetchModel;
};
const DEFAULT_DEPS: Deps = { detectBackend, getCacheStatus, fetchModel };

export function useSegmentModel(deps: Deps = DEFAULT_DEPS) {
  const [status, setStatus] = useState<ModelStatus>("idle");
  const [progress, setProgress] = useState<{ received: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const backendRef = useRef<Backend>("wasm");
  const abortRef = useRef<AbortController | null>(null);

  const check = useCallback(async () => {
    setStatus("checking");
    const [report, cache] = await Promise.all([deps.detectBackend(), deps.getCacheStatus(ISNET_ASSET)]);
    if (!report.ok) return setStatus("unsupported");
    backendRef.current = report.backend;
    setStatus(cache === "cached" ? "ready" : "needs-consent");
  }, [deps]);

  // Only ever called after an explicit user click (consent); NFR-001.
  const download = useCallback(async () => {
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus("downloading");
    setError(null);
    try {
      await deps.fetchModel(ISNET_ASSET, (received, total) => setProgress({ received, total }), { signal: controller.signal });
      setStatus("ready");
    } catch (cause) {
      const aborted = cause instanceof DOMException && cause.name === "AbortError";
      setStatus(aborted ? "needs-consent" : "error");
      if (!aborted) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      abortRef.current = null;
    }
  }, [deps]);

  const cancel = useCallback(() => abortRef.current?.abort(), []);

  // Reads from the Cache Storage copy; never downloads (status must already be "ready").
  const load = useCallback(async () => {
    const bytes = await deps.fetchModel(ISNET_ASSET, () => {});
    return { bytes, backend: backendRef.current };
  }, [deps]);

  return { status, progress, error, sizeBytes: ISNET_ASSET.sizeBytes, check, download, cancel, load };
}
```

Before relying on them, check the exact names `CapabilityReport` / `report.ok` / `report.backend` and the `getCacheStatus` return values in `packages/model-core/src/{ort/capability,cache}.ts`, and adjust the property names to the real ones. background-remover uses `capability.ok`, `capability.backend` and `"cached"`.

Tests in `use-segment-model.test.tsx` (happy-dom, injected deps, `act` + `createRoot` as in `apps/studio/lib/pro/pro-license.test.tsx`):
- When cached, `check()` gives `ready`. When not cached, it gives `needs-consent`.
- `report.ok === false` gives `unsupported`.
- `download()` reports progress and then becomes `ready`.
- An aborted download goes back to `needs-consent`.
- A network error gives `error`.
- `fetchModel` is never called by `check()`.

- [ ] **Step 3: `use-workflow-run.ts`**

```ts
// apps/studio/lib/workflows/use-workflow-run.ts
import { useCallback, useRef, useState } from "react";
import { downloadBlob, downloadZip } from "@repo/image-core/io";
import type { Backend } from "@repo/model-core";
import { usePluginWorker } from "@repo/plugin-sdk";
import {
  codeOf,
  effectiveWorkflow,
  runBatch,
  type FileResult,
  type ItemStatus,
  type WorkflowErrorCode,
  type WorkflowTemplate,
} from "@repo/workflow-core";
import type { PreparePayload, PrepareResult, RunPayload } from "../../workers/workflow-handler";
import { slugName, zipName } from "./output-name";

export type RunItem = {
  id: string;
  file: File;
  status: ItemStatus;
  step: number | null;
  stepCount: number;
  result: (FileResult & { filename: string }) | null;
  error: WorkflowErrorCode | null;
};
export type StartOptions = { removeBackground: boolean; model: { bytes: ArrayBuffer; backend: Backend } | null };
type RunFn = ReturnType<typeof usePluginWorker>["run"];

function createWorker(): Worker {
  return new Worker(new URL("../../workers/workflow.worker.ts", import.meta.url), { type: "module" });
}

export function useWorkflowRun({ template, run: injected }: { template: WorkflowTemplate; run?: RunFn }) {
  const worker = usePluginWorker(createWorker);
  const run = injected ?? worker.run;
  const [items, setItems] = useState<readonly RunItem[]>([]);
  const [running, setRunning] = useState(false);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const abortRef = useRef<AbortController | null>(null);

  const patch = useCallback((id: string, values: Partial<RunItem>) => {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...values } : item)));
  }, []);

  const addFiles = useCallback((files: File[]) => {
    const added = files.map<RunItem>((file) => ({ id: crypto.randomUUID(), file, status: "pending", step: null, stepCount: 0, result: null, error: null }));
    setItems((current) => [...current, ...added]);
  }, []);

  const execute = useCallback(async (item: RunItem): Promise<FileResult> => {
    const data = await item.file.arrayBuffer();
    return run<RunPayload, FileResult>(
      "run",
      { name: item.file.name, mime: item.file.type, data },
      (_progress, message) => patch(item.id, { step: Number(message) }),
      [data],
    );
  }, [run, patch]);

  const process = useCallback(async (targets: readonly RunItem[], options: StartOptions): Promise<WorkflowErrorCode | null> => {
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    try {
      const workflow = effectiveWorkflow(template, { removeBackground: options.removeBackground });
      const prepared = await run<PreparePayload, PrepareResult>(
        "prepare",
        { workflow, model: options.model },
        undefined,
        options.model ? [options.model.bytes] : [],
      );
      await runBatch(targets, execute, {
        signal: controller.signal,
        onItem: ({ index, status, result, error }) => {
          const target = targets[index]!;
          // A run rejected after cancel() is a cancellation, whatever code the worker chose.
          const finalStatus = controller.signal.aborted && status === "failed" ? "cancelled" : status;
          patch(target.id, {
            status: finalStatus,
            stepCount: prepared.stepCount,
            step: status === "running" ? 0 : null,
            error: finalStatus === "cancelled" ? "cancelled" : (error ?? null),
            result: result ? { ...result, filename: slugName(result.name, template.slug) } : null,
          });
        },
      });
      return null;
    } catch (error) {
      // prepare failed or the worker died: every target that did not finish is marked.
      const code = codeOf(error);
      for (const target of targets) {
        const current = itemsRef.current.find((item) => item.id === target.id);
        if (current && current.status !== "done") patch(target.id, { status: "failed", error: code, step: null });
      }
      return code;
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  }, [template, run, execute, patch]);

  const start = useCallback(
    (options: StartOptions) => process(itemsRef.current.filter((item) => item.status === "pending"), options),
    [process],
  );

  const retry = useCallback((id: string, options: StartOptions) => {
    const item = itemsRef.current.find((candidate) => candidate.id === id);
    if (!item) return Promise.resolve(null);
    patch(id, { status: "pending", error: null, result: null });
    return process([{ ...item, status: "pending" }], options);
  }, [process, patch]);

  const cancel = useCallback(async () => {
    abortRef.current?.abort();
    await run("cancel", null).catch(() => null);
  }, [run]);

  const remove = useCallback((id: string) => setItems((current) => current.filter((item) => item.id !== id)), []);
  const clear = useCallback(() => setItems([]), []);

  const downloadOne = useCallback((id: string) => {
    const result = itemsRef.current.find((item) => item.id === id)?.result;
    if (result) downloadBlob(new Blob([result.bytes], { type: result.mime }), result.filename);
  }, []);

  const downloadAll = useCallback(() => {
    const entries = itemsRef.current.flatMap((item) => (item.result ? [{ filename: item.result.filename, bytes: item.result.bytes }] : []));
    downloadZip(entries, zipName(template.slug, new Date()));
  }, [template.slug]);

  return { items, running, addFiles, remove, clear, start, cancel, retry, downloadOne, downloadAll };
}
```

Before use, check how `downloadBlob`/`downloadZip`/`ZipEntry` are exported from `@repo/image-core/io`. If they are only on the root barrel, import from there. This hook runs on the main thread, so the root barrel is fine there.

- [ ] **Step 4: Write `use-workflow-run.test.tsx`** (happy-dom). Use an injected `run` fake: `prepare` resolves `{ stepCount: 4, backend: null, fallbackReason: null }`, and `run` resolves a `FileResult` or rejects with `new Error("wf:decode_failed")` based on the file name. Mount with the `createRoot`/`act` pattern from `apps/studio/lib/pro/pro-license.test.tsx`. Cases:
  1. Add 3 files, `start` → all `done`. Each `result.filename` is `<base>-amazon.jpg`.
  2. One file named `bad.jpg` (fake rejects `wf:decode_failed`) → that item is `failed` with `decode_failed` and the others are `done`.
  3. Cancel mid-batch: the fake `run` for the 2nd file awaits a promise that you resolve only after calling `cancel()`, and then rejects. Expected: item 1 `done`, item 2 `cancelled`, item 3 `pending`. A second `start` then processes item 3 only.
  4. `prepare` rejects `wf:model_not_ready` → `start` resolves `"model_not_ready"` and every pending item is `failed` with `model_not_ready`.
  5. Worker crash: `run` rejects `new Error("Worker terminated before request completed")` → items are `failed` with `internal_error`, `running` is false, and `start` can be called again.
  6. `retry(id)` re-runs just that item.
  7. `prepare` is called with the effective workflow: with `removeBackground: true` the posted steps include `image.remove-background`, and the model bytes are in the transfer list.

- [ ] **Step 5: Run tests and typecheck, then commit**

```bash
git add apps/studio/lib/workflows
git commit -m "feat: add workflow run and segment model hooks"
```

---

### Task 10: Messages, `/workflows` list, homepage entry points

**Files:**
- Create: `apps/studio/lib/workflows/messages.ts`, `apps/studio/lib/workflows/describe-step.ts`, `apps/studio/components/workflows/TemplateList.tsx`, `apps/studio/routes/workflows/index.tsx`, `apps/studio/styles/workflows.css` (or append to the stylesheet that holds `.studio-scaffold`; find it with `grep -rn "studio-scaffold" apps/studio/styles`)
- Modify: `apps/studio/routes/index.tsx` (the `studio-next` section), `apps/studio/lib/messages.ts` (`homeMessages`)
- Test: `describe-step.test.ts`, `TemplateList.test.tsx`

**Interfaces:**
- Produces:
  - `workflowMessages`, with keys used by Tasks 10–11: `listTitle`, `listLead`, `open`, `comingSoon`, `pdfKnowledgeBase`, `pdfNote`, `stepNames: Record<capabilityId, string>`, `errors: Record<WorkflowErrorCode, string>`, plus the run-page keys listed in Task 11.
  - `describeStep(step: WorkflowStep, locale: Locale): { name: string; detail: string }`, a pure function.
  - `TemplateList()`

- [ ] **Step 1: Write `describe-step.ts` (TDD)**

The detail strings, exactly:
- fit contain: `"1:1 · 留边 7.5% · 白底"` / `"1:1 · 7.5% margin · white"`; fit cover: `"3:4 · 裁剪"` / `"3:4 · crop"`
- resize: `"长边 2000px"` / `"long side 2000px"`
- encode: `"JPEG · 质量 90%"`, followed by `" · ≤ 2.0 MB"` when `maxBytes` is set. `#ffffff` displays as 白底 / white; any other hex displays verbatim.
- decode and remove-background: the detail is an empty string.

Unknown capability ids fall back to the id as the name.

Tests cover every capability in both locales, plus the maxBytes suffix.

- [ ] **Step 2: Write `messages.ts`** with `defineMessages` (en/zh). It contains:
  - Step names: decode "Read image / 读取图片", remove-background "Remove background / 去背景", fit "Fit to ratio / 适配比例", resize "Resize / 缩放", encode "Export / 导出".
  - The 7 error codes. Wording for `size_limit_unreachable`: "Couldn't get under the size limit even at the lowest quality / 降到最低质量仍超过体积上限". For `model_not_ready`: "Background removal model isn't loaded / 去背景模型尚未就绪".
  - The list texts and the run-page texts (Task 11's list).

- [ ] **Step 3: Write `TemplateList.tsx`.** It renders `WORKFLOW_TEMPLATES` as cards:
  - Each card shows `name[locale]`, `platformNote[locale]` and summary chips (`aspect` / `size` / `format`).
  - Each card has `<Link to="/workflows/$templateId" params={{ templateId: t.id }}>{m.open}</Link>`.
  - A final PDF knowledge-base card has a "即将推出" tag and no link.

Test (`vi.mock` of the router `Link` as in `apps/studio/components/pro/ProSuccessPage.test.tsx`):
- 5 links pointing at the 5 ids.
- The PDF card has no link.
- Switching to zh shows the zh names.

- [ ] **Step 4: Write the route** `routes/workflows/index.tsx`: `createFileRoute("/workflows/")({ component: TemplateList })`. Use a relative import.

- [ ] **Step 5: Update the homepage.** In `routes/index.tsx` `studio-next`:
  - Remove both `studio-tag-soon` spans.
  - Wrap the workflows `<h3>` in `<Link to="/workflows">`.
  - Render the template chips from `WORKFLOW_TEMPLATES`, using `name[locale]` linked to `/workflows/$templateId`, then a PDF chip using `m.pdfKnowledgeBase` with `aria-disabled` and the existing muted style plus a small "即将推出" tag.
  - In `homeMessages` (en + zh), replace the `templates` string array with `pdfKnowledgeBase`, and keep `templatesTitle`/`templatesBody`.
  - Update any existing home test that asserted the old chip strings.

- [ ] **Step 6: Run the tests, then `bun studio:build` to regenerate `lib/routeTree.gen.ts`, then typecheck.** Commit:

```bash
git add apps/studio
git commit -m "feat: add workflows template list and homepage entry points"
```

---

### Task 11: Template run page

**Files:**
- Create: `apps/studio/components/workflows/{WorkflowRunPage,StepList,RunQueue,BackgroundToggle}.tsx`, `apps/studio/routes/workflows/$templateId.tsx`
- Test: `apps/studio/components/workflows/WorkflowRunPage.test.tsx`

**Interfaces:**
- Consumes: Tasks 5, 9, 10; `useEntitlement()` from `@repo/plugin-sdk`; image-core `ImageDropZone` and `createFileValidator`/`WEB_RASTER` (read `packages/image-core/src/queue/validate.ts` for the exact API).
- Produces: `WorkflowRunPage({ templateId }: { templateId: string })`.

Run-page message keys (add to `workflowMessages`):
- `back`, `notFound`, `steps`, `removeBackground`, `removeBackgroundHint`
- `modelConsent(sizeMb)`, `downloadModel`, `cancelDownload`, `modelDownloading(pct)`, `modelUnsupported`, `modelError`
- `dropTitle`, `dropHint`, `choose`, `addMore`
- `start`, `cancel`, `downloadAll`, `download`, `retry`, `remove`, `clear`
- `status: Record<ItemStatus, string>`, `stepProgress(step, count)`, `notUpscaled`
- `duplicateEdit`, `proSuffix`, `comingIn019`

**Behavior (each point is tested):**
1. `findTemplate(templateId)` is null → render `m.notFound` and a `<Link to="/workflows">{m.back}</Link>`. Nothing else renders.
2. `StepList` shows `describeStep` for every step of `effectiveWorkflow(template, { removeBackground })`, so the list updates live when the toggle flips.
3. `BackgroundToggle` renders only when `template.supportsBackgroundRemoval`.
   - Turning it on calls `model.check()`.
   - `needs-consent` shows `modelConsent(176)` with a "下载并启用" button that calls `model.download()`.
   - `downloading` shows the percentage and a cancel button.
   - `unsupported` and `error` show the message and switch the toggle back off.
   - Turning the toggle off calls `model.cancel()`.
   - **The Start button is disabled while the toggle is on and the model status isn't `ready`.**
4. Start: if the toggle is on, `model = await modelHook.load()`; otherwise `null`. It then calls `run.start({ removeBackground, model })`. A returned error code is shown as a page-level alert using `m.errors[code]`.
5. `RunQueue` shows, for each item:
   - the file name and the status label;
   - `stepProgress(step + 1, stepCount)` while running;
   - the result `width×height`, plus the `notUpscaled` note when `upscaleSkipped`;
   - Download when done; Retry when failed or cancelled; Remove when not running.
   
   Below the queue: "Download all" (enabled when at least one item is done), Cancel (while running), Clear (when not running).
6. Duplicate button:
   - Free tier: an anchor with `href={upgradeHref}`, `target="_blank"`, `rel="noopener"` and text `${m.duplicateEdit} · ${m.proSuffix}`. Hidden when `upgradeHref` is null.
   - Pro tier: a disabled button with text `m.comingIn019`.
7. The page imports `@repo/image-core/styles.css` for the drop zone and queue look.

- [ ] **Step 1: Write `WorkflowRunPage.test.tsx`.** Mock `../../lib/workflows/use-workflow-run` and `../../lib/workflows/use-segment-model` with controllable fakes, and mock the router `Link`. Wrap the page in `EntitlementProvider` to set the tier. Cases:
  - Unknown id renders not-found with a back link.
  - Amazon shows 4 steps; turning the toggle on shows 5 steps, with 去背景 second.
  - YouTube has no toggle.
  - Toggle on with `needs-consent` keeps Start disabled. Clicking download calls `download`.
  - Toggle on with `ready`: Start calls `load()` and then `start({ removeBackground: true, model })`.
  - `start` resolving `"model_not_ready"` shows the localized alert.
  - Free tier: the duplicate link has target `_blank` and the Pro suffix. Pro tier: a disabled "coming" button.
  - A done item with `upscaleSkipped` shows the note and a download button. A failed item shows Retry.

- [ ] **Step 2: Implement the components.** Keep each component under ~50 lines per function and split helpers out as needed. Use relative imports.

`routes/workflows/$templateId.tsx`:

```tsx
import { createFileRoute } from "@tanstack/react-router";
import { WorkflowRunPage } from "../../components/workflows/WorkflowRunPage";

export const Route = createFileRoute("/workflows/$templateId")({
  component: function WorkflowRunRoute() {
    const { templateId } = Route.useParams();
    return <WorkflowRunPage templateId={templateId} />;
  },
});
```

- [ ] **Step 3: Run tests, `bun studio:build`, typecheck. Commit**

```bash
git add apps/studio
git commit -m "feat: add template run page with background removal consent"
```

---

### Task 12: Verification and docs

**Files:**
- Create: `specs/018-workflows-templates/browser-verification.md`
- Modify: `specs/018-workflows-templates/spec.md` (Status, Success Criteria ticks backed by evidence only), `CLAUDE.md` (monorepo list: `packages/workflow-core`, `packages/segment-core`)

- [ ] **Step 1: Automated checks.** Capture the raw output tails for each:
  - `bun run test` from the root. Only the 8 known `models.test.tsx` failures are allowed.
  - `npx tsc -b` in plugin-sdk and watermark-core, then typecheck in workflow-core, segment-core, background-remover and apps/studio.
  - `bun lint`: no new errors in files touched by this branch (`git diff --name-only main..HEAD`).
  - `grep -rn "console.log"` over the new packages: no matches.
  - `bun studio:build` succeeds. Confirm in `dist/` that the ORT wasm files are emitted as separate assets and that the `/workflows` chunk does not statically include `onnxruntime-web`. Grep the workflows route chunk for `InferenceSession`; there should be no match.

- [ ] **Step 2: Write `browser-verification.md`** in the 015/017 format. It has three parts:
  - **Automated results.**
  - **Browser checklist** for Chrome, Firefox and Safari, left unchecked for the owner. It covers:
    - US1–US6.
    - Each template output checked in an image viewer: size, white background, no EXIF (use `exiftool` or an online EXIF viewer on a phone photo).
    - The Network panel shows no requests without background removal, and exactly one model download with it on.
    - 20 × 12 MP Amazon run time (NFR-003).
    - The five Review Focus items.
  - **OQ-001..003 observation notes**, plus the FR-016 复核 column to fill in against the official seller help pages.

- [ ] **Step 3: Update the spec.** Set Status to `Implemented（待浏览器实测，见 browser-verification.md）`. Tick only the criteria the automated checks prove. Commit:

```bash
git add specs/018-workflows-templates CLAUDE.md
git commit -m "docs: record 018 verification checklist"
```
