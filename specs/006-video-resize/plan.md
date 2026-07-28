# Video Resize + `@repo/video-core` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 抽出 `@repo/video-core` 共享包，将 `video-compress` 重构到其上（行为零变化），再交付独立的 `video-resize` 插件（精确宽高 / 比例预设 / 百分比缩放 + 裁剪·补边·拉伸 + 保持原容器格式）。

**Architecture:** `@repo/video-core` 持有队列状态机、mediabunny 转换三段式（probe / plan / convert）、共享 UI 组件与 CSS，且不包含任何「压缩」或「尺寸」的领域概念——插件通过注入 `convert` 回调表达自己的意图。两个插件各自只保留设置面板、文案与「设置 → ConversionRequest」的映射。

**Tech Stack:** Bun workspaces、TypeScript 5.8+、React 19、mediabunny 1.51（WebCodecs 封装）、Vitest + happy-dom、TanStack Router。

## Global Constraints

- 单文件 <800 行；函数 <50 行；无深嵌套（>4 层）。
- 不可变更新：一律 `{ ...prev }` / `map` 返回新对象，禁止原地改。
- 不引入 `@testing-library/*`。React hook 测试用 `createRoot` + `act` + Harness 组件，范式照抄 `packages/plugin-sdk/src/use-plugin-worker.test.tsx`。
- 不新增运行时依赖。`mediabunny` 已在用。
- 新包/新插件必须有 `vite.config.ts`（内容为 `defineProject({ test: { environment: "happy-dom" } })`），否则根 `vitest.workspace.ts` 发现不到——它按 `package.json` 的 `workspaces` 通配（`packages/*`、`plugins/*`）自动挂载。
- 触碰真实 DOM 的测试文件首行必须写 `// @vitest-environment happy-dom` 并设 `IS_REACT_ACT_ENVIRONMENT = true`；根 workspace 配置不可靠地传递各项目的 environment 设置。
- `tsconfig.json` 一律 `extends "packages/typescript-config/react.jsonc"`。
- 所有面向用户的文案为简体中文，与现有插件语气一致。
- 提交信息格式 `<type>: <description>`，不加署名。

## 与 spec 的一处澄清

spec 的 Architecture 把 `resolveTarget` 列在 `video-core/src/convert/fit.ts`，但 `resolveTarget` 的输入是 `ResizeSettings`——一个 resize 插件的领域概念，与 FR-008（core 不得含领域概念）冲突。本计划的处理：**core 只导出几何原语** `fitWithin` / `scaleDimensions` / `ratioDimensions`，`resolveTarget` 放在 `plugins/video-resize/src/lib/resize-plan.ts`。其余一切依 spec。

## File Structure

| 文件 | 职责 |
|---|---|
| `packages/video-core/src/queue/types.ts` | `QueueItem` / `SourceInfo` / `ConversionOutput` / `BatchSummary` 等纯类型 |
| `packages/video-core/src/queue/validate.ts` | `validateFile`：MIME + 扩展名 + 2 GB 上限 |
| `packages/video-core/src/queue/format.ts` | `formatBytes` / `buildOutputName(name, ext)` / `uniqueName` |
| `packages/video-core/src/queue/summary.ts` | `buildSummary` |
| `packages/video-core/src/queue/use-video-queue.ts` | 队列状态机（本包最有价值的部分） |
| `packages/video-core/src/convert/geometry.ts` | `fitWithin` / `scaleDimensions` / `ratioDimensions` / `toEven` |
| `packages/video-core/src/convert/probe.ts` | `probeVideo` / `describeUndecodable` |
| `packages/video-core/src/convert/plan.ts` | `sourceContainer` / `pickOutputPlan`（含编码降级） |
| `packages/video-core/src/convert/convert.ts` | `convertVideo`：只执行，不决策 |
| `packages/video-core/src/ui/*.tsx` | `VideoDropZone` / `VideoQueueList` / `BatchSummaryPanel` / `LogPanel` / `icons` |
| `packages/video-core/src/styles/video-core.css` | 从 video-compress 整体迁入的 `@scope (.video-tool)` 样式 |
| `plugins/video-compress/src/lib/compress-plan.ts` | `CompressSettings → ConversionRequest` |
| `plugins/video-resize/src/lib/resize-plan.ts` | `ResizeSettings → ConversionRequest`（含 `resolveTarget`、校验） |
| `plugins/video-resize/src/VideoResizePlugin.tsx` | hero + 三模式设置面板 + 组装 core 组件 |

---

## Phase A — 包骨架与队列纯函数

### Task 1: 建 `@repo/video-core` 包骨架，迁入队列纯函数与测试

**Files:**
- Create: `packages/video-core/package.json`
- Create: `packages/video-core/tsconfig.json`
- Create: `packages/video-core/vite.config.ts`
- Create: `packages/video-core/index.ts`
- Create: `packages/video-core/src/queue/types.ts`
- Create: `packages/video-core/src/queue/validate.ts`
- Create: `packages/video-core/src/queue/format.ts`
- Create: `packages/video-core/src/queue/summary.ts`
- Test: `packages/video-core/src/queue/validate.test.ts`
- Test: `packages/video-core/src/queue/format.test.ts`
- Test: `packages/video-core/src/queue/summary.test.ts`

**Interfaces:**
- Consumes: 无（首个任务）
- Produces: `QueueStatus`、`SourceInfo`、`ConversionOutput`、`ConversionResult`、`QueueItem`、`BatchSummary` 类型；`validateFile(file: File): string | null`；`formatBytes(bytes: number): string`；`buildOutputName(filename: string, extension: string): string`；`uniqueName(name: string, used: Set<string>): string`；`buildSummary(items: QueueItem[]): BatchSummary`

- [ ] **Step 1: 建包骨架文件**

`packages/video-core/package.json`：

```json
{
  "name": "@repo/video-core",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./index.ts",
    "./styles.css": "./src/styles/video-core.css",
    "./package.json": "./package.json"
  },
  "scripts": {
    "test": "vitest",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "mediabunny": "^1.0.0"
  },
  "peerDependencies": {
    "react": ">=19.2.3"
  },
  "devDependencies": {
    "@repo/typescript-config": "workspace:*",
    "@types/react": "^19.2.7",
    "@types/react-dom": "^19.2.3",
    "happy-dom": "^20.0.11",
    "react": "^19.2.3",
    "react-dom": "^19.2.3",
    "typescript": "~6.0.2",
    "vitest": "~4.0.16"
  }
}
```

`packages/video-core/tsconfig.json`：

```json
{
  "extends": "../typescript-config/react.jsonc",
  "compilerOptions": {
    "composite": true,
    "noEmit": true,
    "tsBuildInfoFile": "../../.cache/tsconfig/video-core.tsbuildinfo"
  },
  "include": ["**/*.ts", "**/*.tsx"],
  "exclude": ["**/node_modules/**/*", "dist"]
}
```

`packages/video-core/vite.config.ts`：

```ts
import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    environment: "happy-dom",
  },
});
```

- [ ] **Step 2: 写类型文件**

`packages/video-core/src/queue/types.ts`：

```ts
// Framework-free queue types. No codec or DOM imports, so everything that
// consumes them stays trivially unit-testable.

export type QueueStatus =
  | "probing"
  | "pending"
  | "processing"
  | "done"
  | "error";

export type SourceInfo = {
  width: number;
  height: number;
  codec: string | null;
  canDecode: boolean;
};

// What a plugin's convert() hands back. Carries its own mimeType so the queue
// never needs to know whether this plugin emits WebM, MP4, or anything else.
export type ConversionOutput = {
  bytes: Uint8Array;
  filename: string;
  mimeType: string;
};

export type ConversionResult = {
  url: string;
  bytes: Uint8Array;
  size: number;
  filename: string;
  mimeType: string;
  durationMs: number;
};

export type QueueItem = {
  id: string;
  file: File;
  status: QueueStatus;
  progress: number; // 0–1, only meaningful while `processing`
  source: SourceInfo | null;
  result: ConversionResult | null;
  error: string | null;
};

export type BatchSummary = {
  doneCount: number;
  errorCount: number;
  totalBefore: number;
  totalAfter: number;
  savings: number | null;
};

export type ConvertCallbacks = {
  onProgress?: (ratio: number) => void;
  onLog?: (line: string) => void;
};
```

- [ ] **Step 3: 写 validate 的失败测试**

`packages/video-core/src/queue/validate.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { validateFile } from "./validate";

function fakeFile(name: string, type: string, size: number): File {
  return new File([new Uint8Array(size)], name, { type });
}

describe("validateFile", () => {
  it("accepts a supported MP4 by mime type", () => {
    expect(validateFile(fakeFile("a.mp4", "video/mp4", 1024))).toBeNull();
  });

  it("accepts a supported file by extension when the mime is empty", () => {
    expect(validateFile(fakeFile("a.mkv", "", 1024))).toBeNull();
  });

  it("rejects an unsupported type and extension", () => {
    expect(validateFile(fakeFile("a.txt", "text/plain", 1024))).toBe(
      "格式不支持",
    );
  });

  it("rejects a file over 2 GB", () => {
    expect(
      validateFile(fakeFile("a.mp4", "video/mp4", 2 * 1024 * 1024 * 1024 + 1)),
    ).toBe("超过 2 GB");
  });
});
```

- [ ] **Step 4: 运行测试确认失败**

Run: `bun vitest run packages/video-core/src/queue/validate.test.ts`
Expected: FAIL，`Failed to resolve import "./validate"`

- [ ] **Step 5: 实现 validate.ts**

`packages/video-core/src/queue/validate.ts`（逻辑与 `plugins/video-compress/src/lib/video-batch.ts:45-70` 一致）：

```ts
// Mediabunny reads the input lazily from the Blob and streams frames through the
// hardware codecs, so we are not bound by a wasm heap. This cap is a sanity guard.
const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;

const SUPPORTED_MIME_TYPES = [
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-msvideo",
  "video/x-matroska",
  "video/mpeg",
  "video/ogg",
  "video/3gpp",
  "video/x-flv",
];

const SUPPORTED_EXTENSION_PATTERN =
  /\.(mp4|m4v|mov|webm|avi|mkv|mpe?g|ogv|3gp|flv|wmv)$/i;

export function validateFile(file: File): string | null {
  const hasSupportedType = SUPPORTED_MIME_TYPES.includes(file.type);
  const hasSupportedExtension = SUPPORTED_EXTENSION_PATTERN.test(file.name);
  if (!hasSupportedType && !hasSupportedExtension) {
    return "格式不支持";
  }
  if (file.size > MAX_FILE_BYTES) {
    return "超过 2 GB";
  }
  return null;
}
```

- [ ] **Step 6: 运行测试确认通过**

Run: `bun vitest run packages/video-core/src/queue/validate.test.ts`
Expected: PASS，4 个用例

- [ ] **Step 7: 写 format 的失败测试**

`packages/video-core/src/queue/format.test.ts`。注意 `buildOutputName` 相比原实现**多了扩展名参数**——这是本任务唯一的签名变更：

```ts
import { describe, expect, it } from "vitest";
import { buildOutputName, formatBytes, uniqueName } from "./format";

describe("buildOutputName", () => {
  it("swaps the extension for the requested one and sanitizes the base", () => {
    expect(buildOutputName("My Clip.mov", "webm")).toBe("My-Clip.webm");
    expect(buildOutputName("My Clip.mov", "mp4")).toBe("My-Clip.mp4");
  });

  it("keeps CJK characters in the base name", () => {
    expect(buildOutputName("我的视频.mov", "mp4")).toBe("我的视频.mp4");
  });

  it("falls back to a default base name for fully-stripped input", () => {
    expect(buildOutputName("!!!.mp4", "webm")).toBe("dabang-video.webm");
  });
});

describe("uniqueName", () => {
  it("returns the name unchanged when not already used", () => {
    expect(uniqueName("a.webm", new Set())).toBe("a.webm");
  });

  it("appends a counter suffix on collision", () => {
    expect(uniqueName("a.webm", new Set(["a.webm"]))).toBe("a-2.webm");
    expect(uniqueName("a.webm", new Set(["a.webm", "a-2.webm"]))).toBe(
      "a-3.webm",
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
```

- [ ] **Step 8: 运行测试确认失败**

Run: `bun vitest run packages/video-core/src/queue/format.test.ts`
Expected: FAIL，`Failed to resolve import "./format"`

- [ ] **Step 9: 实现 format.ts**

```ts
export function buildOutputName(filename: string, extension: string): string {
  const base = filename
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-zA-Z0-9一-鿿_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${base || "dabang-video"}.${extension}`;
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
```

- [ ] **Step 10: 运行测试确认通过**

Run: `bun vitest run packages/video-core/src/queue/format.test.ts`
Expected: PASS

- [ ] **Step 11: 写 summary 的失败测试**

`packages/video-core/src/queue/summary.test.ts`。注意 `QueueItem` 相比原版**多了 `source` 字段**，fixture 要补 `source: null`：

```ts
import { describe, expect, it } from "vitest";
import { buildSummary } from "./summary";
import type { QueueItem } from "./types";

function fakeFile(name: string, type: string, size: number): File {
  return new File([new Uint8Array(size)], name, { type });
}

describe("buildSummary", () => {
  it("aggregates done/error counts and byte savings", () => {
    const items: QueueItem[] = [
      {
        id: "1",
        file: fakeFile("a.mp4", "video/mp4", 1000),
        status: "done",
        progress: 1,
        source: null,
        result: {
          url: "blob:a-out",
          bytes: new Uint8Array(400),
          size: 400,
          filename: "a.webm",
          mimeType: "video/webm",
          durationMs: 1200,
        },
        error: null,
      },
      {
        id: "2",
        file: fakeFile("b.mp4", "video/mp4", 1000),
        status: "error",
        progress: 0,
        source: null,
        result: null,
        error: "boom",
      },
    ];
    const summary = buildSummary(items);
    expect(summary.doneCount).toBe(1);
    expect(summary.errorCount).toBe(1);
    expect(summary.totalBefore).toBe(1000);
    expect(summary.totalAfter).toBe(400);
    expect(summary.savings).toBe(60);
  });

  it("reports null savings when nothing has completed", () => {
    expect(buildSummary([]).savings).toBeNull();
  });
});
```

- [ ] **Step 12: 运行测试确认失败**

Run: `bun vitest run packages/video-core/src/queue/summary.test.ts`
Expected: FAIL，`Failed to resolve import "./summary"`

- [ ] **Step 13: 实现 summary.ts**

```ts
import type { BatchSummary, QueueItem } from "./types";

export function buildSummary(items: readonly QueueItem[]): BatchSummary {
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
  const savings = totalBefore > 0 ? (1 - totalAfter / totalBefore) * 100 : null;
  return { doneCount, errorCount, totalBefore, totalAfter, savings };
}
```

- [ ] **Step 14: 写 index.ts 出口**

`packages/video-core/index.ts`（后续任务会持续往里加，本次只导出已有的）：

```ts
export type {
  BatchSummary,
  ConversionOutput,
  ConversionResult,
  ConvertCallbacks,
  QueueItem,
  QueueStatus,
  SourceInfo,
} from "./src/queue/types";
export { validateFile } from "./src/queue/validate";
export { buildOutputName, formatBytes, uniqueName } from "./src/queue/format";
export { buildSummary } from "./src/queue/summary";
```

- [ ] **Step 15: 安装依赖并跑全量测试与类型检查**

Run: `bun install && bun vitest run packages/video-core && bun --filter @repo/video-core typecheck`
Expected: 全部 PASS

- [ ] **Step 16: 提交**

```bash
git add packages/video-core
git commit -m "feat(video-core): add package with queue types and pure helpers"
```

---

### Task 2: 几何原语 `geometry.ts`

**Files:**
- Create: `packages/video-core/src/convert/geometry.ts`
- Test: `packages/video-core/src/convert/geometry.test.ts`
- Modify: `packages/video-core/index.ts`

**Interfaces:**
- Consumes: 无
- Produces: `type FitMode = "cover" | "contain" | "fill"`；`type Dimensions = { width: number; height: number }`；`toEven(value: number): number`；`fitWithin(width: number, height: number, cap: number): Dimensions | null`；`scaleDimensions(width: number, height: number, percent: number): Dimensions`；`ratioDimensions(ratio: string, shortSide: number): Dimensions`

- [ ] **Step 1: 写失败测试**

`packages/video-core/src/convert/geometry.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import {
  fitWithin,
  ratioDimensions,
  scaleDimensions,
  toEven,
} from "./geometry";

describe("fitWithin", () => {
  it("returns null when the source already fits (never upscales)", () => {
    expect(fitWithin(852, 480, 1280)).toBeNull();
    expect(fitWithin(1280, 720, 1280)).toBeNull();
  });

  it("returns null when no cap is set", () => {
    expect(fitWithin(3840, 2160, 0)).toBeNull();
  });

  it("bounds the LONGEST side for landscape sources", () => {
    expect(fitWithin(3840, 2160, 1280)).toEqual({ width: 1280, height: 720 });
  });

  it("bounds the LONGEST side for portrait sources", () => {
    expect(fitWithin(2160, 3840, 1280)).toEqual({ width: 720, height: 1280 });
  });

  it("always produces even dimensions", () => {
    const fitted = fitWithin(1001, 1999, 500);
    expect(fitted).not.toBeNull();
    expect(fitted!.width % 2).toBe(0);
    expect(fitted!.height % 2).toBe(0);
  });
});

describe("toEven", () => {
  it("rounds down to even and never below 2", () => {
    expect(toEven(7)).toBe(6);
    expect(toEven(8)).toBe(8);
    expect(toEven(1)).toBe(2);
    expect(toEven(0)).toBe(2);
  });
});

describe("scaleDimensions", () => {
  it("scales down by percent", () => {
    expect(scaleDimensions(1920, 1080, 50)).toEqual({
      width: 960,
      height: 540,
    });
  });

  it("scales UP by percent (resize may upscale, unlike compress)", () => {
    expect(scaleDimensions(640, 360, 150)).toEqual({
      width: 960,
      height: 540,
    });
  });

  it("keeps results even", () => {
    const scaled = scaleDimensions(1001, 1999, 33);
    expect(scaled.width % 2).toBe(0);
    expect(scaled.height % 2).toBe(0);
  });
});

describe("ratioDimensions", () => {
  it("treats the given number as the SHORT side so a ratio means the same thing in portrait and landscape", () => {
    expect(ratioDimensions("9:16", 1080)).toEqual({
      width: 1080,
      height: 1920,
    });
    expect(ratioDimensions("16:9", 1080)).toEqual({
      width: 1920,
      height: 1080,
    });
    expect(ratioDimensions("1:1", 1080)).toEqual({
      width: 1080,
      height: 1080,
    });
    expect(ratioDimensions("4:3", 1080)).toEqual({
      width: 1440,
      height: 1080,
    });
    expect(ratioDimensions("3:4", 1080)).toEqual({
      width: 1080,
      height: 1440,
    });
  });

  it("keeps results even", () => {
    const dims = ratioDimensions("9:16", 361);
    expect(dims.width % 2).toBe(0);
    expect(dims.height % 2).toBe(0);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run packages/video-core/src/convert/geometry.test.ts`
Expected: FAIL，`Failed to resolve import "./geometry"`

- [ ] **Step 3: 实现 geometry.ts**

```ts
export type FitMode = "cover" | "contain" | "fill";

export type Dimensions = {
  width: number;
  height: number;
};

// Video encoders want even dimensions; never go below 2px.
export function toEven(value: number): number {
  return Math.max(2, value - (value % 2));
}

// Fit the source inside a `cap × cap` box, preserving aspect ratio and NEVER
// upscaling. Returns null when no resize is needed, so the caller can omit the
// resize options entirely and let mediabunny encode at native size.
export function fitWithin(
  width: number,
  height: number,
  cap: number,
): Dimensions | null {
  if (cap <= 0 || width <= 0 || height <= 0) return null;
  const longest = Math.max(width, height);
  if (longest <= cap) return null;
  const scale = cap / longest;
  return {
    width: toEven(Math.round(width * scale)),
    height: toEven(Math.round(height * scale)),
  };
}

// Unlike fitWithin, this DOES upscale when percent > 100 — resizing is the goal
// here, not shrinking a file.
export function scaleDimensions(
  width: number,
  height: number,
  percent: number,
): Dimensions {
  const scale = percent / 100;
  return {
    width: toEven(Math.round(width * scale)),
    height: toEven(Math.round(height * scale)),
  };
}

// `shortSide` is the SHORT side, so "1080" means the same visual class whether
// the target is 9:16 (1080×1920) or 16:9 (1920×1080).
export function ratioDimensions(ratio: string, shortSide: number): Dimensions {
  const [rawW, rawH] = ratio.split(":").map(Number);
  if (!rawW || !rawH) {
    throw new Error(`比例格式无效：${ratio}`);
  }
  const scale = shortSide / Math.min(rawW, rawH);
  return {
    width: toEven(Math.round(rawW * scale)),
    height: toEven(Math.round(rawH * scale)),
  };
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run packages/video-core/src/convert/geometry.test.ts`
Expected: PASS

- [ ] **Step 5: 补 index.ts 出口**

在 `packages/video-core/index.ts` 追加：

```ts
export type { Dimensions, FitMode } from "./src/convert/geometry";
export {
  fitWithin,
  ratioDimensions,
  scaleDimensions,
  toEven,
} from "./src/convert/geometry";
```

- [ ] **Step 6: 提交**

```bash
git add packages/video-core
git commit -m "feat(video-core): add geometry primitives for fit, scale, and ratio"
```

---

## Phase B — 转换三段式

### Task 3: `probe.ts` — 源探测与不可解码文案

**Files:**
- Create: `packages/video-core/src/convert/probe.ts`
- Test: `packages/video-core/src/convert/probe.test.ts`
- Modify: `packages/video-core/index.ts`

**Interfaces:**
- Consumes: `SourceInfo`（Task 1）
- Produces: `probeVideo(file: File): Promise<SourceInfo>`；`describeUndecodable(source: SourceInfo): string`

**说明：** `probeVideo` 是薄 I/O 封装，需要真实视频字节才能跑，happy-dom 下无法单测——它由第 11 / 14 任务的手动冒烟覆盖。可单测的是文案函数 `describeUndecodable`，它承载了原实现里那段重要的 HEVC 提示（`plugins/video-compress/src/lib/webcodecs-client.ts:80-85`）。

- [ ] **Step 1: 写失败测试**

`packages/video-core/src/convert/probe.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { describeUndecodable } from "./probe";

describe("describeUndecodable", () => {
  it("names the offending codec and points at the HEVC workaround", () => {
    const message = describeUndecodable({
      width: 1920,
      height: 1080,
      codec: "hevc",
      canDecode: false,
    });
    expect(message).toContain("hevc");
    expect(message).toContain("HEVC/H.265");
  });

  it("falls back to 未知 when the codec could not be read", () => {
    const message = describeUndecodable({
      width: 0,
      height: 0,
      codec: null,
      canDecode: false,
    });
    expect(message).toContain("未知");
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run packages/video-core/src/convert/probe.test.ts`
Expected: FAIL，`Failed to resolve import "./probe"`

- [ ] **Step 3: 实现 probe.ts**

```ts
import { ALL_FORMATS, BlobSource, Input } from "mediabunny";
import type { SourceInfo } from "../queue/types";

// Ask the browser directly whether it can decode this track. This is an exact
// runtime check — far better than guessing from the container — and it is what
// lets HEVC work on machines whose OS/browser supports it.
export async function probeVideo(file: File): Promise<SourceInfo> {
  const input = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(file),
  });
  const track = await input.getPrimaryVideoTrack();
  if (!track) {
    throw new Error("这个文件里没有找到视频轨道。");
  }
  return {
    width: await track.getDisplayWidth(),
    height: await track.getDisplayHeight(),
    codec: await track.getCodec(),
    canDecode: await track.canDecode(),
  };
}

export function describeUndecodable(source: SourceInfo): string {
  return (
    `当前浏览器无法解码该视频的编码格式（${source.codec ?? "未知"}）。` +
    `如果是 HEVC/H.265，请换用支持它的浏览器/系统，或先转成 H.264。`
  );
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run packages/video-core/src/convert/probe.test.ts`
Expected: PASS

- [ ] **Step 5: 补 index.ts 出口并提交**

在 `packages/video-core/index.ts` 追加：

```ts
export { describeUndecodable, probeVideo } from "./src/convert/probe";
```

```bash
git add packages/video-core
git commit -m "feat(video-core): add source probing and undecodable-codec messaging"
```

---

### Task 4: `plan.ts` — 输出容器决策与编码降级

**Files:**
- Create: `packages/video-core/src/convert/plan.ts`
- Test: `packages/video-core/src/convert/plan.test.ts`
- Modify: `packages/video-core/index.ts`

**Interfaces:**
- Consumes: `SourceInfo`（Task 1）、`FitMode` / `Dimensions`（Task 2）
- Produces: `type Container = "mp4" | "webm"`；`type QualityLevel = "low" | "medium" | "high"`；`type ConversionRequest`；`type ConversionPlan`；`type PlanOutcome`；`type EncodeProbe`；`sourceContainer(filename: string): Container`；`browserEncodeProbe: EncodeProbe`；`pickOutputPlan(request, source, filename, probe?): Promise<PlanOutcome>`；常量 `H264_FALLBACK_NOTICE`

**说明：** `pickOutputPlan` 通过注入 `EncodeProbe` 来测试。生产代码用 `browserEncodeProbe`（包 mediabunny 的 `canEncodeVideo` / `canEncodeAudio`），测试传假的。这是让「浏览器能力探测」可测的唯一办法。

- [ ] **Step 1: 写失败测试**

`packages/video-core/src/convert/plan.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import {
  H264_FALLBACK_NOTICE,
  pickOutputPlan,
  sourceContainer,
  type ConversionRequest,
  type EncodeProbe,
} from "./plan";
import type { SourceInfo } from "../queue/types";

const source: SourceInfo = {
  width: 1920,
  height: 1080,
  codec: "avc",
  canDecode: true,
};

const allowAll: EncodeProbe = {
  video: async () => true,
  audio: async () => true,
};

const noH264: EncodeProbe = {
  video: async (codec) => codec !== "avc",
  audio: async () => true,
};

const noVp9: EncodeProbe = {
  video: async (codec) => codec !== "vp9" && codec !== "avc",
  audio: async () => true,
};

const request = (over: Partial<ConversionRequest> = {}): ConversionRequest => ({
  container: "source",
  quality: "medium",
  target: null,
  ...over,
});

describe("sourceContainer", () => {
  it("keeps webm as webm", () => {
    expect(sourceContainer("clip.webm")).toBe("webm");
    expect(sourceContainer("clip.ogv")).toBe("webm");
  });

  it("maps mp4-family and everything else to mp4", () => {
    expect(sourceContainer("clip.mp4")).toBe("mp4");
    expect(sourceContainer("clip.mov")).toBe("mp4");
    expect(sourceContainer("clip.mkv")).toBe("mp4");
    expect(sourceContainer("clip.avi")).toBe("mp4");
    expect(sourceContainer("noextension")).toBe("mp4");
  });

  it("is case-insensitive", () => {
    expect(sourceContainer("CLIP.WEBM")).toBe("webm");
  });
});

describe("pickOutputPlan", () => {
  it("keeps the source container and picks avc + aac for mp4", async () => {
    const { plan, fallbackNotice } = await pickOutputPlan(
      request(),
      source,
      "clip.mp4",
      allowAll,
    );
    expect(plan.container).toBe("mp4");
    expect(plan.video.codec).toBe("avc");
    expect(plan.audio.codec).toBe("aac");
    expect(fallbackNotice).toBeNull();
  });

  it("keeps the source container and picks vp9 + opus for webm", async () => {
    const { plan } = await pickOutputPlan(
      request(),
      source,
      "clip.webm",
      allowAll,
    );
    expect(plan.container).toBe("webm");
    expect(plan.video.codec).toBe("vp9");
    expect(plan.audio.codec).toBe("opus");
  });

  it("falls back from mp4 to webm with a notice when H.264 cannot be encoded", async () => {
    const { plan, fallbackNotice } = await pickOutputPlan(
      request(),
      source,
      "clip.mp4",
      noH264,
    );
    expect(plan.container).toBe("webm");
    expect(plan.video.codec).toBe("vp9");
    expect(fallbackNotice).toBe(H264_FALLBACK_NOTICE);
  });

  it("falls back from vp9 to vp8 without a notice", async () => {
    const { plan, fallbackNotice } = await pickOutputPlan(
      request({ container: "webm" }),
      source,
      "clip.mp4",
      noVp9,
    );
    expect(plan.video.codec).toBe("vp8");
    expect(fallbackNotice).toBeNull();
  });

  it("honours an explicit container over the source extension", async () => {
    const { plan } = await pickOutputPlan(
      request({ container: "webm" }),
      source,
      "clip.mp4",
      allowAll,
    );
    expect(plan.container).toBe("webm");
  });

  it("omits dimensions when no target is requested", async () => {
    const { plan } = await pickOutputPlan(
      request(),
      source,
      "clip.mp4",
      allowAll,
    );
    expect(plan.video.width).toBeUndefined();
    expect(plan.video.height).toBeUndefined();
    expect(plan.video.fit).toBeUndefined();
  });

  it("passes the requested target through, fit included", async () => {
    const { plan } = await pickOutputPlan(
      request({ target: { width: 1080, height: 1920, fit: "cover" } }),
      source,
      "clip.mp4",
      allowAll,
    );
    expect(plan.video.width).toBe(1080);
    expect(plan.video.height).toBe(1920);
    expect(plan.video.fit).toBe("cover");
  });

  it("throws when the browser can encode neither vp9 nor vp8", async () => {
    const nothing: EncodeProbe = {
      video: async () => false,
      audio: async () => true,
    };
    await expect(
      pickOutputPlan(request(), source, "clip.mp4", nothing),
    ).rejects.toThrow("当前浏览器无法编码任何受支持的视频格式");
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run packages/video-core/src/convert/plan.test.ts`
Expected: FAIL，`Failed to resolve import "./plan"`

- [ ] **Step 3: 实现 plan.ts**

```ts
import {
  QUALITY_HIGH,
  QUALITY_LOW,
  QUALITY_MEDIUM,
  canEncodeAudio,
  canEncodeVideo,
  type AudioCodec,
  type Quality,
  type VideoCodec,
} from "mediabunny";
import type { SourceInfo } from "../queue/types";
import type { Dimensions, FitMode } from "./geometry";

export type Container = "mp4" | "webm";
export type QualityLevel = "low" | "medium" | "high";

// What a plugin asks for. `container: "source"` means "keep whatever the input
// was"; the plugin does not need to know the extension→container mapping.
export type ConversionRequest = {
  container: Container | "source";
  quality: QualityLevel;
  target: (Dimensions & { fit: FitMode }) | null;
};

// The settled decision. convertVideo() executes this without second-guessing it.
export type ConversionPlan = {
  container: Container;
  video: {
    codec: VideoCodec;
    bitrate: Quality;
    width?: number;
    height?: number;
    fit?: FitMode;
  };
  audio: {
    codec: AudioCodec;
    bitrate: Quality;
  };
};

export type PlanOutcome = {
  plan: ConversionPlan;
  fallbackNotice: string | null;
};

// Injected so the browser capability check is testable.
export type EncodeProbe = {
  video: (
    codec: VideoCodec,
    config: { width: number; height: number; bitrate: Quality },
  ) => Promise<boolean>;
  audio: (codec: AudioCodec, config: { bitrate: Quality }) => Promise<boolean>;
};

export const browserEncodeProbe: EncodeProbe = {
  video: (codec, config) => canEncodeVideo(codec, config),
  audio: (codec, config) => canEncodeAudio(codec, config),
};

export const H264_FALLBACK_NOTICE =
  "此浏览器无法编码 H.264，将改为输出 WebM（VP9/VP8 + Opus）。";

const QUALITY_BY_LEVEL: Record<QualityLevel, Quality> = {
  low: QUALITY_LOW,
  medium: QUALITY_MEDIUM,
  high: QUALITY_HIGH,
};

const CONTAINER_BY_EXTENSION: Record<string, Container> = {
  webm: "webm",
  ogv: "webm",
};

// Everything that is not a WebM-family file lands in MP4: it is the widest
// interchange container, and MOV/MKV/AVI users expect something playable.
export function sourceContainer(filename: string): Container {
  const extension = filename.split(".").pop()?.toLowerCase() ?? "";
  return CONTAINER_BY_EXTENSION[extension] ?? "mp4";
}

async function pickWebmCodec(
  probe: EncodeProbe,
  config: { width: number; height: number; bitrate: Quality },
): Promise<VideoCodec> {
  if (await probe.video("vp9", config)) return "vp9";
  if (await probe.video("vp8", config)) return "vp8";
  throw new Error(
    "当前浏览器无法编码任何受支持的视频格式（VP9/VP8），请更换浏览器。",
  );
}

export async function pickOutputPlan(
  request: ConversionRequest,
  source: SourceInfo,
  filename: string,
  probe: EncodeProbe = browserEncodeProbe,
): Promise<PlanOutcome> {
  const bitrate = QUALITY_BY_LEVEL[request.quality];
  const width = request.target?.width ?? source.width;
  const height = request.target?.height ?? source.height;
  const config = { width, height, bitrate };

  const desired =
    request.container === "source"
      ? sourceContainer(filename)
      : request.container;

  const dimensions = request.target
    ? {
        width: request.target.width,
        height: request.target.height,
        fit: request.target.fit,
      }
    : {};

  if (desired === "mp4") {
    const canAvc = await probe.video("avc", config);
    const canAac = await probe.audio("aac", { bitrate });
    if (canAvc && canAac) {
      return {
        plan: {
          container: "mp4",
          video: { codec: "avc", bitrate, ...dimensions },
          audio: { codec: "aac", bitrate },
        },
        fallbackNotice: null,
      };
    }
    return {
      plan: {
        container: "webm",
        video: { codec: await pickWebmCodec(probe, config), bitrate, ...dimensions },
        audio: { codec: "opus", bitrate },
      },
      fallbackNotice: H264_FALLBACK_NOTICE,
    };
  }

  return {
    plan: {
      container: "webm",
      video: { codec: await pickWebmCodec(probe, config), bitrate, ...dimensions },
      audio: { codec: "opus", bitrate },
    },
    fallbackNotice: null,
  };
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run packages/video-core/src/convert/plan.test.ts`
Expected: PASS，11 个用例

- [ ] **Step 5: 补 index.ts 出口并提交**

在 `packages/video-core/index.ts` 追加：

```ts
export type {
  Container,
  ConversionPlan,
  ConversionRequest,
  EncodeProbe,
  PlanOutcome,
  QualityLevel,
} from "./src/convert/plan";
export {
  H264_FALLBACK_NOTICE,
  browserEncodeProbe,
  pickOutputPlan,
  sourceContainer,
} from "./src/convert/plan";
```

```bash
git add packages/video-core
git commit -m "feat(video-core): add output plan selection with H.264 fallback"
```

---

### Task 5: `convert.ts` — 执行转换

**Files:**
- Create: `packages/video-core/src/convert/convert.ts`
- Modify: `packages/video-core/index.ts`

**Interfaces:**
- Consumes: `ConversionPlan`（Task 4）、`ConversionOutput` / `ConvertCallbacks`（Task 1）、`buildOutputName`（Task 1）
- Produces: `convertVideo(file: File, plan: ConversionPlan, callbacks?: ConvertCallbacks): Promise<ConversionOutput>`；`MIME_BY_CONTAINER` / `EXTENSION_BY_CONTAINER`

**说明：** 本任务无单测——`Conversion` 需要真实视频字节与浏览器编解码器，happy-dom 下无法运行。它的正确性由 Task 11（video-compress 行为零变化）与 Task 14（video-resize 手动冒烟）验证。这是有意识的取舍：为它写 mock 测试只会测到 mock 本身。

- [ ] **Step 1: 实现 convert.ts**

```ts
import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
  type OutputFormat,
} from "mediabunny";
import { buildOutputName } from "../queue/format";
import type { ConversionOutput, ConvertCallbacks } from "../queue/types";
import type { Container, ConversionPlan } from "./plan";

// Encoding runs on the browser's native WebCodecs pipeline (hardware-accelerated
// where available). Frames stream through the encoder instead of being buffered
// in a fixed wasm heap, which is why this replaced the ffmpeg.wasm path.

export const MIME_BY_CONTAINER: Record<Container, string> = {
  mp4: "video/mp4",
  webm: "video/webm",
};

export const EXTENSION_BY_CONTAINER: Record<Container, string> = {
  mp4: "mp4",
  webm: "webm",
};

function outputFormatFor(container: Container): OutputFormat {
  return container === "mp4" ? new Mp4OutputFormat() : new WebMOutputFormat();
}

function describeDiscarded(conversion: Conversion): string {
  return conversion.discardedTracks
    .map((entry) => `${entry.track.type}（${entry.reason}）`)
    .join("、");
}

export async function convertVideo(
  file: File,
  plan: ConversionPlan,
  callbacks: ConvertCallbacks = {},
): Promise<ConversionOutput> {
  const { onProgress, onLog } = callbacks;

  const input = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(file),
  });

  const output = new Output({
    format: outputFormatFor(plan.container),
    target: new BufferTarget(),
  });

  const conversion = await Conversion.init({
    input,
    output,
    video: plan.video,
    audio: plan.audio,
  });

  onLog?.(
    `输出：${plan.container.toUpperCase()}（${plan.video.codec} + ${plan.audio.codec}）` +
      (plan.video.width && plan.video.height
        ? ` · ${plan.video.width}×${plan.video.height}（${plan.video.fit}）`
        : " · 保持源尺寸"),
  );

  if (conversion.discardedTracks.length > 0) {
    onLog?.(`已丢弃轨道：${describeDiscarded(conversion)}`);
  }
  if (!conversion.isValid) {
    throw new Error(
      `无法转换这个文件。原因：${describeDiscarded(conversion) || "输出不包含任何可用轨道"}。`,
    );
  }

  if (onProgress) {
    conversion.onProgress = (progress) => {
      onProgress(Math.min(1, Math.max(0, progress)));
    };
  }

  await conversion.execute();

  const buffer = output.target.buffer;
  if (!buffer) {
    throw new Error("转换完成但没有产出数据，请重试。");
  }

  return {
    bytes: new Uint8Array(buffer),
    filename: buildOutputName(file.name, EXTENSION_BY_CONTAINER[plan.container]),
    mimeType: MIME_BY_CONTAINER[plan.container],
  };
}
```

- [ ] **Step 2: 类型检查**

Run: `bun --filter @repo/video-core typecheck`
Expected: 无错误。若 `Output.target.buffer` 或 `OutputFormat` 的类型报错，以 `plugins/video-compress/src/lib/webcodecs-client.ts:101-139` 的既有写法为准调整。

- [ ] **Step 3: 补 index.ts 出口并提交**

在 `packages/video-core/index.ts` 追加：

```ts
export {
  EXTENSION_BY_CONTAINER,
  MIME_BY_CONTAINER,
  convertVideo,
} from "./src/convert/convert";
```

```bash
git add packages/video-core
git commit -m "feat(video-core): add plan-driven video conversion"
```

---

## Phase C — 队列状态机

### Task 6: `useVideoQueue` + 状态机测试

**Files:**
- Create: `packages/video-core/src/queue/use-video-queue.ts`
- Test: `packages/video-core/src/queue/use-video-queue.test.tsx`
- Modify: `packages/video-core/index.ts`

**Interfaces:**
- Consumes: Task 1 全部类型与 `validateFile` / `buildSummary`、Task 3 的 `describeUndecodable`
- Produces: `type UseVideoQueueOptions`；`type VideoQueue`；`useVideoQueue(options: UseVideoQueueOptions): VideoQueue`

**这是本次重构的安全网。** 当前 759 行的 `VideoCompressPlugin.tsx` 零测试覆盖，本任务先把状态机行为钉死，Task 11 才敢动它。

- [ ] **Step 1: 写失败测试**

`packages/video-core/src/queue/use-video-queue.test.tsx`：

```tsx
// @vitest-environment happy-dom
//
// Explicit per-file override: the repo-root vitest.workspace.ts doesn't reliably
// propagate each project's own environment setting, so pin it here too.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useVideoQueue, type VideoQueue } from "./use-video-queue";
import type { ConversionOutput, SourceInfo } from "./types";

// React's act() checks this flag before allowing synchronous flushing in a
// non-browser test environment; happy-dom doesn't set it automatically.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let created: string[] = [];
let revoked: string[] = [];
let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  created = [];
  revoked = [];
  let counter = 0;
  // happy-dom has no real object URL store; stub it so the test can assert that
  // every URL we hand out is eventually released.
  URL.createObjectURL = vi.fn(() => {
    counter += 1;
    const url = `blob:test-${counter}`;
    created.push(url);
    return url;
  });
  URL.revokeObjectURL = vi.fn((url: string) => {
    revoked.push(url);
  });
});

afterEach(() => {
  if (root && container) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

function fakeFile(name: string, size = 1000): File {
  return new File([new Uint8Array(size)], name, { type: "video/mp4" });
}

function mountQueue(
  options: Parameters<typeof useVideoQueue>[0],
): { current: VideoQueue } {
  const captured = { current: null as VideoQueue | null };

  function Harness() {
    captured.current = useVideoQueue(options);
    return null;
  }

  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(<Harness />);
  });

  if (!captured.current) throw new Error("Harness failed to capture the queue");
  return captured as { current: VideoQueue };
}

function unmount() {
  act(() => root?.unmount());
  root = null;
}

const okOutput: ConversionOutput = {
  bytes: new Uint8Array(400),
  filename: "a.webm",
  mimeType: "video/webm",
};

const decodableSource: SourceInfo = {
  width: 1920,
  height: 1080,
  codec: "avc",
  canDecode: true,
};

describe("useVideoQueue: enqueue", () => {
  it("accepts supported files and reports rejected ones", () => {
    const queue = mountQueue({ convert: async () => okOutput });

    act(() => {
      queue.current.addFiles([
        fakeFile("good.mp4"),
        new File([new Uint8Array(10)], "bad.txt", { type: "text/plain" }),
      ]);
    });

    expect(queue.current.items).toHaveLength(1);
    expect(queue.current.items[0].status).toBe("pending");
    expect(queue.current.error).toContain("已跳过 1 个文件");
    expect(queue.current.error).toContain("格式不支持");
  });
});

describe("useVideoQueue: probing", () => {
  it("marks an undecodable file as error without blocking the others", async () => {
    const probe = async (file: File): Promise<SourceInfo> =>
      file.name === "hevc.mp4"
        ? { width: 1920, height: 1080, codec: "hevc", canDecode: false }
        : decodableSource;

    const queue = mountQueue({ convert: async () => okOutput, probe });

    await act(async () => {
      queue.current.addFiles([fakeFile("hevc.mp4"), fakeFile("ok.mp4")]);
    });

    const [bad, good] = queue.current.items;
    expect(bad.status).toBe("error");
    expect(bad.error).toContain("HEVC/H.265");
    expect(good.status).toBe("pending");
    expect(good.source).toEqual(decodableSource);
  });
});

describe("useVideoQueue: processing", () => {
  it("processes serially — the second convert starts only after the first resolves", async () => {
    const order: string[] = [];
    const releases: Array<() => void> = [];
    const convert = (file: File) => {
      order.push(`start:${file.name}`);
      return new Promise<ConversionOutput>((resolve) => {
        releases.push(() => {
          order.push(`end:${file.name}`);
          resolve(okOutput);
        });
      });
    };

    const queue = mountQueue({ convert });
    act(() => {
      queue.current.addFiles([fakeFile("a.mp4"), fakeFile("b.mp4")]);
    });

    let pending: Promise<void>;
    act(() => {
      pending = queue.current.process();
    });

    expect(order).toEqual(["start:a.mp4"]);

    await act(async () => {
      releases[0]();
    });
    await act(async () => {
      releases[1]();
      await pending;
    });

    expect(order).toEqual([
      "start:a.mp4",
      "end:a.mp4",
      "start:b.mp4",
      "end:b.mp4",
    ]);
    expect(queue.current.items.every((item) => item.status === "done")).toBe(
      true,
    );
  });

  it("keeps going after one file fails", async () => {
    const convert = async (file: File): Promise<ConversionOutput> => {
      if (file.name === "bad.mp4") throw new Error("编码失败");
      return okOutput;
    };

    const queue = mountQueue({ convert });
    act(() => {
      queue.current.addFiles([fakeFile("bad.mp4"), fakeFile("good.mp4")]);
    });
    await act(async () => {
      await queue.current.process();
    });

    expect(queue.current.items[0].status).toBe("error");
    expect(queue.current.items[0].error).toBe("编码失败");
    expect(queue.current.items[1].status).toBe("done");
    expect(queue.current.summary.doneCount).toBe(1);
    expect(queue.current.summary.errorCount).toBe(1);
  });

  it("errors when the queue is empty", async () => {
    const queue = mountQueue({ convert: async () => okOutput });
    await act(async () => {
      await queue.current.process();
    });
    expect(queue.current.error).toBe("请先选择视频。");
  });
});

describe("useVideoQueue: object URL lifecycle", () => {
  it("releases the previous URL when an item is retried", async () => {
    const queue = mountQueue({ convert: async () => okOutput });
    act(() => {
      queue.current.addFiles([fakeFile("a.mp4")]);
    });
    await act(async () => {
      await queue.current.process();
    });

    const firstUrl = queue.current.items[0].result?.url;
    expect(firstUrl).toBe(created[0]);

    await act(async () => {
      await queue.current.retry(queue.current.items[0].id);
    });

    expect(revoked).toContain(firstUrl);
    expect(queue.current.items[0].result?.url).toBe(created[1]);
  });

  it("releases the URL when an item is removed", async () => {
    const queue = mountQueue({ convert: async () => okOutput });
    act(() => {
      queue.current.addFiles([fakeFile("a.mp4")]);
    });
    await act(async () => {
      await queue.current.process();
    });

    const url = queue.current.items[0].result?.url;
    act(() => {
      queue.current.removeItem(queue.current.items[0].id);
    });

    expect(queue.current.items).toHaveLength(0);
    expect(revoked).toContain(url);
  });

  it("releases every URL on clearAll", async () => {
    const queue = mountQueue({ convert: async () => okOutput });
    act(() => {
      queue.current.addFiles([fakeFile("a.mp4"), fakeFile("b.mp4")]);
    });
    await act(async () => {
      await queue.current.process();
    });

    act(() => {
      queue.current.clearAll();
    });

    expect(queue.current.items).toHaveLength(0);
    expect(revoked).toEqual(expect.arrayContaining(created));
  });

  it("releases every URL on unmount", async () => {
    const queue = mountQueue({ convert: async () => okOutput });
    act(() => {
      queue.current.addFiles([fakeFile("a.mp4")]);
    });
    await act(async () => {
      await queue.current.process();
    });

    unmount();

    expect(revoked).toEqual(expect.arrayContaining(created));
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run packages/video-core/src/queue/use-video-queue.test.tsx`
Expected: FAIL，`Failed to resolve import "./use-video-queue"`

- [ ] **Step 3: 实现 use-video-queue.ts**

```ts
import { useCallback, useEffect, useRef, useState } from "react";
import { describeUndecodable } from "../convert/probe";
import { buildSummary } from "./summary";
import { validateFile } from "./validate";
import type {
  BatchSummary,
  ConversionOutput,
  ConversionResult,
  ConvertCallbacks,
  QueueItem,
  SourceInfo,
} from "./types";

const MAX_LOG_LINES = 500;

export type UseVideoQueueOptions = {
  // The plugin's own conversion. The queue never inspects it, which is how this
  // hook stays free of any "compress" or "resize" domain knowledge.
  convert: (
    file: File,
    callbacks: ConvertCallbacks,
  ) => Promise<ConversionOutput>;
  // Optional: when provided, every enqueued file is probed and files the browser
  // cannot decode are failed immediately instead of at conversion time.
  probe?: (file: File) => Promise<SourceInfo>;
  validate?: (file: File) => string | null;
};

export type VideoQueue = {
  items: QueueItem[];
  error: string | null;
  logs: string[];
  isProcessing: boolean;
  summary: BatchSummary;
  addFiles: (files: FileList | File[] | undefined) => void;
  removeItem: (id: string) => void;
  clearAll: () => void;
  process: () => Promise<void>;
  retry: (id: string) => Promise<void>;
  setError: (message: string | null) => void;
};

function normalizeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "视频处理失败，请更换文件重试。";
}

export function useVideoQueue({
  convert,
  probe,
  validate = validateFile,
}: UseVideoQueueOptions): VideoQueue {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);

  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => {
    return () => {
      for (const item of itemsRef.current) {
        if (item.result) URL.revokeObjectURL(item.result.url);
      }
    };
  }, []);

  const runProbe = useCallback(
    async (id: string, file: File) => {
      if (!probe) return;
      try {
        const source = await probe(file);
        setItems((prev) =>
          prev.map((item) => {
            if (item.id !== id) return item;
            return source.canDecode
              ? { ...item, status: "pending", source }
              : {
                  ...item,
                  status: "error",
                  source,
                  error: describeUndecodable(source),
                };
          }),
        );
      } catch (caught) {
        setItems((prev) =>
          prev.map((item) =>
            item.id === id
              ? { ...item, status: "error", error: normalizeError(caught) }
              : item,
          ),
        );
      }
    },
    [probe],
  );

  const addFiles = useCallback(
    (fileList: FileList | File[] | undefined) => {
      const incoming = fileList ? Array.from(fileList) : [];
      if (incoming.length === 0) return;

      const accepted: QueueItem[] = [];
      const rejected: string[] = [];

      for (const file of incoming) {
        const reason = validate(file);
        if (reason) {
          rejected.push(`${file.name}（${reason}）`);
          continue;
        }
        accepted.push({
          id: crypto.randomUUID(),
          file,
          status: probe ? "probing" : "pending",
          progress: 0,
          source: null,
          result: null,
          error: null,
        });
      }

      if (accepted.length > 0) {
        setItems((prev) => [...prev, ...accepted]);
      }
      setError(
        rejected.length > 0
          ? `已跳过 ${rejected.length} 个文件：${rejected.join("、")}`
          : null,
      );

      for (const item of accepted) {
        void runProbe(item.id, item.file);
      }
    },
    [probe, runProbe, validate],
  );

  const removeItem = useCallback((id: string) => {
    setItems((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target?.result) URL.revokeObjectURL(target.result.url);
      return prev.filter((item) => item.id !== id);
    });
  }, []);

  const clearAll = useCallback(() => {
    setItems((prev) => {
      for (const item of prev) {
        if (item.result) URL.revokeObjectURL(item.result.url);
      }
      return [];
    });
    setError(null);
  }, []);

  const runItem = useCallback(
    async (id: string, file: File) => {
      setItems((prev) =>
        prev.map((item) =>
          item.id === id
            ? { ...item, status: "processing", progress: 0, error: null }
            : item,
        ),
      );
      const startedAt = performance.now();
      try {
        const output = await convert(file, {
          onProgress: (ratio) =>
            setItems((prev) =>
              prev.map((item) =>
                item.id === id ? { ...item, progress: ratio } : item,
              ),
            ),
          onLog: (line) =>
            setLogs((prev) => [...prev, line].slice(-MAX_LOG_LINES)),
        });
        const blob = new Blob([output.bytes as Uint8Array<ArrayBuffer>], {
          type: output.mimeType,
        });
        const result: ConversionResult = {
          url: URL.createObjectURL(blob),
          bytes: output.bytes,
          size: blob.size,
          filename: output.filename,
          mimeType: output.mimeType,
          durationMs: performance.now() - startedAt,
        };
        setItems((prev) =>
          prev.map((item) => {
            if (item.id !== id) return item;
            if (item.result) URL.revokeObjectURL(item.result.url); // retry: drop old URL
            return { ...item, status: "done", progress: 1, result, error: null };
          }),
        );
      } catch (caught) {
        setItems((prev) =>
          prev.map((item) =>
            item.id === id
              ? { ...item, status: "error", error: normalizeError(caught) }
              : item,
          ),
        );
      }
    },
    [convert],
  );

  const process = useCallback(async () => {
    if (itemsRef.current.length === 0) {
      setError("请先选择视频。");
      return;
    }
    // Mirrors the pre-refactor behaviour: pressing the main button also retries
    // failed items. Files still being probed are skipped.
    const snapshot = itemsRef.current
      .filter((item) => item.status !== "done" && item.status !== "probing")
      .map((item) => ({ id: item.id, file: item.file }));
    if (snapshot.length === 0) return;

    setError(null);
    setLogs([]);
    setIsProcessing(true);
    try {
      for (const { id, file } of snapshot) {
        await runItem(id, file);
      }
    } finally {
      setIsProcessing(false);
    }
  }, [runItem]);

  const retry = useCallback(
    async (id: string) => {
      const target = itemsRef.current.find((item) => item.id === id);
      if (!target) return;
      setError(null);
      setLogs([]);
      setIsProcessing(true);
      try {
        await runItem(id, target.file);
      } finally {
        setIsProcessing(false);
      }
    },
    [runItem],
  );

  return {
    items,
    error,
    logs,
    isProcessing,
    summary: buildSummary(items),
    addFiles,
    removeItem,
    clearAll,
    process,
    retry,
    setError,
  };
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run packages/video-core/src/queue/use-video-queue.test.tsx`
Expected: PASS，10 个用例

- [ ] **Step 5: 补 index.ts 出口并提交**

在 `packages/video-core/index.ts` 追加：

```ts
export type {
  UseVideoQueueOptions,
  VideoQueue,
} from "./src/queue/use-video-queue";
export { useVideoQueue } from "./src/queue/use-video-queue";
```

```bash
git add packages/video-core
git commit -m "feat(video-core): add useVideoQueue state machine with tests"
```

---

## Phase D — 共享 UI

### Task 7: 共享图标与拖拽区

**Files:**
- Create: `packages/video-core/src/ui/icons.tsx`
- Create: `packages/video-core/src/ui/VideoDropZone.tsx`
- Modify: `packages/video-core/index.ts`

**Interfaces:**
- Consumes: 无
- Produces: 图标组件 `LockIcon` / `UploadIcon` / `DownloadIcon` / `RetryIcon` / `CloseIcon` / `BoltIcon` / `FilmIcon` / `ShieldIcon` / `SparkIcon` / `SpinnerIcon`（均为 `(): JSX.Element`，无 props）；`VideoDropZone(props: VideoDropZoneProps)`，其中

```ts
type VideoDropZoneProps = {
  itemCount: number;
  accept: string;
  hint: string;          // 空队列时的第二行说明文案
  onFiles: (files: FileList | File[] | undefined) => void;
};
```

- [ ] **Step 1: 迁移图标**

把 `plugins/video-compress/src/VideoCompressPlugin.tsx:588-759` 的十个图标函数**原样**剪切到 `packages/video-core/src/ui/icons.tsx`，每个前面加 `export`。不改任何 SVG 内容——这些图标已在生产中使用，任何改动都会造成视觉差异。文件头加一行注释：

```tsx
// Shared inline icons for the video tools. Kept as plain functions with no props
// so they stay tree-shakeable and free of any styling assumptions.
```

- [ ] **Step 2: 实现 VideoDropZone**

`packages/video-core/src/ui/VideoDropZone.tsx`。JSX 结构与 class 名完全照搬 `plugins/video-compress/src/VideoCompressPlugin.tsx:241-296`，只把变化的文案提为 props：

```tsx
import { useRef, useState } from "react";
import { UploadIcon } from "./icons";

export type VideoDropZoneProps = {
  itemCount: number;
  accept: string;
  hint: string;
  onFiles: (files: FileList | File[] | undefined) => void;
};

export function VideoDropZone({
  itemCount,
  accept,
  hint,
  onFiles,
}: VideoDropZoneProps) {
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div
      className={`drop-zone${isDragging ? " is-dragging" : ""}${itemCount > 0 ? " is-compact" : ""}`}
      onDragEnter={(event) => {
        event.preventDefault();
        setIsDragging(true);
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
          setIsDragging(false);
        }
      }}
      onDrop={(event) => {
        event.preventDefault();
        setIsDragging(false);
        onFiles(event.dataTransfer.files);
      }}
    >
      <button
        className={`drop-prompt${itemCount > 0 ? " compact" : ""}`}
        type="button"
        onClick={() => inputRef.current?.click()}
      >
        <span className="upload-icon">
          <UploadIcon />
        </span>
        {itemCount > 0 ? (
          <>
            <strong>继续添加视频</strong>
            <span>已选 {itemCount} 个 · 支持一次多选</span>
          </>
        ) : (
          <>
            <strong>拖入视频，可一次多个</strong>
            <span>{hint}</span>
            <span className="choose-button">选择视频</span>
          </>
        )}
      </button>
      <input
        ref={inputRef}
        className="visually-hidden"
        type="file"
        multiple
        accept={accept}
        onChange={(event) => {
          onFiles(event.target.files ?? undefined);
          event.target.value = "";
        }}
      />
    </div>
  );
}
```

- [ ] **Step 3: 类型检查**

Run: `bun --filter @repo/video-core typecheck`
Expected: 无错误

- [ ] **Step 4: 补 index.ts 出口并提交**

```ts
export {
  BoltIcon,
  CloseIcon,
  DownloadIcon,
  FilmIcon,
  LockIcon,
  RetryIcon,
  ShieldIcon,
  SparkIcon,
  SpinnerIcon,
  UploadIcon,
} from "./src/ui/icons";
export { VideoDropZone } from "./src/ui/VideoDropZone";
export type { VideoDropZoneProps } from "./src/ui/VideoDropZone";
```

```bash
git add packages/video-core
git commit -m "feat(video-core): add shared icons and drop zone"
```

---

### Task 8: 队列列表、汇总面板、日志面板

**Files:**
- Create: `packages/video-core/src/ui/VideoQueueList.tsx`
- Create: `packages/video-core/src/ui/BatchSummaryPanel.tsx`
- Create: `packages/video-core/src/ui/LogPanel.tsx`
- Modify: `packages/video-core/index.ts`

**Interfaces:**
- Consumes: `QueueItem` / `BatchSummary`（Task 1）、`formatBytes`（Task 1）、图标（Task 7）
- Produces:

```ts
type VideoQueueListProps = {
  items: readonly QueueItem[];
  isProcessing: boolean;
  downloadTitle: string;                        // 例："下载 WebM"
  renderSubline: (item: QueueItem) => ReactNode; // 插件决定副标题怎么写
  onRetry: (id: string) => void;
  onRemove: (id: string) => void;
};
type BatchSummaryPanelProps = { summary: BatchSummary; itemCount: number };
type LogPanelProps = { logs: readonly string[]; defaultOpen: boolean };
```

**说明：** `renderSubline` 做成 prop，因为 compress 显示「节省百分比」而 resize 要显示「1920×1080 → 1080×1920」，这是两者唯一的行级差异。

- [ ] **Step 1: 实现 VideoQueueList**

结构照搬 `plugins/video-compress/src/VideoCompressPlugin.tsx:348-430`：

```tsx
import type { ReactNode } from "react";
import type { QueueItem } from "../queue/types";
import { CloseIcon, DownloadIcon, FilmIcon, RetryIcon, SpinnerIcon } from "./icons";

export type VideoQueueListProps = {
  items: readonly QueueItem[];
  isProcessing: boolean;
  downloadTitle: string;
  renderSubline: (item: QueueItem) => ReactNode;
  onRetry: (id: string) => void;
  onRemove: (id: string) => void;
};

export function VideoQueueList({
  items,
  isProcessing,
  downloadTitle,
  renderSubline,
  onRetry,
  onRemove,
}: VideoQueueListProps) {
  if (items.length === 0) return null;

  return (
    <ul className="queue-list">
      {items.map((item) => (
        <li key={item.id} className={`queue-item status-${item.status}`}>
          <div className="queue-thumb">
            <FilmIcon />
          </div>
          <div className="queue-meta">
            <strong title={item.file.name}>
              {item.result ? item.result.filename : item.file.name}
            </strong>
            <span
              className={`queue-sub${item.status === "error" ? " is-error" : ""}`}
            >
              {renderSubline(item)}
            </span>
            {item.status === "processing" && (
              <div
                className="progress-track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(item.progress * 100)}
              >
                <div
                  className="progress-fill"
                  style={{ width: `${Math.round(item.progress * 100)}%` }}
                />
              </div>
            )}
          </div>
          <div className="queue-actions">
            {item.status === "processing" && (
              <span className="status-chip">
                <SpinnerIcon />
                {Math.round(item.progress * 100)}%
              </span>
            )}
            {item.status === "done" && item.result && (
              <a
                className="icon-button"
                href={item.result.url}
                download={item.result.filename}
                title={downloadTitle}
                aria-label={`下载 ${item.result.filename}`}
              >
                <DownloadIcon />
              </a>
            )}
            {item.status === "error" && (
              <button
                className="icon-button"
                type="button"
                onClick={() => onRetry(item.id)}
                disabled={isProcessing}
                title="重试"
                aria-label="重试"
              >
                <RetryIcon />
              </button>
            )}
            {item.status !== "processing" && (
              <button
                className="icon-button ghost"
                type="button"
                onClick={() => onRemove(item.id)}
                disabled={isProcessing}
                title="移除"
                aria-label="移除"
              >
                <CloseIcon />
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
```

- [ ] **Step 2: 实现 BatchSummaryPanel**

结构照搬 `plugins/video-compress/src/VideoCompressPlugin.tsx:304-346`：

```tsx
import { formatBytes } from "../queue/format";
import type { BatchSummary } from "../queue/types";

export type BatchSummaryPanelProps = {
  summary: BatchSummary;
  itemCount: number;
};

export function BatchSummaryPanel({
  summary,
  itemCount,
}: BatchSummaryPanelProps) {
  if (summary.doneCount === 0 && summary.errorCount === 0) return null;
  const shrank = summary.savings !== null && summary.savings >= 0;

  return (
    <div className="batch-summary" aria-live="polite">
      <div className="summary-metrics">
        <div>
          <span>成功</span>
          <strong>
            {summary.doneCount}/{itemCount}
          </strong>
        </div>
        <div>
          <span>处理前</span>
          <strong>{formatBytes(summary.totalBefore)}</strong>
        </div>
        <div>
          <span>处理后</span>
          <strong>{formatBytes(summary.totalAfter)}</strong>
        </div>
        <div className={shrank ? "positive" : ""}>
          <span>{shrank ? "节省" : "增加"}</span>
          <strong>
            {summary.savings === null
              ? "—"
              : `${Math.abs(summary.savings).toFixed(1)}%`}
          </strong>
        </div>
      </div>
      {summary.errorCount > 0 && (
        <p className="summary-note">
          {summary.errorCount} 个处理失败，可单独重试。
        </p>
      )}
    </div>
  );
}
```

- [ ] **Step 3: 实现 LogPanel**

结构照搬 `plugins/video-compress/src/VideoCompressPlugin.tsx:432-437`：

```tsx
export type LogPanelProps = {
  logs: readonly string[];
  defaultOpen: boolean;
};

export function LogPanel({ logs, defaultOpen }: LogPanelProps) {
  if (logs.length === 0) return null;
  return (
    <details className="log-panel" open={defaultOpen}>
      <summary>转换详情（{logs.length} 条）</summary>
      <pre>{logs.join("\n")}</pre>
    </details>
  );
}
```

- [ ] **Step 4: 类型检查**

Run: `bun --filter @repo/video-core typecheck`
Expected: 无错误

- [ ] **Step 5: 补 index.ts 出口并提交**

```ts
export { BatchSummaryPanel } from "./src/ui/BatchSummaryPanel";
export type { BatchSummaryPanelProps } from "./src/ui/BatchSummaryPanel";
export { LogPanel } from "./src/ui/LogPanel";
export type { LogPanelProps } from "./src/ui/LogPanel";
export { VideoQueueList } from "./src/ui/VideoQueueList";
export type { VideoQueueListProps } from "./src/ui/VideoQueueList";
```

```bash
git add packages/video-core
git commit -m "feat(video-core): add queue list, summary, and log panels"
```

---

### Task 9: 迁移共享样式

**Files:**
- Move: `plugins/video-compress/src/styles.css` → `packages/video-core/src/styles/video-core.css`

**Interfaces:**
- Consumes: 无
- Produces: `@repo/video-core/styles.css` 导入路径（Task 1 的 `package.json` 已声明该 export）

**说明：** 整份 CSS 包在 `@scope (.video-tool)` 里。两个插件的根节点都会带 `video-tool` class，所以**整体迁移、一字不改**是零视觉风险的做法。不要借机重排或清理——那会让 Task 11 的「零变化」验证失去意义。文件里 `.quality-slider` / `.slider-heading` / `.slider-scale` 目前是死样式（compress 现在用 `<select>`），保留：Task 14 的百分比滑块会用上它们。

- [ ] **Step 1: 移动文件**

```bash
mkdir -p packages/video-core/src/styles
git mv plugins/video-compress/src/styles.css packages/video-core/src/styles/video-core.css
```

- [ ] **Step 2: 确认文件完整**

Run: `wc -l packages/video-core/src/styles/video-core.css`
Expected: 969 行，与移动前一致

- [ ] **Step 3: 提交**

```bash
git add -A packages/video-core plugins/video-compress
git commit -m "refactor(video-core): move shared video tool styles into the package"
```

> 此时 `video-compress` 处于短暂的构建失败状态（`src/index.ts` 还在 import 已被移走的 `./styles.css`），由 Task 11 修复。若希望每次提交都可构建，可把本任务与 Task 11 合并提交。

---

## Phase E — 重构 video-compress（风险闸门）

### Task 10: `compress-plan.ts` + 快照测试

**Files:**
- Create: `plugins/video-compress/src/lib/compress-plan.ts`
- Test: `plugins/video-compress/src/lib/compress-plan.test.ts`
- Modify: `plugins/video-compress/package.json`
- Modify: `plugins/video-compress/tsconfig.json`

**Interfaces:**
- Consumes: `ConversionRequest` / `QualityLevel`（Task 4）、`fitWithin`（Task 2）、`SourceInfo`（Task 1）
- Produces: `type CompressSettings = { quality: QualityLevel; maxWidth: number }`；`settingsError(settings: CompressSettings): string | null`；`toConversionRequest(settings: CompressSettings, source: SourceInfo): ConversionRequest`

**这是 FR-019「行为零变化」的机械化保障。**

- [ ] **Step 1: 给 video-compress 加 video-core 依赖**

`plugins/video-compress/package.json` 的 `dependencies` 加一行（并删掉 `mediabunny`，它已下沉到 core）：

```json
"@repo/video-core": "workspace:*",
```

`plugins/video-compress/tsconfig.json` 的 `paths` 加：

```json
"@repo/video-core": ["../../packages/video-core"],
"@repo/video-core/*": ["../../packages/video-core/*"]
```

`references` 加 `{ "path": "../../packages/video-core" }`。

然后 `bun install`。

- [ ] **Step 2: 写失败测试**

`plugins/video-compress/src/lib/compress-plan.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import type { SourceInfo } from "@repo/video-core";
import {
  settingsError,
  toConversionRequest,
  type CompressSettings,
} from "./compress-plan";

const settings: CompressSettings = { quality: "medium", maxWidth: 1280 };

const source = (width: number, height: number): SourceInfo => ({
  width,
  height,
  codec: "avc",
  canDecode: true,
});

describe("settingsError", () => {
  it("accepts a valid resolution cap", () => {
    expect(settingsError(settings)).toBeNull();
  });

  it("rejects a negative maxWidth", () => {
    expect(settingsError({ ...settings, maxWidth: -1 })).toBe(
      "分辨率设置无效。",
    );
  });

  it("rejects a non-integer maxWidth", () => {
    expect(settingsError({ ...settings, maxWidth: 1.5 })).toBe(
      "分辨率设置无效。",
    );
  });
});

describe("toConversionRequest", () => {
  it("always targets webm regardless of the source container", () => {
    expect(toConversionRequest(settings, source(1920, 1080)).container).toBe(
      "webm",
    );
  });

  it("passes the quality level straight through", () => {
    expect(toConversionRequest({ ...settings, quality: "high" }, source(1920, 1080)).quality).toBe("high");
  });

  it("downscales the longest side and uses contain (never distorts)", () => {
    expect(toConversionRequest(settings, source(3840, 2160)).target).toEqual({
      width: 1280,
      height: 720,
      fit: "contain",
    });
  });

  it("leaves target null when the source already fits — never upscales", () => {
    expect(toConversionRequest(settings, source(852, 480)).target).toBeNull();
  });

  it("leaves target null when the cap is 0 (原始分辨率)", () => {
    expect(
      toConversionRequest({ ...settings, maxWidth: 0 }, source(3840, 2160))
        .target,
    ).toBeNull();
  });
});
```

- [ ] **Step 3: 运行测试确认失败**

Run: `bun vitest run plugins/video-compress/src/lib/compress-plan.test.ts`
Expected: FAIL，`Failed to resolve import "./compress-plan"`

- [ ] **Step 4: 实现 compress-plan.ts**

```ts
import {
  fitWithin,
  type ConversionRequest,
  type QualityLevel,
  type SourceInfo,
} from "@repo/video-core";

export type CompressSettings = {
  // Subjective target quality, mapped downstream to mediabunny's QUALITY_*.
  quality: QualityLevel;
  // Downscale so the LONGEST side is at most this many px. 0 = keep source size.
  maxWidth: number;
};

export function settingsError(settings: CompressSettings): string | null {
  if (!Number.isInteger(settings.maxWidth) || settings.maxWidth < 0) {
    return "分辨率设置无效。";
  }
  return null;
}

// Compression always lands in WebM and never upscales — that is the whole point
// of this tool, so the container is not user-selectable here.
export function toConversionRequest(
  settings: CompressSettings,
  source: SourceInfo,
): ConversionRequest {
  const fitted = fitWithin(source.width, source.height, settings.maxWidth);
  return {
    container: "webm",
    quality: settings.quality,
    target: fitted ? { ...fitted, fit: "contain" } : null,
  };
}
```

- [ ] **Step 5: 运行测试确认通过**

Run: `bun vitest run plugins/video-compress/src/lib/compress-plan.test.ts`
Expected: PASS，8 个用例

- [ ] **Step 6: 提交**

```bash
git add plugins/video-compress packages/video-core
git commit -m "feat(video-compress): add compress-plan mapping onto video-core"
```

---

### Task 11: `video-compress` 接入 core（闸门）

**Files:**
- Modify: `plugins/video-compress/src/VideoCompressPlugin.tsx`（759 行 → 约 250 行）
- Modify: `plugins/video-compress/src/index.ts`
- Delete: `plugins/video-compress/src/lib/video-batch.ts`
- Delete: `plugins/video-compress/src/lib/video-batch.test.ts`
- Delete: `plugins/video-compress/src/lib/webcodecs-client.ts`
- Delete: `plugins/video-compress/src/ffmpeg-assets.d.ts`（ffmpeg 路径早已废弃，此处一并清掉）

**Interfaces:**
- Consumes: Task 1–10 的全部导出
- Produces: 无新导出。`VideoCompressPlugin` 的对外签名不变。

**这是风险闸门。本任务的验收标准是「什么都没变」。**

- [ ] **Step 1: 改写 index.ts**

```ts
import "@repo/video-core/styles.css";

export { VideoCompressPlugin } from "./VideoCompressPlugin";
```

- [ ] **Step 2: 重写 VideoCompressPlugin.tsx**

保留原文件的 hero、三步说明、footer、设置面板 JSX **一字不改**（`plugins/video-compress/src/VideoCompressPlugin.tsx:204-238`、`:440-527`、`:530-558`），把队列/拖拽/列表/汇总/日志/图标换成 core 的实现。骨架：

```tsx
import { useCallback, useMemo, useState } from "react";
import {
  BatchSummaryPanel,
  BoltIcon,
  FilmIcon,
  LockIcon,
  LogPanel,
  ShieldIcon,
  SparkIcon,
  SpinnerIcon,
  VideoDropZone,
  VideoQueueList,
  convertVideo,
  formatBytes,
  pickOutputPlan,
  probeVideo,
  useVideoQueue,
  type ConversionOutput,
  type ConvertCallbacks,
  type QualityLevel,
  type QueueItem,
} from "@repo/video-core";
import {
  settingsError,
  toConversionRequest,
  type CompressSettings,
} from "./lib/compress-plan";

const ACCEPT =
  "video/mp4,video/quicktime,video/webm,video/x-msvideo,video/x-matroska,video/mpeg,.mp4,.m4v,.mov,.webm,.avi,.mkv,.mpg,.mpeg";

const DROP_HINT =
  "支持 MP4 / MOV / MKV / WebM / AVI 等，单个最大 2 GB · 由浏览器解码能力决定";

const RESOLUTION_OPTIONS: ReadonlyArray<{ label: string; value: number }> = [
  { label: "原始分辨率", value: 0 },
  { label: "1080p (最长边 1920)", value: 1920 },
  { label: "720p (最长边 1280)", value: 1280 },
  { label: "480p (最长边 854)", value: 854 },
  { label: "360p (最长边 640)", value: 640 },
];

const QUALITY_OPTIONS: ReadonlyArray<{ label: string; value: QualityLevel }> = [
  { label: "更小体积", value: "low" },
  { label: "均衡", value: "medium" },
  { label: "更高画质", value: "high" },
];

export function VideoCompressPlugin() {
  const [quality, setQuality] = useState<QualityLevel>("medium");
  // A 720p cap is a sensible "compress for web" default. It clamps the LONGEST
  // side and never upscales, so smaller sources are untouched.
  const [maxWidth, setMaxWidth] = useState(1280);

  const settings = useMemo<CompressSettings>(
    () => ({ quality, maxWidth }),
    [quality, maxWidth],
  );

  const convert = useCallback(
    async (
      file: File,
      callbacks: ConvertCallbacks,
    ): Promise<ConversionOutput> => {
      const source = await probeVideo(file);
      const request = toConversionRequest(settings, source);
      const { plan } = await pickOutputPlan(request, source, file.name);
      callbacks.onLog?.(
        `源：${source.width}×${source.height}（${source.codec ?? "未知"}）`,
      );
      return convertVideo(file, plan, callbacks);
    },
    [settings],
  );

  const queue = useVideoQueue({ convert, probe: probeVideo });

  const start = useCallback(async () => {
    const invalid = settingsError(settings);
    if (invalid) {
      queue.setError(invalid);
      return;
    }
    await queue.process();
  }, [queue, settings]);

  const processedCount = queue.items.filter(
    (item) => item.status === "done" || item.status === "error",
  ).length;

  return (
    <div className="app-shell tool-page video-tool">
      {/* hero / workspace / explainer / footer：结构与文案与重构前完全一致，
          仅把 drop zone、summary、queue list、log panel 换成 core 组件 */}
    </div>
  );
}

function renderSubline(item: QueueItem) {
  if (item.status === "error") return item.error ?? "处理失败";
  if (item.status === "probing") return "读取视频信息…";
  if (item.status === "processing") {
    // Before the first progress event we're still probing/configuring the codecs.
    return item.progress > 0 ? "编码中…" : "准备编码器…";
  }
  if (item.status === "done" && item.result) {
    const savings =
      item.file.size > 0 ? (1 - item.result.size / item.file.size) * 100 : null;
    const change =
      savings === null
        ? ""
        : ` · ${savings >= 0 ? "节省" : "增加"} ${Math.abs(savings).toFixed(1)}%`;
    return `${formatBytes(item.file.size)} → ${formatBytes(item.result.size)}${change}`;
  }
  return formatBytes(item.file.size);
}
```

workspace 区域内组件替换的对应关系：

| 原 JSX | 替换为 |
|---|---|
| `:241-296` 拖拽区 | `<VideoDropZone itemCount={queue.items.length} accept={ACCEPT} hint={DROP_HINT} onFiles={queue.addFiles} />` |
| `:298-302` 错误条 | 保持原样，数据源改为 `queue.error` |
| `:304-346` 汇总 | `<BatchSummaryPanel summary={queue.summary} itemCount={queue.items.length} />` |
| `:348-430` 队列列表 | `<VideoQueueList items={queue.items} isProcessing={queue.isProcessing} downloadTitle="下载 WebM" renderSubline={renderSubline} onRetry={(id) => void queue.retry(id)} onRemove={queue.removeItem} />` |
| `:432-437` 日志 | `<LogPanel logs={queue.logs} defaultOpen={queue.summary.errorCount > 0} />` |
| `:494-521` 按钮 | 保持原样，`onClick` 改为 `() => void start()`，`onClick={clearAll}` 改为 `queue.clearAll` |

- [ ] **Step 3: 删除已下沉的旧文件**

```bash
git rm plugins/video-compress/src/lib/video-batch.ts \
       plugins/video-compress/src/lib/video-batch.test.ts \
       plugins/video-compress/src/lib/webcodecs-client.ts \
       plugins/video-compress/src/ffmpeg-assets.d.ts
```

- [ ] **Step 4: 类型检查与全量测试**

Run: `bun install && bun typecheck && bun test`
Expected: 全绿。`plugins/video-compress` 下只剩 `compress-plan.test.ts` 一个测试文件。

- [ ] **Step 5: 检查行数**

Run: `wc -l plugins/video-compress/src/VideoCompressPlugin.tsx`
Expected: 约 250 行（原 759 行）

- [ ] **Step 6: 人工冒烟——这是闸门，必须逐条确认**

Run: `bun studio:dev`，打开 `/video-compress`，逐项核对：

1. 页面视觉与重构前完全一致（hero 文案、三个特点卡片、设置面板、WEBM 徽章、三步说明、footer）
2. 拖入一个 MP4：出现在队列，副标题显示文件大小
3. 「最大分辨率」选 720p、画质选「均衡」，点「开始压缩」：进度条推进，完成后显示 `原大小 → 新大小 · 节省 xx%`
4. 下载按钮产出 `.webm` 文件，可正常播放
5. 一次拖入 3 个文件：串行处理，逐个完成
6. 拖入一个 `.txt`：提示「已跳过 1 个文件（格式不支持）」
7. 「清空队列」后再拖入文件仍正常工作
8. 输出文件的分辨率与重构前一致（同一源文件、同一设置下）

任何一项不符 → **停止，不要进入 Task 12**，先修复。

- [ ] **Step 7: 提交**

```bash
git add -A plugins/video-compress packages/video-core
git commit -m "refactor(video-compress): build on @repo/video-core"
```

> **PR 拆分点。** 到此为止 1–11 任务构成一个自洽的、可独立合并的变更：共享包建立、现有插件重构、行为零变化。若希望降低单次评审体量，在此开 PR 合并，再继续 Phase F。

---

## Phase F — video-resize 插件

### Task 12: 插件骨架与 manifest

**Files:**
- Create: `plugins/video-resize/package.json`
- Create: `plugins/video-resize/manifest.json`
- Create: `plugins/video-resize/tsconfig.json`
- Create: `plugins/video-resize/vite.config.ts`
- Create: `plugins/video-resize/src/manifest.ts`

**Interfaces:**
- Consumes: `parsePluginManifest`（`@repo/plugin-sdk`）
- Produces: `videoResizeManifest`；包名 `@repo/plugin-video-resize`；插件 id `dev.dabang.video.resize`

- [ ] **Step 1: 建 package.json**

```json
{
  "name": "@repo/plugin-video-resize",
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
    "@repo/video-core": "workspace:*",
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

- [ ] **Step 2: 建 manifest.json**

注意 `outputs` 同时含 mp4 与 webm——这是本插件与 compress 的关键区别，`deriveCategory` 会据 `inputs` 的 `video/` 前缀把它归入 Video 分类：

```json
{
  "id": "dev.dabang.video.resize",
  "name": "Video Resize",
  "description": "在浏览器本地调整视频画幅：精确宽高、9:16 / 1:1 / 16:9 等比例预设、百分比缩放，支持裁剪、补边与拉伸，默认保持原有容器格式。无需上传，不依赖后端。",
  "version": "0.1.0",
  "entry": "./src/VideoResizePlugin.tsx",
  "permissions": ["file:read"],
  "network": false,
  "inputs": [
    "video/mp4",
    "video/quicktime",
    "video/webm",
    "video/x-msvideo",
    "video/x-matroska",
    "video/mpeg"
  ],
  "outputs": ["video/mp4", "video/webm"],
  "capabilities": ["batch", "offline"]
}
```

- [ ] **Step 3: 建 tsconfig.json 与 vite.config.ts**

`tsconfig.json`：

```json
{
  "extends": "../../packages/typescript-config/react.jsonc",
  "compilerOptions": {
    "composite": true,
    "noEmit": true,
    "tsBuildInfoFile": "../../.cache/tsconfig/plugin-video-resize.tsbuildinfo",
    "paths": {
      "@repo/plugin-sdk": ["../../packages/plugin-sdk"],
      "@repo/plugin-sdk/*": ["../../packages/plugin-sdk/*"],
      "@repo/video-core": ["../../packages/video-core"],
      "@repo/video-core/*": ["../../packages/video-core/*"]
    }
  },
  "include": ["**/*.ts", "**/*.tsx", "manifest.json"],
  "exclude": ["**/node_modules/**/*", "dist"],
  "references": [
    { "path": "../../packages/plugin-sdk" },
    { "path": "../../packages/video-core" }
  ]
}
```

`vite.config.ts`：

```ts
import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    environment: "happy-dom",
  },
});
```

- [ ] **Step 4: 建 manifest.ts**

```ts
import { parsePluginManifest } from "@repo/plugin-sdk";
import rawManifest from "../manifest.json";

export const videoResizeManifest = parsePluginManifest(rawManifest);
```

- [ ] **Step 5: 安装并验证 manifest 通过 schema 校验**

Run: `bun install && bun --filter @repo/plugin-video-resize typecheck`
Expected: 无错误。若 `parsePluginManifest` 在别处运行时抛错，对照 `packages/plugin-sdk/src/manifest.ts` 的 zod schema 调整字段。

- [ ] **Step 6: 提交**

```bash
git add plugins/video-resize
git commit -m "feat(video-resize): scaffold plugin package and manifest"
```

---

### Task 13: `resize-plan.ts` — 三模式映射与校验

**Files:**
- Create: `plugins/video-resize/src/lib/resize-plan.ts`
- Test: `plugins/video-resize/src/lib/resize-plan.test.ts`

**Interfaces:**
- Consumes: `ConversionRequest` / `QualityLevel` / `SourceInfo` / `FitMode` / `Container`（Task 1、2、4）、`ratioDimensions` / `scaleDimensions`（Task 2）
- Produces:

```ts
type Ratio = "9:16" | "1:1" | "16:9" | "4:3" | "3:4";
type OutputChoice = "source" | "mp4" | "webm";
type ResizeSettings =
  | { mode: "ratio"; ratio: Ratio; shortSide: number; fit: FitMode }
  | { mode: "exact"; width: number; height: number; lockAspect: boolean; fit: FitMode }
  | { mode: "scale"; percent: number };
```

`resizeSettingsError(settings: ResizeSettings): string | null`；`resolveTarget(settings: ResizeSettings, source: SourceInfo): { width: number; height: number; fit: FitMode }`；`toConversionRequest(settings: ResizeSettings, output: OutputChoice, quality: QualityLevel, source: SourceInfo): ConversionRequest`；常量 `RATIO_OPTIONS` / `SHORT_SIDE_OPTIONS` / `MIN_DIMENSION` / `MAX_DIMENSION` / `MIN_PERCENT` / `MAX_PERCENT`

- [ ] **Step 1: 写失败测试**

`plugins/video-resize/src/lib/resize-plan.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import type { SourceInfo } from "@repo/video-core";
import {
  resizeSettingsError,
  resolveTarget,
  toConversionRequest,
  type ResizeSettings,
} from "./resize-plan";

const source: SourceInfo = {
  width: 1920,
  height: 1080,
  codec: "avc",
  canDecode: true,
};

describe("resolveTarget: ratio mode", () => {
  it("turns a ratio plus a short side into concrete even dimensions", () => {
    const settings: ResizeSettings = {
      mode: "ratio",
      ratio: "9:16",
      shortSide: 1080,
      fit: "cover",
    };
    expect(resolveTarget(settings, source)).toEqual({
      width: 1080,
      height: 1920,
      fit: "cover",
    });
  });

  it("carries the chosen fit through", () => {
    const settings: ResizeSettings = {
      mode: "ratio",
      ratio: "1:1",
      shortSide: 720,
      fit: "contain",
    };
    expect(resolveTarget(settings, source).fit).toBe("contain");
  });
});

describe("resolveTarget: exact mode", () => {
  it("uses the given width and height verbatim", () => {
    const settings: ResizeSettings = {
      mode: "exact",
      width: 800,
      height: 600,
      lockAspect: false,
      fit: "contain",
    };
    expect(resolveTarget(settings, source)).toEqual({
      width: 800,
      height: 600,
      fit: "contain",
    });
  });

  it("derives the height from the source aspect ratio when locked", () => {
    const settings: ResizeSettings = {
      mode: "exact",
      width: 960,
      height: 123, // ignored while locked
      lockAspect: true,
      fit: "fill",
    };
    expect(resolveTarget(settings, source)).toEqual({
      width: 960,
      height: 540,
      fit: "fill",
    });
  });
});

describe("resolveTarget: scale mode", () => {
  it("scales the source and always uses fill (equal ratio, no distortion)", () => {
    const settings: ResizeSettings = { mode: "scale", percent: 50 };
    expect(resolveTarget(settings, source)).toEqual({
      width: 960,
      height: 540,
      fit: "fill",
    });
  });

  it("upscales above 100% — resize is allowed to enlarge", () => {
    const settings: ResizeSettings = { mode: "scale", percent: 150 };
    expect(resolveTarget(settings, source)).toEqual({
      width: 2880,
      height: 1620,
      fit: "fill",
    });
  });
});

describe("resizeSettingsError", () => {
  it("accepts valid settings in all three modes", () => {
    expect(
      resizeSettingsError({
        mode: "ratio",
        ratio: "9:16",
        shortSide: 1080,
        fit: "cover",
      }),
    ).toBeNull();
    expect(
      resizeSettingsError({
        mode: "exact",
        width: 800,
        height: 600,
        lockAspect: false,
        fit: "contain",
      }),
    ).toBeNull();
    expect(resizeSettingsError({ mode: "scale", percent: 100 })).toBeNull();
  });

  it("rejects odd dimensions in exact mode", () => {
    expect(
      resizeSettingsError({
        mode: "exact",
        width: 801,
        height: 600,
        lockAspect: false,
        fit: "contain",
      }),
    ).toBe("宽高必须是 2 到 7680 之间的偶数。");
  });

  it("rejects out-of-range dimensions in exact mode", () => {
    expect(
      resizeSettingsError({
        mode: "exact",
        width: 8000,
        height: 600,
        lockAspect: false,
        fit: "contain",
      }),
    ).toBe("宽高必须是 2 到 7680 之间的偶数。");
  });

  it("ignores the height field in exact mode while aspect is locked", () => {
    expect(
      resizeSettingsError({
        mode: "exact",
        width: 800,
        height: 0,
        lockAspect: true,
        fit: "contain",
      }),
    ).toBeNull();
  });

  it("rejects an out-of-range percent in scale mode", () => {
    expect(resizeSettingsError({ mode: "scale", percent: 10 })).toBe(
      "缩放比例需在 25% 到 200% 之间。",
    );
    expect(resizeSettingsError({ mode: "scale", percent: 300 })).toBe(
      "缩放比例需在 25% 到 200% 之间。",
    );
  });
});

describe("toConversionRequest", () => {
  it("defaults to keeping the source container", () => {
    const request = toConversionRequest(
      { mode: "scale", percent: 50 },
      "source",
      "medium",
      source,
    );
    expect(request.container).toBe("source");
    expect(request.quality).toBe("medium");
    expect(request.target).toEqual({ width: 960, height: 540, fit: "fill" });
  });

  it("honours an explicit container choice", () => {
    expect(
      toConversionRequest(
        { mode: "scale", percent: 50 },
        "webm",
        "high",
        source,
      ).container,
    ).toBe("webm");
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run plugins/video-resize/src/lib/resize-plan.test.ts`
Expected: FAIL，`Failed to resolve import "./resize-plan"`

- [ ] **Step 3: 实现 resize-plan.ts**

```ts
import {
  ratioDimensions,
  scaleDimensions,
  toEven,
  type ConversionRequest,
  type FitMode,
  type QualityLevel,
  type SourceInfo,
} from "@repo/video-core";

export type Ratio = "9:16" | "1:1" | "16:9" | "4:3" | "3:4";
export type OutputChoice = "source" | "mp4" | "webm";

// Three mutually exclusive ways to express a target size. Modelled as a
// discriminated union so `scale` cannot carry a `fit` — equal-ratio scaling
// can never distort, and offering the choice would only confuse.
export type ResizeSettings =
  | { mode: "ratio"; ratio: Ratio; shortSide: number; fit: FitMode }
  | {
      mode: "exact";
      width: number;
      height: number;
      lockAspect: boolean;
      fit: FitMode;
    }
  | { mode: "scale"; percent: number };

export const RATIO_OPTIONS: ReadonlyArray<{ label: string; value: Ratio }> = [
  { label: "9:16 竖屏", value: "9:16" },
  { label: "1:1 方形", value: "1:1" },
  { label: "16:9 横屏", value: "16:9" },
  { label: "4:3 横屏", value: "4:3" },
  { label: "3:4 竖屏", value: "3:4" },
];

// The number is the SHORT side, so one option means the same visual class in
// both portrait and landscape.
export const SHORT_SIDE_OPTIONS: ReadonlyArray<{
  label: string;
  value: number;
}> = [
  { label: "2160（4K 级）", value: 2160 },
  { label: "1440", value: 1440 },
  { label: "1080", value: 1080 },
  { label: "720", value: 720 },
  { label: "480", value: 480 },
];

export const MIN_DIMENSION = 2;
export const MAX_DIMENSION = 7680;
export const MIN_PERCENT = 25;
export const MAX_PERCENT = 200;

const DIMENSION_ERROR = `宽高必须是 ${MIN_DIMENSION} 到 ${MAX_DIMENSION} 之间的偶数。`;
const PERCENT_ERROR = `缩放比例需在 ${MIN_PERCENT}% 到 ${MAX_PERCENT}% 之间。`;

function isValidDimension(value: number): boolean {
  return (
    Number.isInteger(value) &&
    value % 2 === 0 &&
    value >= MIN_DIMENSION &&
    value <= MAX_DIMENSION
  );
}

export function resizeSettingsError(settings: ResizeSettings): string | null {
  if (settings.mode === "scale") {
    if (
      !Number.isFinite(settings.percent) ||
      settings.percent < MIN_PERCENT ||
      settings.percent > MAX_PERCENT
    ) {
      return PERCENT_ERROR;
    }
    return null;
  }
  if (settings.mode === "exact") {
    if (!isValidDimension(settings.width)) return DIMENSION_ERROR;
    // While the aspect is locked the height field is derived, not entered.
    if (!settings.lockAspect && !isValidDimension(settings.height)) {
      return DIMENSION_ERROR;
    }
    return null;
  }
  if (!isValidDimension(settings.shortSide)) return DIMENSION_ERROR;
  return null;
}

export function resolveTarget(
  settings: ResizeSettings,
  source: SourceInfo,
): { width: number; height: number; fit: FitMode } {
  if (settings.mode === "scale") {
    // Equal-ratio scaling: the box already matches the source aspect, so `fill`
    // is exact and cheapest.
    return {
      ...scaleDimensions(source.width, source.height, settings.percent),
      fit: "fill",
    };
  }
  if (settings.mode === "ratio") {
    return {
      ...ratioDimensions(settings.ratio, settings.shortSide),
      fit: settings.fit,
    };
  }
  const height = settings.lockAspect
    ? toEven(Math.round((settings.width * source.height) / source.width))
    : settings.height;
  return { width: settings.width, height, fit: settings.fit };
}

export function toConversionRequest(
  settings: ResizeSettings,
  output: OutputChoice,
  quality: QualityLevel,
  source: SourceInfo,
): ConversionRequest {
  return {
    container: output,
    quality,
    target: resolveTarget(settings, source),
  };
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run plugins/video-resize/src/lib/resize-plan.test.ts`
Expected: PASS，14 个用例

- [ ] **Step 5: 提交**

```bash
git add plugins/video-resize
git commit -m "feat(video-resize): add three-mode resize settings and mapping"
```

---

### Task 14: `VideoResizePlugin.tsx` UI

**Files:**
- Create: `plugins/video-resize/src/VideoResizePlugin.tsx`
- Create: `plugins/video-resize/src/index.ts`
- Create: `plugins/video-resize/src/styles.css`

**Interfaces:**
- Consumes: Task 13 全部导出、core 的 UI 组件与 `useVideoQueue`
- Produces: `VideoResizePlugin(): JSX.Element`

- [ ] **Step 1: 建 index.ts 与插件专属样式**

`plugins/video-resize/src/index.ts`：

```ts
import "@repo/video-core/styles.css";
import "./styles.css";

export { VideoResizePlugin } from "./VideoResizePlugin";
```

`plugins/video-resize/src/styles.css`——只放 core 里没有的两个新控件（模式切换分段控件、宽高成对输入）：

```css
@scope (.video-tool) {
  .mode-switch {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 4px;
    padding: 4px;
    margin-bottom: 16px;
    border: 1px solid var(--border, rgba(255, 255, 255, 0.12));
    border-radius: 10px;
  }

  .mode-switch button {
    padding: 8px 4px;
    font: inherit;
    font-size: 13px;
    color: inherit;
    background: none;
    border: 0;
    border-radius: 7px;
    cursor: pointer;
  }

  .mode-switch button[aria-pressed="true"] {
    background: var(--surface-raised, rgba(255, 255, 255, 0.1));
    font-weight: 600;
  }

  .dimension-pair {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 8px;
  }

  .dimension-pair span {
    opacity: 0.5;
  }

  .lock-aspect {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 10px;
    font-size: 13px;
  }

  .fallback-notice {
    margin-top: 12px;
    padding: 10px 12px;
    font-size: 13px;
    line-height: 1.5;
    border-radius: 8px;
    background: rgba(240, 180, 40, 0.12);
    border: 1px solid rgba(240, 180, 40, 0.32);
  }
}
```

CSS 变量名以 `packages/video-core/src/styles/video-core.css` 里 `:scope` 块（第 2–29 行）实际定义的为准，实现时对照替换。

- [ ] **Step 2: 实现 VideoResizePlugin.tsx**

结构骨架如下。hero / explainer / footer 沿用 compress 的版式但换文案，workspace 区完全复用 core 组件：

```tsx
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BatchSummaryPanel,
  BoltIcon,
  FilmIcon,
  LockIcon,
  LogPanel,
  ShieldIcon,
  SparkIcon,
  SpinnerIcon,
  VideoDropZone,
  VideoQueueList,
  convertVideo,
  formatBytes,
  pickOutputPlan,
  probeVideo,
  useVideoQueue,
  type ConversionOutput,
  type ConvertCallbacks,
  type QualityLevel,
  type QueueItem,
} from "@repo/video-core";
import {
  RATIO_OPTIONS,
  SHORT_SIDE_OPTIONS,
  resizeSettingsError,
  resolveTarget,
  toConversionRequest,
  type OutputChoice,
  type Ratio,
  type ResizeSettings,
} from "./lib/resize-plan";

const ACCEPT =
  "video/mp4,video/quicktime,video/webm,video/x-msvideo,video/x-matroska,video/mpeg,.mp4,.m4v,.mov,.webm,.avi,.mkv,.mpg,.mpeg";

const DROP_HINT =
  "支持 MP4 / MOV / MKV / WebM / AVI 等，单个最大 2 GB · 由浏览器解码能力决定";

const FIT_OPTIONS: ReadonlyArray<{
  label: string;
  value: "cover" | "contain" | "fill";
  help: string;
}> = [
  { label: "裁剪", value: "cover", help: "填满画幅，超出部分裁掉，不变形。" },
  { label: "补边", value: "contain", help: "完整保留画面，空白处补边，不变形。" },
  { label: "拉伸", value: "fill", help: "拉满画幅，画面会变形。" },
];

const OUTPUT_OPTIONS: ReadonlyArray<{ label: string; value: OutputChoice }> = [
  { label: "保持原格式", value: "source" },
  { label: "MP4 (H.264)", value: "mp4" },
  { label: "WebM (VP9)", value: "webm" },
];

export function VideoResizePlugin() {
  const [mode, setMode] = useState<ResizeSettings["mode"]>("ratio");
  const [ratio, setRatio] = useState<Ratio>("9:16");
  const [shortSide, setShortSide] = useState(1080);
  const [width, setWidth] = useState(1080);
  const [height, setHeight] = useState(1920);
  const [lockAspect, setLockAspect] = useState(true);
  const [fit, setFit] = useState<"cover" | "contain" | "fill">("cover");
  const [percent, setPercent] = useState(100);
  const [output, setOutput] = useState<OutputChoice>("source");
  const [quality, setQuality] = useState<QualityLevel>("medium");
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);

  const settings = useMemo<ResizeSettings>(() => {
    if (mode === "scale") return { mode: "scale", percent };
    if (mode === "exact")
      return { mode: "exact", width, height, lockAspect, fit };
    return { mode: "ratio", ratio, shortSide, fit };
  }, [fit, height, lockAspect, mode, percent, ratio, shortSide, width]);

  const convert = useCallback(
    async (
      file: File,
      callbacks: ConvertCallbacks,
    ): Promise<ConversionOutput> => {
      const source = await probeVideo(file);
      const request = toConversionRequest(settings, output, quality, source);
      const { plan } = await pickOutputPlan(request, source, file.name);
      callbacks.onLog?.(
        `${file.name}：${source.width}×${source.height} → ${plan.video.width}×${plan.video.height}（${plan.video.fit}）`,
      );
      return convertVideo(file, plan, callbacks);
    },
    [output, quality, settings],
  );

  const queue = useVideoQueue({ convert, probe: probeVideo });

  // Probe the browser's encoder up front so "will output WebM instead" is shown
  // before the user presses start, not 80% into a conversion.
  const firstSource = queue.items.find((item) => item.source)?.source ?? null;
  const firstName = queue.items.find((item) => item.source)?.file.name ?? "";
  useEffect(() => {
    let cancelled = false;
    if (!firstSource || resizeSettingsError(settings)) {
      setFallbackNotice(null);
      return;
    }
    const request = toConversionRequest(settings, output, quality, firstSource);
    void pickOutputPlan(request, firstSource, firstName).then((outcome) => {
      if (!cancelled) setFallbackNotice(outcome.fallbackNotice);
    });
    return () => {
      cancelled = true;
    };
  }, [firstName, firstSource, output, quality, settings]);

  const start = useCallback(async () => {
    const invalid = resizeSettingsError(settings);
    if (invalid) {
      queue.setError(invalid);
      return;
    }
    await queue.process();
  }, [queue, settings]);

  const renderSubline = useCallback(
    (item: QueueItem) => {
      if (item.status === "error") return item.error ?? "处理失败";
      if (item.status === "probing") return "读取视频信息…";
      if (item.status === "processing") {
        return item.progress > 0 ? "编码中…" : "准备编码器…";
      }
      if (item.status === "done" && item.result) {
        return `${formatBytes(item.file.size)} → ${formatBytes(item.result.size)}`;
      }
      if (item.source) {
        const target = resizeSettingsError(settings)
          ? null
          : resolveTarget(settings, item.source);
        const arrow = target ? ` → ${target.width}×${target.height}` : "";
        return `${item.source.width}×${item.source.height}${arrow}`;
      }
      return formatBytes(item.file.size);
    },
    [settings],
  );

  return (
    <div className="app-shell tool-page video-tool">
      {/* hero：标题「改画幅，不改画质。」；三个特点：硬件加速 / 保持原格式 / 无上传请求
          workspace-main：VideoDropZone + 错误条 + BatchSummaryPanel + VideoQueueList + LogPanel
          settings-panel：模式分段控件 + 各模式字段 + fit 三选一（scale 模式隐藏）+ 输出格式 +
                          画质 + fallbackNotice + 开始按钮 + 清空
          explainer：读取 / 缩放 / 下载 三步
          footer：Dabang Local Video · MVP 0.1 */}
    </div>
  );
}
```

设置面板的关键渲染规则（实现时严格遵守）：

1. 模式分段控件用 `<button aria-pressed={mode === value}>`，三项：按比例 / 精确尺寸 / 百分比
2. `mode === "ratio"`：比例下拉（`RATIO_OPTIONS`）+ 短边下拉（`SHORT_SIDE_OPTIONS`），下方帮助文案说明「数字为短边，长边按比例自动计算」
3. `mode === "exact"`：`.dimension-pair` 里两个 `<input type="number" step={2}>`，中间一个 `<span>×</span>`；`lockAspect` 为 true 时高度输入 `disabled` 并显示由源推算出的值
4. `mode === "scale"`：`<input type="range" min={25} max={200} step={5}>`，用 `.quality-slider` 与 `.slider-heading` 类（core CSS 已有），`<output>` 显示 `{percent}%`
5. **`mode === "scale"` 时不渲染 fit 选择器**——这是 FR-011 在 UI 上的体现
6. `fallbackNotice` 非空时在设置面板渲染 `<p className="fallback-notice" role="status">{fallbackNotice}</p>`
7. `.format-badge` 显示当前输出格式：`source` 时显示 `AUTO`，否则 `MP4` / `WEBM`
8. `VideoQueueList` 的 `downloadTitle` 传 `"下载结果"`（输出格式不固定）

- [ ] **Step 3: 类型检查与测试**

Run: `bun --filter @repo/plugin-video-resize typecheck && bun vitest run plugins/video-resize`
Expected: 全绿

- [ ] **Step 4: 检查行数**

Run: `wc -l plugins/video-resize/src/VideoResizePlugin.tsx`
Expected: <400 行

- [ ] **Step 5: 提交**

```bash
git add plugins/video-resize
git commit -m "feat(video-resize): add resize plugin UI"
```

---

### Task 15: 接入 Studio 并端到端验证

**Files:**
- Create: `apps/studio/routes/video-resize.tsx`
- Modify: `apps/studio/lib/plugin-registry.ts`
- Modify: `apps/studio/package.json`
- Modify: `apps/studio/tsconfig.json`

**Interfaces:**
- Consumes: `videoResizeManifest`、`VideoResizePlugin`
- Produces: `/video-resize` 路由；首页 Video 分类下的第二张卡片

- [ ] **Step 1: 加依赖与 tsconfig paths**

`apps/studio/package.json` 的 `dependencies` 加：

```json
"@repo/plugin-video-resize": "workspace:*",
```

`apps/studio/tsconfig.json` 的 `paths` 加三组（`image-privacy` 那组是补此前遗漏的——它已在 `package.json` 里但 paths 缺失）：

```json
"@repo/plugin-image-privacy": ["../../plugins/image-privacy"],
"@repo/plugin-image-privacy/*": ["../../plugins/image-privacy/*"],
"@repo/plugin-video-resize": ["../../plugins/video-resize"],
"@repo/plugin-video-resize/*": ["../../plugins/video-resize/*"],
"@repo/video-core": ["../../packages/video-core"],
"@repo/video-core/*": ["../../packages/video-core/*"]
```

- [ ] **Step 2: 注册到 registry**

`apps/studio/lib/plugin-registry.ts` 三处改动——import、`buildRegistry` 数组、`pluginRoutes`：

```ts
import videoResizeManifestRaw from "@repo/plugin-video-resize/manifest.json";
```

```ts
export const pluginRegistry: PluginManifest[] = buildRegistry([
  imageOptimizeManifestRaw,
  imagePrivacyManifestRaw,
  videoCompressManifestRaw,
  videoResizeManifestRaw,
  aiChatManifestRaw,
]);
```

```ts
export const pluginRoutes: Record<string, string> = {
  "dev.dabang.image.optimize": "/image-optimize",
  "dev.dabang.image.privacy": "/image-privacy",
  "dev.dabang.video.compress": "/video-compress",
  "dev.dabang.video.resize": "/video-resize",
  "dev.dabang.ai.chat": "/ai-chat",
};
```

首页卡片无需改动：`apps/studio/lib/tool-catalog.ts` 的 `deriveCategory` 会按 `inputs` 的 `video/` 前缀自动归入 Video 分类。

- [ ] **Step 3: 建路由**

`apps/studio/routes/video-resize.tsx`：

```tsx
import { createFileRoute } from "@tanstack/react-router";
import { VideoResizePlugin } from "@repo/plugin-video-resize";

export const Route = createFileRoute("/video-resize")({
  component: VideoResizePlugin,
});
```

- [ ] **Step 4: 全量检查**

Run: `bun install && bun typecheck && bun test && bun studio:build`
Expected: 全绿

- [ ] **Step 5: 端到端手动验证**

Run: `bun studio:dev`，逐条核对（对应 spec 的 SC-002 至 SC-005）：

1. 首页 Video 分类下出现两张卡片：Video Compress 与 Video Resize，后者标签含 Batch / Local-only / Offline，网络文案为「No network access — files never leave this device.」
2. `/video-resize` 可打开
3. 拖入 1920×1080 的 MP4：行内显示 `1920×1080 → 1080×1920`（默认 9:16 + 1080 + 裁剪）
4. 点开始 → 输出 MP4（Chrome/Edge 下），画面居中裁剪、不变形
5. 切「补边」重跑 → 输出完整画面居中、上下有边
6. 切「精确尺寸」填 800×600、关锁定、选补边 → 输出正好 800×600
7. 切「百分比」拖到 150% → 输出 2880×1620（验证放大路径，SC-004）
8. **确认百分比模式下页面上没有 fit 选择器**（FR-011）
9. 输出格式下拉切到 WebM → 徽章变 WEBM，输出 `.webm`
10. 在 Firefox 打开同一页面拖入 MP4：**开始之前**设置面板即显示「此浏览器无法编码 H.264，将改为输出 WebM」（SC-003）
11. 精确尺寸填奇数 801 → 点开始时提示「宽高必须是 2 到 7680 之间的偶数。」，不进入处理
12. 回到 `/video-compress` 复查一遍 Task 11 的冒烟项，确认接线没有回归

- [ ] **Step 6: 验证 OQ-001（补边填充色）**

用「补边」模式各跑一次 MP4 与 WebM 输出，观察补边区域的颜色。若 MP4 下补边区出现异常（花屏、绿边等），在 `convertVideo` 的 `plan.video` 里显式指定 mediabunny 的填充色选项，并把结论回写到 `specs/006-video-resize/spec.md` 的 OQ-001。

- [ ] **Step 7: 提交**

```bash
git add apps/studio
git commit -m "feat(studio): register video-resize plugin and route"
```

---

## Self-Review 记录

- **Spec 覆盖：** FR-001→T1、FR-002/003/004→T6、FR-005→T3/T4/T5、FR-006→T4、FR-007→T7/T8/T9、FR-008→T2 附注（`resolveTarget` 移至插件）、FR-009→T12 manifest、FR-010/011/012→T13、FR-013→T5/T13、FR-014/015/016→T4+T14、FR-017→T2 `scaleDimensions` 上调用例、FR-018→T12、FR-019→T10+T11 闸门、FR-020→T11。NFR-001→无网络代码引入；NFR-002→无新依赖；NFR-003→T13 常量；NFR-004→T11/T14 行数检查步骤。SC-001→T11 Step 6；SC-002/003/004→T15 Step 5；SC-005→T15 Step 5.1；SC-006→T15 Step 4；SC-007→T11 Step 5 与 T14 Step 4。OQ-001→T15 Step 6。
- **类型一致性：** `ConversionRequest` / `ConversionPlan` 在 T4 定义，T10、T13 消费，字段名一致（`container` / `quality` / `target`）。`toConversionRequest` 在两个插件里同名但属不同模块，签名不同（compress 二参、resize 四参），互不 import，无冲突。`SourceInfo` 贯穿 T1→T15 未变形。`buildOutputName` 的二参签名在 T1 定义、T5 使用。
- **已知缺测：** `probeVideo` 与 `convertVideo` 无单测（需真实视频字节与浏览器编解码器），由 T11 Step 6 与 T15 Step 5 的手动冒烟覆盖。这是有意取舍，已在对应任务中注明。
