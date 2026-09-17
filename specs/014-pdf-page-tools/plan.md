# PDF Page Tools Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给 `plugins/pdf-toolkit` 加上懒加载的页面缩略图（四个既有模式共享）与新的「页面编辑」模式（旋转 / 删除 / 插入空白页 / 排序 / 撤销重做），全程不联网。

**Architecture:** 先加组件级护栏测试，再把 632 行的 `PdfToolkitPlugin.tsx` 拆成外壳 + 模式组件 + 纯函数，行为不变。缩略图由「纯调度器 `thumbnail-queue`」+「pdf.js 适配层 `thumbnail-renderer`」+「React hook」三层组成，主线程串行渲染、按视口优先。页面编辑是一个不可变 reducer，导出时把操作序列交给 Worker 内的 pdf-lib 一次应用，旋转叠加在页面原有 `/Rotate` 之上。

**Tech Stack:** Bun workspaces、TypeScript、React 19、pdf-lib 1.17、pdfjs-dist 6.x、fflate、Vitest + happy-dom。**不新增任何依赖。**

**Spec:** `specs/014-pdf-page-tools/spec.md`（先读它）。前置背景：`specs/008-pdf-toolkit/spec.md`。

## Global Constraints

- 测试命令：在仓库根目录 `bun run test plugins/pdf-toolkit`（或插件目录内 `bun run test`）。**绝不用 `bun test`**——它绕过 vitest 的 happy-dom 环境并报假失败。
- 类型检查：`bun --filter @repo/plugin-pdf-toolkit typecheck`。构建检查：`bun studio:build`（含 `check-dist-assets`）。
- **不新增依赖**；不修改 `packages/plugin-sdk`；manifest 保持 `network: false`。
- 单文件 ≤ 400 行；`PdfToolkitPlugin.tsx` ≤ 300 行。
- 不可变更新：state 一律返回新对象 / 新数组，reducer 无副作用。
- `lib/` 下文件不得 import React、不得依赖 `File`（`pdf-batch.ts` 例外）。依赖 DOM canvas 的只允许 `render-pages.ts`、`pdfjs-shared.ts`、`thumbnail-renderer.ts` 三个，并在文件头注明。
- 主线程只持有 `File`；每次调用 Worker 前现调 `file.arrayBuffer()` 并放进 transfer 列表，**绝不缓存已 transfer 的 buffer**（transfer 后 buffer 被 detach，第二次导出会拿到空数组）。
- UI 文案全中文，文案以 spec 为准，逐字复制。
- 组件测试文件首行写 `// @vitest-environment happy-dom`，并设置 `IS_REACT_ACT_ENVIRONMENT`（仓库既有约定，见 `plugins/image-watermark/src/WatermarkControls.test.tsx`）。
- 可访问性：卡片 / 列表行容器**不加** `role="button"`（会把内部按钮从辅助技术可达树中剪掉，008 的教训）。
- 提交信息遵循 `<type>: <description>`，结尾加 `Co-Authored-By` 行（按执行环境要求）。

## File Structure

最终结构（★ = 正确性决定验收，测试必须充分）：

| 文件 | 职责 | 引入于 |
|---|---|---|
| `src/PdfToolkitPlugin.tsx` | 外壳：共享 state、tab、导出编排 | 改 T2, T5, T8 |
| `src/PdfToolkitPlugin.test.tsx` | 外壳护栏测试 | T1 |
| `src/download.ts` | `download()`、`errorMessage()` | T2 |
| `src/exports.ts` | 各模式导出流程（调用 Worker / pdf.js，触发下载） | T2, 改 T8 |
| `src/modes/mode.ts` | `Mode` 类型、tab 与按钮文案 | T2, 改 T8 |
| `src/modes/RangeSelection.tsx` | 拆分 / 重排 / 转图片共用：范围输入、分组、页面网格 | T2, 改 T5 |
| `src/modes/ImageOptions.tsx` | 转图片参数面板 | T2 |
| `src/modes/OrganizeMode.tsx` | 页面编辑模式 | T8 |
| `src/components/ImportZone.tsx` | 拖放区 + 隐藏 file input | T2 |
| `src/components/FileList.tsx` | 文件列表 | T2 |
| `src/components/PageGrid.tsx` | 页码 / 缩略图网格（选择型） | T2, 改 T5 |
| `src/components/PageThumb.tsx` | 单个缩略图框（骨架 / 图片 / 失败 / 空白 + 旋转） | T5 |
| `src/components/OrganizeCard.tsx` | 页面编辑卡片 | T8 |
| `src/hooks/use-pdf-files.ts` | 文件导入、探测、选择、排序、移除 | T2 |
| `src/hooks/use-page-thumbnails.ts` | 打开 pdf.js 文档、观察视口、驱动队列、管理 blob URL | T5 |
| `src/hooks/use-page-edits.ts` | 按当前文件保存编辑 state | T8 |
| `src/lib/selection.ts` ★ | 范围输入 → 选中页 / 错误；点选网格 → 新输入 | T2 |
| `src/lib/pdfjs-shared.ts` | pdf.js worker 配置、错误归一、canvas 编码 | T3 |
| `src/lib/thumbnail-queue.ts` ★ | 串行、优先级、去重、取消 | T4 |
| `src/lib/thumbnail-size.ts` | 缩略图缩放比 | T5 |
| `src/lib/thumbnail-renderer.ts` | pdf.js 打开文档、渲染单页缩略图 | T5 |
| `src/lib/page-edits.ts` ★ | 编辑 reducer、撤销栈、脏检查、汇总、转 ops | T6 |
| `src/lib/edit-announcements.ts` | `aria-live` 播报文案 | T6 |
| `src/lib/organize.ts` ★ | pdf-lib 应用 ops（旋转叠加、空白页尺寸） | T7 |
| `src/protocol.ts` | 新增 `Quarter`、`OrganizeOp`、`OrganizePayload`、`OrganizeResult` | 改 T6 |
| `src/worker.ts` | 新增 `organize` 分支 | 改 T7 |
| `src/lib/pdf-batch.ts` | `buildOutputName` 后缀加 `已编辑` | 改 T8 |
| `src/styles.css` | 缩略图网格与编辑卡片样式 | 改 T5, T8 |
| `manifest.json` | 描述更新 | 改 T8 |
| `specs/014-pdf-page-tools/browser-verification.md` | 人工验证记录 | T9 |

以下路径若无前缀，均相对 `plugins/pdf-toolkit/`。

---

## Task 1: 外壳护栏测试

在动任何结构之前，把现有外壳的可观察行为钉住。重构（T2）前后这份测试都必须通过。

**Files:**
- Create: `src/PdfToolkitPlugin.test.tsx`

**Interfaces:**
- Consumes: 现有 `PdfToolkitPlugin`（`src/PdfToolkitPlugin.tsx`），`@repo/plugin-sdk` 的 `usePluginWorker`（被 mock）。
- Produces: 测试辅助 `mount()`、`dropFiles()`、`flush()`、`tab()`，后续 T5 / T8 会修改本文件。

- [ ] **Step 1: 写测试**

```tsx
// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { runMock } = vi.hoisted(() => ({ runMock: vi.fn() }));
vi.mock("@repo/plugin-sdk", () => ({
  usePluginWorker: () => ({ run: runMock }),
}));

import { PdfToolkitPlugin } from "./PdfToolkitPlugin";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  runMock.mockReset();
  runMock.mockImplementation(async (type: string) => {
    if (type === "probe") return { pageCount: 3 };
    throw new Error(`unexpected worker call: ${type}`);
  });
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

function mount(): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(<PdfToolkitPlugin />));
  return container;
}

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function pdf(name = "a.pdf"): File {
  return new File([new Uint8Array([37, 80, 68, 70])], name, { type: "application/pdf" });
}

async function dropFiles(host: HTMLElement, files: File[]): Promise<void> {
  const zone = host.querySelector(".pdf-dropzone");
  if (!zone) throw new Error("拖放区未渲染");
  const event = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: { files } });
  act(() => {
    zone.dispatchEvent(event);
  });
  await flush();
}

function tab(host: HTMLElement, label: string): HTMLButtonElement {
  const button = Array.from(host.querySelectorAll<HTMLButtonElement>(".pdf-tabs button")).find(
    (candidate) => candidate.textContent === label,
  );
  if (!button) throw new Error(`找不到 tab：${label}`);
  return button;
}

describe("PdfToolkitPlugin shell", () => {
  it("renders the mode tabs and switches the active one", () => {
    const host = mount();
    const labels = Array.from(host.querySelectorAll(".pdf-tabs button")).map((b) => b.textContent);
    expect(labels).toEqual(["合并", "拆分 / 提取", "重排 / 删除", "转图片"]);
    act(() => tab(host, "拆分 / 提取").click());
    expect(tab(host, "拆分 / 提取").className).toBe("active");
    expect(tab(host, "合并").className).toBe("");
  });

  it("skips non-PDF files without calling the worker", async () => {
    const host = mount();
    await dropFiles(host, [new File(["x"], "a.png", { type: "image/png" })]);
    expect(host.textContent).toContain("已跳过：a.png（仅支持 PDF 文件）");
    expect(runMock).not.toHaveBeenCalled();
  });

  it("probes a PDF and shows its page count and page grid", async () => {
    const host = mount();
    await dropFiles(host, [pdf()]);
    expect(runMock).toHaveBeenCalledWith("probe", expect.anything(), undefined, expect.any(Array));
    expect(host.textContent).toContain("3 页");
    act(() => tab(host, "拆分 / 提取").click());
    expect(host.querySelectorAll(".page-grid button")).toHaveLength(3);
    const input = host.querySelector<HTMLInputElement>(".pdf-selection input:not([type])");
    expect(input?.value).toBe("1-3");
  });

  it("toggles a page off in the grid and rewrites the range", async () => {
    const host = mount();
    await dropFiles(host, [pdf()]);
    act(() => tab(host, "重排 / 删除").click());
    const first = host.querySelectorAll<HTMLButtonElement>(".page-grid button")[0];
    act(() => first.click());
    const input = host.querySelector<HTMLInputElement>(".pdf-selection input:not([type])");
    expect(input?.value).toBe("2-3");
  });

  it("refuses to merge fewer than two ready files", async () => {
    const host = mount();
    await dropFiles(host, [pdf()]);
    const exportButton = host.querySelector<HTMLButtonElement>(".pdf-actionbar > button");
    await act(async () => exportButton?.click());
    expect(host.textContent).toContain("至少需要两份可用的 PDF 才能合并");
  });
});
```

- [ ] **Step 2: 运行，确认全部通过**（这是护栏，针对现有代码应当直接绿）

Run: `bun run test plugins/pdf-toolkit/src/PdfToolkitPlugin.test.tsx`
Expected: 5 passed。若某条失败，说明对现有行为的理解有误——**修测试去匹配现状，不要改产品代码**。

- [ ] **Step 3: 提交**

```bash
git add plugins/pdf-toolkit/src/PdfToolkitPlugin.test.tsx
git commit -m "test: add shell guard tests for pdf-toolkit before refactor"
```

---

## Task 2: 拆分外壳（纯重构，行为不变）

**Files:**
- Create: `src/download.ts`、`src/exports.ts`、`src/modes/mode.ts`、`src/modes/RangeSelection.tsx`、`src/modes/ImageOptions.tsx`、`src/components/ImportZone.tsx`、`src/components/FileList.tsx`、`src/components/PageGrid.tsx`、`src/hooks/use-pdf-files.ts`、`src/lib/selection.ts`
- Test: `src/lib/selection.test.ts`
- Modify: `src/PdfToolkitPlugin.tsx`（整体重写为外壳）

**Interfaces:**
- Consumes: 既有 `lib/page-range.ts`、`lib/pdf-batch.ts`、`lib/image-output.ts`、`lib/render-options.ts`、`lib/render-pages.ts`、`protocol.ts`。
- Produces（后续任务依赖，名称与类型必须一致）:
  - `download(bytes: Uint8Array, name: string, type: string): void`、`errorMessage(error: unknown): string`
  - `type RunWorker = ReturnType<typeof usePluginWorker>["run"]`、`type ParsedRange`
  - `exportMerge(run, files: File[])`、`exportSplit(run, file, range, grouping)`、`exportReorder(run, file, range)`、`exportImages(options: ImageExportOptions): Promise<string | null>`
  - `type Mode`、`MODES`、`MODE_LABELS`、`EXPORT_LABELS`
  - `usePdfFiles(run, onReady)` → `{ items, active, addFiles, choose, move, remove }`；`type PdfItem`、`type ReadyPdfItem`
  - `resolveSelection(mode, rangeInput, pageCount): SelectionState`、`toggleRangeInput(mode, selected, page, hasError): string`
  - `PageGrid` props `{ pageCount, selected, showOrder, onToggle }`

- [ ] **Step 1: 为新的纯函数写失败测试 `src/lib/selection.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { resolveSelection, toggleRangeInput } from "./selection";

describe("resolveSelection", () => {
  it("returns ascending unique pages for split and image", () => {
    expect(resolveSelection("split", "3,1-2,2", 5).selected).toEqual([1, 2, 3]);
    expect(resolveSelection("image", "4-", 5).selected).toEqual([4, 5]);
  });
  it("keeps written order for reorder", () => {
    const state = resolveSelection("reorder", "3,1,2", 3);
    expect(state.selected).toEqual([3, 1, 2]);
    expect(state.rangeError).toBeNull();
  });
  it("reports parse errors", () => {
    const state = resolveSelection("split", "9", 3);
    expect(state.rangeError).toBe("第 9 页超出范围（共 3 页）");
    expect(state.selected).toEqual([]);
  });
  it("reports duplicate pages only in reorder", () => {
    expect(resolveSelection("reorder", "1,1", 3).rangeError).toBe("页码 1 重复出现");
    expect(resolveSelection("split", "1,1", 3).rangeError).toBeNull();
  });
});

describe("toggleRangeInput", () => {
  it("starts over from the clicked page when the input is invalid", () => {
    expect(toggleRangeInput("split", [], 4, true)).toBe("4");
  });
  it("removes a selected page", () => {
    expect(toggleRangeInput("split", [1, 2, 3], 2, false)).toBe("1,3");
  });
  it("inserts in ascending order for split", () => {
    expect(toggleRangeInput("split", [1, 3], 2, false)).toBe("1-3");
  });
  it("appends to the end for reorder", () => {
    expect(toggleRangeInput("reorder", [3, 1], 2, false)).toBe("3,1-2");
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `bun run test plugins/pdf-toolkit/src/lib/selection.test.ts`
Expected: FAIL，`Failed to resolve import "./selection"`。

- [ ] **Step 3: 实现 `src/lib/selection.ts`**

```ts
import {
  formatPageRange,
  parsePageRange,
  toReorderSequence,
  toSplitSelection,
  type PageRangeParse,
} from "./page-range";

export type SelectionMode = "split" | "reorder" | "image";

export type SelectionState = {
  parsed: PageRangeParse;
  /** split / image 为升序去重；reorder 为书写顺序。出错时为空数组。 */
  selected: number[];
  rangeError: string | null;
};

export function resolveSelection(
  mode: SelectionMode,
  rangeInput: string,
  pageCount: number,
): SelectionState {
  const parsed = parsePageRange(rangeInput, pageCount);
  if (!parsed.ok) return { parsed, selected: [], rangeError: parsed.error };
  if (mode === "reorder") {
    const sequence = toReorderSequence(parsed);
    return sequence.ok
      ? { parsed, selected: sequence.order, rangeError: null }
      : { parsed, selected: [], rangeError: sequence.error };
  }
  return { parsed, selected: toSplitSelection(parsed).merged, rangeError: null };
}

export function toggleRangeInput(
  mode: SelectionMode,
  selected: readonly number[],
  page: number,
  hasError: boolean,
): string {
  if (hasError) return String(page);
  if (selected.includes(page)) {
    return formatPageRange(selected.filter((n) => n !== page));
  }
  return formatPageRange(
    mode === "reorder" ? [...selected, page] : [...selected, page].sort((a, b) => a - b),
  );
}
```

- [ ] **Step 4: 运行确认通过**

Run: `bun run test plugins/pdf-toolkit/src/lib/selection.test.ts`
Expected: 8 passed。

- [ ] **Step 5: 创建 `src/download.ts`**（从旧外壳原样搬出 `download` 与 `message`，后者改名 `errorMessage`）

```ts
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "PDF 处理失败，请重试。";
}

export function download(bytes: Uint8Array, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
```

- [ ] **Step 6: 创建 `src/modes/mode.ts`**

```ts
export type Mode = "merge" | "split" | "reorder" | "image";

export const MODES: readonly Mode[] = ["merge", "split", "reorder", "image"];

export const MODE_LABELS: Record<Mode, string> = {
  merge: "合并",
  split: "拆分 / 提取",
  reorder: "重排 / 删除",
  image: "转图片",
};

export const EXPORT_LABELS: Record<Mode, string> = {
  merge: "导出合并结果",
  split: "导出所选页面",
  reorder: "导出重排结果",
  image: "导出图片",
};
```

- [ ] **Step 7: 创建 `src/exports.ts`**（逻辑与旧外壳 `exportMerge / exportReorder / exportSplit / exportImages` 一致，改为显式传参）

```ts
import { zipSync } from "fflate";
import type { usePluginWorker } from "@repo/plugin-sdk";
import { download } from "./download";
import { buildPageImageName, buildZipEntries, buildZipName } from "./lib/image-output";
import { toReorderSequence, toSplitSelection, type PageRangeParse } from "./lib/page-range";
import { buildOutputName, pdfBaseName, uniqueName } from "./lib/pdf-batch";
import { IMAGE_FORMATS, type ImageFormat } from "./lib/render-options";
import type {
  MergePayload,
  MergeResult,
  ReorderPayload,
  ReorderResult,
  SplitGrouping,
  SplitPayload,
  SplitResult,
} from "./protocol";

export type RunWorker = ReturnType<typeof usePluginWorker>["run"];
export type ParsedRange = Extract<PageRangeParse, { ok: true }>;

export async function exportMerge(run: RunWorker, files: readonly File[]): Promise<void> {
  if (files.length < 2) throw new Error("至少需要两份可用的 PDF 才能合并");
  const buffers = await Promise.all(files.map((file) => file.arrayBuffer()));
  const result = await run<MergePayload, MergeResult>("merge", { files: buffers }, undefined, buffers);
  download(result.bytes, "合并结果.pdf", "application/pdf");
}

export async function exportReorder(run: RunWorker, file: File, range: ParsedRange): Promise<void> {
  const sequence = toReorderSequence(range);
  if (!sequence.ok) throw new Error(sequence.error);
  if (!sequence.order.length) throw new Error("重排后至少要保留一页");
  const fileBytes = await file.arrayBuffer();
  const result = await run<ReorderPayload, ReorderResult>(
    "reorder",
    { fileBytes, order: sequence.order },
    undefined,
    [fileBytes],
  );
  download(result.bytes, buildOutputName(file.name, "重排"), "application/pdf");
}

export async function exportSplit(
  run: RunWorker,
  file: File,
  range: ParsedRange,
  grouping: SplitGrouping,
): Promise<void> {
  const split = toSplitSelection(range);
  const groups = grouping === "single" ? [split.merged] : split.groups;
  const fileBytes = await file.arrayBuffer();
  const result = await run<SplitPayload, SplitResult>(
    "split",
    { fileBytes, groups, grouping },
    undefined,
    [fileBytes],
  );
  if (grouping === "single") {
    download(result.outputs[0].bytes, buildOutputName(file.name, "页面"), "application/pdf");
    return;
  }
  const used = new Set<string>();
  const entries: Record<string, Uint8Array> = {};
  for (const output of result.outputs) {
    const name = uniqueName(`${pdfBaseName(file.name)}-${output.label}.pdf`, used);
    used.add(name);
    entries[name] = output.bytes;
  }
  download(zipSync(entries, { level: 0 }), `${pdfBaseName(file.name)}-拆分.zip`, "application/zip");
}

export type ImageExportOptions = {
  file: File;
  range: ParsedRange;
  dpi: number;
  format: ImageFormat;
  quality: number;
  transparent: boolean;
  onProgress: (done: number, total: number) => void;
};

/** 返回需要展示给用户的提示（有页被降分辨率时），否则 null。 */
export async function exportImages(options: ImageExportOptions): Promise<string | null> {
  const { file, range, dpi, format, quality, transparent, onProgress } = options;
  const pages = toSplitSelection(range).merged;
  if (!pages.length) throw new Error("请至少选择一页");

  // pdfjs 约 1MB，只有真正导图片的用户才需要付这份加载成本。
  const { renderPdfPages } = await import("./lib/render-pages");
  const outputs = await renderPdfPages({
    fileBytes: await file.arrayBuffer(),
    pages,
    dpi,
    format,
    quality,
    transparent,
    onProgress,
  });

  const clamped = outputs.filter((output) => output.clamped).length;
  const notice = clamped
    ? `有 ${clamped} 页超出单页像素上限，已按比例降到 ${dpi} DPI 以下导出。`
    : null;

  const { extension, mime } = IMAGE_FORMATS[format];
  if (outputs.length === 1) {
    download(outputs[0].bytes, buildPageImageName(file.name, outputs[0].page, extension), mime);
    return notice;
  }
  download(
    // 图片本身已压缩，再做 deflate 只是白烧 CPU。
    zipSync(buildZipEntries(file.name, outputs, extension), { level: 0 }),
    buildZipName(file.name),
    "application/zip",
  );
  return notice;
}
```

注意：旧代码 `exportImages` 在导出**之后**才 `setNotice`；新代码把 notice 作为返回值，外壳在 `await` 之后设置，时序一致。旧代码在 `requireTarget` 之后、导出之前校验 DPI；新外壳保持这一顺序（见 Step 13）。

- [ ] **Step 8: 创建 `src/hooks/use-pdf-files.ts`**

```ts
import { useState } from "react";
import { errorMessage } from "../download";
import type { RunWorker } from "../exports";
import { validateFile } from "../lib/pdf-batch";
import type { ProbePayload, ProbeResult } from "../protocol";

export type PdfItem = {
  id: string;
  file: File;
  pageCount: number | null;
  status: "probing" | "ready" | "error";
  error: string | null;
};

export type ReadyPdfItem = PdfItem & { status: "ready"; pageCount: number };

function isReady(item: PdfItem): item is ReadyPdfItem {
  return item.status === "ready" && item.pageCount !== null;
}

export function usePdfFiles(run: RunWorker, onReady: (pageCount: number) => void) {
  const [items, setItems] = useState<PdfItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  const active: ReadyPdfItem | null =
    items.find((item): item is ReadyPdfItem => item.id === activeId && isReady(item)) ??
    items.find(isReady) ??
    null;

  function patch(id: string, values: Partial<PdfItem>): void {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...values } : item)));
  }

  async function probe(item: PdfItem): Promise<void> {
    try {
      const fileBytes = await item.file.arrayBuffer();
      const result = await run<ProbePayload, ProbeResult>("probe", { fileBytes }, undefined, [fileBytes]);
      patch(item.id, { status: "ready", pageCount: result.pageCount });
      setActiveId((id) => id ?? item.id);
      onReady(result.pageCount);
    } catch (error) {
      patch(item.id, { status: "error", error: errorMessage(error) });
    }
  }

  /** 同步返回被跳过文件的提示（无则 null），探测在后台串行进行。 */
  function addFiles(files: FileList | readonly File[] | null): string | null {
    const incoming = files ? Array.from(files) : [];
    const rejected: string[] = [];
    const accepted: PdfItem[] = [];
    for (const file of incoming) {
      const error = validateFile(file);
      if (error) rejected.push(`${file.name}（${error}）`);
      else accepted.push({ id: crypto.randomUUID(), file, pageCount: null, status: "probing", error: null });
    }
    setItems((current) => [...current, ...accepted]);
    void (async () => {
      for (const item of accepted) await probe(item);
    })();
    return rejected.length ? `已跳过：${rejected.join("、")}` : null;
  }

  /** 选中一份就绪文件；返回是否真的发生了选择。 */
  function choose(item: PdfItem): item is ReadyPdfItem {
    if (!isReady(item)) return false;
    setActiveId(item.id);
    return true;
  }

  function move(index: number, offset: number): void {
    setItems((current) => {
      const target = index + offset;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function remove(id: string): void {
    setItems((current) => current.filter((item) => item.id !== id));
  }

  return { items, active, addFiles, choose, move, remove };
}
```

- [ ] **Step 9: 创建 `src/components/ImportZone.tsx`**

```tsx
import { useRef } from "react";

export interface ImportZoneProps {
  onFiles: (files: FileList | null) => void;
}

export function ImportZone({ onFiles }: ImportZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        className="pdf-dropzone"
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          onFiles(event.dataTransfer.files);
        }}
      >
        <b>拖入或选择 PDF</b>
        <span>支持多选，单份最大 100MB</span>
      </button>
      <input
        ref={inputRef}
        hidden
        type="file"
        accept="application/pdf,.pdf"
        multiple
        onChange={(event) => {
          onFiles(event.target.files);
          event.target.value = "";
        }}
      />
    </>
  );
}
```

- [ ] **Step 10: 创建 `src/components/FileList.tsx`**（JSX 与旧外壳 `<ul className="pdf-list">` 段一致）

```tsx
import type { PdfItem } from "../hooks/use-pdf-files";

export interface FileListProps {
  items: readonly PdfItem[];
  activeId: string | null;
  selectable: boolean;
  onChoose: (item: PdfItem) => void;
  onMove: (index: number, offset: number) => void;
  onRemove: (id: string) => void;
}

function describe(item: PdfItem): string {
  if (item.status === "probing") return "读取中…";
  if (item.status === "error") return item.error ?? "";
  return `${item.pageCount} 页 · ${(item.file.size / 1024 / 1024).toFixed(1)} MB`;
}

export function FileList({ items, activeId, selectable, onChoose, onMove, onRemove }: FileListProps) {
  if (items.length === 0) return null;
  return (
    <ul className="pdf-list">
      {items.map((item, index) => (
        <li
          key={item.id}
          className={item.status === "error" ? "error" : activeId === item.id ? "selected" : ""}
        >
          {selectable && (
            <input
              type="radio"
              aria-label={`选择 ${item.file.name}`}
              checked={activeId === item.id}
              disabled={item.status !== "ready"}
              onChange={() => onChoose(item)}
            />
          )}
          <div>
            <b>{item.file.name}</b>
            <span>{describe(item)}</span>
          </div>
          {!selectable && (
            <>
              <button type="button" aria-label="上移" disabled={index === 0} onClick={() => onMove(index, -1)}>
                ↑
              </button>
              <button
                type="button"
                aria-label="下移"
                disabled={index === items.length - 1}
                onClick={() => onMove(index, 1)}
              >
                ↓
              </button>
            </>
          )}
          <button type="button" aria-label={`移除 ${item.file.name}`} onClick={() => onRemove(item.id)}>
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}
```

- [ ] **Step 11: 创建 `src/components/PageGrid.tsx`**（本任务仍是纯页码；T5 换成缩略图）

```tsx
import { useMemo } from "react";

export interface PageGridProps {
  pageCount: number;
  selected: readonly number[];
  showOrder: boolean;
  onToggle: (page: number) => void;
}

export function PageGrid({ pageCount, selected, showOrder, onToggle }: PageGridProps) {
  // 大文档下每格 indexOf 是 O(n²)，预先建表。
  const positions = useMemo(() => new Map(selected.map((page, index) => [page, index])), [selected]);
  return (
    <div className="page-grid" aria-label="页码选择">
      {Array.from({ length: pageCount }, (_, index) => index + 1).map((page) => {
        const position = positions.get(page);
        return (
          <button
            type="button"
            key={page}
            className={position !== undefined ? "active" : ""}
            onClick={() => onToggle(page)}
          >
            {page}
            {showOrder && position !== undefined && <small>{position + 1}</small>}
          </button>
        );
      })}
    </div>
  );
}
```

- [ ] **Step 12: 创建 `src/modes/RangeSelection.tsx` 与 `src/modes/ImageOptions.tsx`**

`src/modes/RangeSelection.tsx`：

```tsx
import { PageGrid } from "../components/PageGrid";
import type { SelectionMode } from "../lib/selection";
import type { SplitGrouping } from "../protocol";

export interface RangeSelectionProps {
  mode: SelectionMode;
  pageCount: number;
  rangeInput: string;
  onRangeInput: (value: string) => void;
  grouping: SplitGrouping;
  onGrouping: (value: SplitGrouping) => void;
  rangeError: string | null;
  selected: readonly number[];
  onToggle: (page: number) => void;
}

export function RangeSelection(props: RangeSelectionProps) {
  const { mode, pageCount, rangeInput, onRangeInput, grouping, onGrouping, rangeError, selected, onToggle } =
    props;
  return (
    <section className="pdf-selection">
      <label>
        页码范围
        <input
          value={rangeInput}
          onChange={(event) => onRangeInput(event.target.value)}
          placeholder="例如：1,5-12,30-"
        />
      </label>
      {mode === "split" && (
        <fieldset>
          <legend>导出方式</legend>
          <label>
            <input type="radio" checked={grouping === "single"} onChange={() => onGrouping("single")} /> 合并为一份
          </label>
          <label>
            <input type="radio" checked={grouping === "per-range"} onChange={() => onGrouping("per-range")} />{" "}
            每个范围一份
          </label>
        </fieldset>
      )}
      {rangeError && (
        <p className="pdf-error" role="alert">
          {rangeError}
        </p>
      )}
      <PageGrid pageCount={pageCount} selected={selected} showOrder={mode === "reorder"} onToggle={onToggle} />
      <p className="pdf-note">
        {mode === "image"
          ? "导出为图片会丢失文字层，结果无法再检索或复制文本。"
          : "复制页面时，书签、大纲等文档级结构可能不会保留。"}
      </p>
    </section>
  );
}
```

`src/modes/ImageOptions.tsx`（JSX 与旧外壳 `pdf-image-options` 段一致）：

```tsx
import {
  DPI_PRESETS,
  IMAGE_FORMATS,
  type DpiParse,
  type ImageFormat,
} from "../lib/render-options";

export interface ImageOptionsProps {
  format: ImageFormat;
  onFormat: (value: ImageFormat) => void;
  dpiInput: string;
  onDpiInput: (value: string) => void;
  dpiParse: DpiParse;
  quality: number;
  onQuality: (value: number) => void;
  transparent: boolean;
  onTransparent: (value: boolean) => void;
}

export function ImageOptions(props: ImageOptionsProps) {
  const { format, onFormat, dpiInput, onDpiInput, dpiParse, quality, onQuality, transparent, onTransparent } =
    props;
  const formatSpec = IMAGE_FORMATS[format];
  return (
    <section className="pdf-image-options">
      <fieldset>
        <legend>输出格式</legend>
        {(Object.keys(IMAGE_FORMATS) as ImageFormat[]).map((value) => (
          <label key={value}>
            <input type="radio" name="image-format" checked={format === value} onChange={() => onFormat(value)} />{" "}
            {IMAGE_FORMATS[value].label}
          </label>
        ))}
      </fieldset>

      <fieldset>
        <legend>分辨率</legend>
        <div className="pdf-dpi-presets">
          {DPI_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className={dpiInput === String(preset) ? "active" : ""}
              onClick={() => onDpiInput(String(preset))}
            >
              {preset} DPI
            </button>
          ))}
        </div>
        <label>
          自定义 DPI
          <input value={dpiInput} inputMode="numeric" onChange={(event) => onDpiInput(event.target.value)} />
        </label>
        {!dpiParse.ok && (
          <p className="pdf-error" role="alert">
            {dpiParse.error}
          </p>
        )}
      </fieldset>

      {formatSpec.supportsQuality && (
        <label className="pdf-quality">
          画质 {Math.round(quality * 100)}%
          <input
            type="range"
            min={0.1}
            max={1}
            step={0.05}
            value={quality}
            onChange={(event) => onQuality(Number(event.target.value))}
          />
        </label>
      )}

      {formatSpec.supportsAlpha ? (
        <label className="pdf-transparent">
          <input type="checkbox" checked={transparent} onChange={(event) => onTransparent(event.target.checked)} />{" "}
          保留透明背景
        </label>
      ) : (
        <p className="pdf-note">JPEG 不支持透明通道，一律输出白底。</p>
      )}
    </section>
  );
}
```

确认 `DpiParse` 已从 `lib/render-options.ts` 导出（该文件第 57 行 `export type DpiParse`）。

- [ ] **Step 13: 重写 `src/PdfToolkitPlugin.tsx` 为外壳**

```tsx
import { useState } from "react";
import { usePluginWorker } from "@repo/plugin-sdk";
import { FileList } from "./components/FileList";
import { ImportZone } from "./components/ImportZone";
import { errorMessage } from "./download";
import { exportImages, exportMerge, exportReorder, exportSplit, type ParsedRange } from "./exports";
import { usePdfFiles, type PdfItem, type ReadyPdfItem } from "./hooks/use-pdf-files";
import { DEFAULT_DPI, DEFAULT_QUALITY, validateDpi, type ImageFormat } from "./lib/render-options";
import { resolveSelection, toggleRangeInput } from "./lib/selection";
import { ImageOptions } from "./modes/ImageOptions";
import { EXPORT_LABELS, MODES, MODE_LABELS, type Mode } from "./modes/mode";
import { RangeSelection } from "./modes/RangeSelection";
import type { SplitGrouping } from "./protocol";

type Progress = { done: number; total: number };

export function PdfToolkitPlugin() {
  const [mode, setMode] = useState<Mode>("merge");
  const [rangeInput, setRangeInput] = useState("");
  const [grouping, setGrouping] = useState<SplitGrouping>("single");
  const [format, setFormat] = useState<ImageFormat>("png");
  const [dpiInput, setDpiInput] = useState(String(DEFAULT_DPI));
  const [quality, setQuality] = useState(DEFAULT_QUALITY);
  const [transparent, setTransparent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [opError, setOpError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { run } = usePluginWorker(
    () => new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }),
  );
  const files = usePdfFiles(run, (pageCount) => setRangeInput((value) => value || `1-${pageCount}`));
  const { active } = files;

  const selectionMode = mode === "merge" ? "split" : mode;
  const selection = active ? resolveSelection(selectionMode, rangeInput, active.pageCount) : null;
  const dpiParse = validateDpi(dpiInput);

  function chooseFile(item: PdfItem): void {
    if (!files.choose(item)) return;
    setRangeInput(`1-${item.pageCount}`);
    setOpError(null);
  }

  function requireTarget(): { target: ReadyPdfItem; range: ParsedRange } {
    if (!active) throw new Error("请先选择一份可用的 PDF");
    if (!selection?.parsed.ok) throw new Error(selection?.rangeError ?? "请输入页码范围");
    return { target: active, range: selection.parsed };
  }

  async function exportCurrent(): Promise<void> {
    if (mode === "merge") {
      await exportMerge(
        run,
        files.items.filter((item) => item.status === "ready").map((item) => item.file),
      );
      return;
    }
    const { target, range } = requireTarget();
    if (mode === "reorder") await exportReorder(run, target.file, range);
    else if (mode === "split") await exportSplit(run, target.file, range, grouping);
    else {
      if (!dpiParse.ok) throw new Error(dpiParse.error);
      const message = await exportImages({
        file: target.file,
        range,
        dpi: dpiParse.dpi,
        format,
        quality,
        transparent,
        onProgress: (done, total) => setProgress({ done, total }),
      });
      setNotice(message);
    }
  }

  async function runExport(): Promise<void> {
    setOpError(null);
    setNotice(null);
    setProgress(null);
    setBusy(true);
    try {
      await exportCurrent();
    } catch (error) {
      setOpError(errorMessage(error));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <div className="app-shell tool-page pdf-tool">
      <header className="pdf-hero">
        <p>LOCAL-FIRST DOCUMENT TOOL</p>
        <h1>PDF 合并、拆分、重排与转图片</h1>
        <span>所有文件只在浏览器本地处理，不上传、不联网。</span>
      </header>
      <main className="pdf-workspace">
        <nav className="pdf-tabs" aria-label="处理模式">
          {MODES.map((value) => (
            <button
              key={value}
              className={mode === value ? "active" : ""}
              type="button"
              onClick={() => {
                setMode(value);
                setOpError(null);
                setNotice(null);
              }}
            >
              {MODE_LABELS[value]}
            </button>
          ))}
        </nav>

        <ImportZone onFiles={(list) => setOpError(files.addFiles(list))} />

        <FileList
          items={files.items}
          activeId={active?.id ?? null}
          selectable={mode !== "merge"}
          onChoose={chooseFile}
          onMove={files.move}
          onRemove={files.remove}
        />

        {mode !== "merge" && active && selection && (
          <RangeSelection
            mode={selectionMode}
            pageCount={active.pageCount}
            rangeInput={rangeInput}
            onRangeInput={setRangeInput}
            grouping={grouping}
            onGrouping={setGrouping}
            rangeError={selection.rangeError}
            selected={selection.selected}
            onToggle={(page) =>
              setRangeInput(toggleRangeInput(selectionMode, selection.selected, page, selection.rangeError !== null))
            }
          />
        )}

        {mode === "image" && active && (
          <ImageOptions
            format={format}
            onFormat={setFormat}
            dpiInput={dpiInput}
            onDpiInput={setDpiInput}
            dpiParse={dpiParse}
            quality={quality}
            onQuality={setQuality}
            transparent={transparent}
            onTransparent={setTransparent}
          />
        )}

        <div className="pdf-actionbar">
          <button type="button" disabled={busy || (mode === "image" && !dpiParse.ok)} onClick={() => void runExport()}>
            {busy
              ? progress
                ? `正在渲染 ${progress.done} / ${progress.total} 页`
                : "处理中…"
              : EXPORT_LABELS[mode]}
          </button>
          {opError && (
            <p className="pdf-error" role="alert">
              {opError}
            </p>
          )}
          {notice && (
            <p className="pdf-note" role="status">
              {notice}
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
```

两处与旧代码的细微差别，均为有意且行为等价：

1. 旧 `addFiles` 在拖入**任何**文件（含全部合法）时都会 `setOpError(null)` 清空旧错误；新代码 `setOpError(files.addFiles(list))` 同样在无跳过文件时写入 `null`。
2. 旧 `requireTarget` 在范围非法时抛 `rangeError`；reorder 模式下「解析成功但有重复页」时旧代码不抛、由 `exportReorder` 抛同一文案。新代码 `selection.parsed.ok` 为真时同样放行，由 `exportReorder` 抛出，结果一致。

- [ ] **Step 14: 跑护栏测试与全部插件测试**

Run: `bun run test plugins/pdf-toolkit`
Expected: 全部通过（含 T1 的 5 条护栏、`selection.test.ts` 8 条、既有 lib 测试）。

- [ ] **Step 15: 类型检查与行数检查**

Run: `bun --filter @repo/plugin-pdf-toolkit typecheck && wc -l plugins/pdf-toolkit/src/**/*.tsx plugins/pdf-toolkit/src/*.tsx`
Expected: 无类型错误；每个文件 ≤ 400 行，`PdfToolkitPlugin.tsx` ≤ 300 行。

- [ ] **Step 16: 提交**

```bash
git add plugins/pdf-toolkit/src
git commit -m "refactor: split pdf-toolkit shell into modes, components and hooks"
```

---

## Task 3: 提取 pdf.js 共享层

**Files:**
- Create: `src/lib/pdfjs-shared.ts`
- Modify: `src/lib/render-pages.ts`

**Interfaces:**
- Produces:
  - `toRenderError(error: unknown): Error`
  - `type CanvasEncoding = { ok: true; blob: Blob } | { ok: false; reason: "failed" | "unsupported" }`
  - `encodeCanvas(canvas: HTMLCanvasElement, mime: string, quality: number | undefined): Promise<CanvasEncoding>`
  - `yieldToEventLoop(): Promise<void>`
  - 副作用：模块加载即设置 `GlobalWorkerOptions.workerSrc`

本任务无新的单测（canvas 编码在 happy-dom 中不可用，`render-pages.ts` 此前也无单测）；靠 typecheck + 构建 + T9 浏览器验证。

- [ ] **Step 1: 创建 `src/lib/pdfjs-shared.ts`**

```ts
import { GlobalWorkerOptions, InvalidPDFException, PasswordException } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { ENCRYPTED_ERROR, INVALID_ERROR } from "./pdf-load";

/**
 * @file pdf.js 主线程侧的共享设施：worker 地址、错误归一、canvas 编码。
 * `render-pages.ts`（导出图片）与 `thumbnail-renderer.ts`（缩略图）共用。
 * 依赖 DOM canvas，只能在主线程使用——原因见 `render-pages.ts` 文件头。
 */

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export function toRenderError(error: unknown): Error {
  if (error instanceof PasswordException) return new Error(ENCRYPTED_ERROR, { cause: error });
  if (error instanceof InvalidPDFException) return new Error(INVALID_ERROR, { cause: error });
  if (error instanceof Error) return error;
  return new Error("PDF 渲染失败，请重试。");
}

export type CanvasEncoding = { ok: true; blob: Blob } | { ok: false; reason: "failed" | "unsupported" };

export async function encodeCanvas(
  canvas: HTMLCanvasElement,
  mime: string,
  quality: number | undefined,
): Promise<CanvasEncoding> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, mime, quality);
  });
  if (!blob) return { ok: false, reason: "failed" };
  // 编码器不认识 mime 时浏览器会静默回落到 PNG，导致扩展名与内容不符。
  if (blob.type && blob.type !== mime) return { ok: false, reason: "unsupported" };
  return { ok: true, blob };
}

/** 让出一帧，避免连续多页把主线程占满导致界面无响应。 */
export function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
```

- [ ] **Step 2: 修改 `src/lib/render-pages.ts`**

1. 删除 import 中的 `GlobalWorkerOptions`、`InvalidPDFException`、`PasswordException`、`pdfWorkerUrl`，以及 `ENCRYPTED_ERROR, INVALID_ERROR` 的 import；pdfjs-dist 只保留 `getDocument`。
2. 删除 `GlobalWorkerOptions.workerSrc = pdfWorkerUrl;` 这一行。
3. 删除本文件内的 `toRenderError`、`canvasToBytes`、`yieldToEventLoop` 三个函数。
4. 新增 import 并加一个本地适配函数，保证文案不变：

```ts
import { encodeCanvas, toRenderError, yieldToEventLoop } from "./pdfjs-shared";

async function canvasToBytes(
  canvas: HTMLCanvasElement,
  mime: string,
  quality: number | undefined,
): Promise<Uint8Array> {
  const encoded = await encodeCanvas(canvas, mime, quality);
  if (!encoded.ok) {
    throw new Error(
      encoded.reason === "failed"
        ? "图片编码失败，请换一种输出格式重试。"
        : "当前浏览器不支持该输出格式，请改用 PNG 或 JPEG。",
    );
  }
  return new Uint8Array(await encoded.blob.arrayBuffer());
}
```

`renderPdfPages` 函数体不做任何修改。文件头 `@file` 注释保留。

- [ ] **Step 3: 验证**

Run: `bun --filter @repo/plugin-pdf-toolkit typecheck && bun run test plugins/pdf-toolkit && bun studio:build`
Expected: 全部通过；构建输出出现 `pdfjs-shared-*.js`（约 860 KB，pdf.js 本体）与变小的 `render-pages-*.js`。`grep -c GlobalWorkerOptions apps/studio/dist/_studio/assets/index-*.js apps/studio/dist/_studio/assets/pdf-toolkit-*.js` 每个文件均为 `0`。

- [ ] **Step 4: 提交**

```bash
git add plugins/pdf-toolkit/src/lib
git commit -m "refactor: extract shared pdf.js helpers from render-pages"
```

---

## Task 4: 缩略图调度队列

**Files:**
- Create: `src/lib/thumbnail-queue.ts`
- Test: `src/lib/thumbnail-queue.test.ts`

**Interfaces:**
- Produces:
  - `type ThumbnailPriority = "visible" | "nearby"`
  - `interface ThumbnailQueue { request(page: number, priority: ThumbnailPriority): void; demote(page: number): void; cancelAll(): void; readonly running: number | null }`
  - `type ThumbnailQueueOptions<T> = { render: (page: number, signal: AbortSignal) => Promise<T>; onDone: (page: number, result: T) => void; onError: (page: number, error: unknown) => void; yieldBetween?: () => Promise<void> }`
  - `createThumbnailQueue<T>(options: ThumbnailQueueOptions<T>): ThumbnailQueue`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it, vi } from "vitest";
import { createThumbnailQueue } from "./thumbnail-queue";

type Deferred = { resolve: (value: string) => void; reject: (error: unknown) => void; signal: AbortSignal };

function harness() {
  const calls: number[] = [];
  const pending = new Map<number, Deferred>();
  const onDone = vi.fn();
  const onError = vi.fn();
  const queue = createThumbnailQueue<string>({
    render: (page, signal) =>
      new Promise<string>((resolve, reject) => {
        calls.push(page);
        pending.set(page, { resolve, reject, signal });
      }),
    onDone,
    onError,
    yieldBetween: () => Promise.resolve(),
  });
  const settle = async () => {
    // render → renderOne → pump → yieldBetween 之间隔着多层 await，多冲几轮微任务。
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  };
  return { queue, calls, pending, onDone, onError, settle };
}

describe("createThumbnailQueue", () => {
  it("renders one page at a time", async () => {
    const h = harness();
    h.queue.request(1, "visible");
    h.queue.request(2, "visible");
    await h.settle();
    expect(h.calls).toEqual([1]);
    expect(h.queue.running).toBe(1);
    h.pending.get(1)?.resolve("one");
    await h.settle();
    expect(h.onDone).toHaveBeenCalledWith(1, "one");
    expect(h.calls).toEqual([1, 2]);
  });

  it("prefers visible pages, then lower page numbers", async () => {
    const h = harness();
    h.queue.request(1, "visible");
    await h.settle();
    h.queue.request(9, "nearby");
    h.queue.request(7, "visible");
    h.queue.request(5, "visible");
    h.pending.get(1)?.resolve("x");
    await h.settle();
    h.pending.get(5)?.resolve("x");
    await h.settle();
    h.pending.get(7)?.resolve("x");
    await h.settle();
    expect(h.calls).toEqual([1, 5, 7, 9]);
  });

  it("does not render a page twice", async () => {
    const h = harness();
    h.queue.request(1, "visible");
    h.queue.request(1, "visible");
    await h.settle();
    h.pending.get(1)?.resolve("x");
    await h.settle();
    h.queue.request(1, "visible");
    await h.settle();
    expect(h.calls).toEqual([1]);
  });

  it("drops a waiting nearby page on demote and lowers a visible one", async () => {
    const h = harness();
    h.queue.request(1, "visible");
    await h.settle();
    h.queue.request(2, "nearby");
    h.queue.request(3, "visible");
    h.queue.request(4, "visible");
    h.queue.demote(2);
    h.queue.demote(3);
    h.pending.get(1)?.resolve("x");
    await h.settle();
    h.pending.get(4)?.resolve("x");
    await h.settle();
    expect(h.calls).toEqual([1, 4, 3]);
  });

  it("aborts the running render and suppresses its callbacks on cancelAll", async () => {
    const h = harness();
    h.queue.request(1, "visible");
    h.queue.request(2, "visible");
    await h.settle();
    h.queue.cancelAll();
    expect(h.pending.get(1)?.signal.aborted).toBe(true);
    h.pending.get(1)?.resolve("late");
    await h.settle();
    expect(h.onDone).not.toHaveBeenCalled();
    expect(h.calls).toEqual([1]);
  });

  it("accepts new work after cancelAll, including previously finished pages", async () => {
    const h = harness();
    h.queue.request(1, "visible");
    await h.settle();
    h.pending.get(1)?.resolve("old");
    await h.settle();
    h.queue.cancelAll();
    h.queue.request(1, "visible");
    await h.settle();
    expect(h.calls).toEqual([1, 1]);
  });

  it("reports errors and continues with the next page", async () => {
    const h = harness();
    h.queue.request(1, "visible");
    h.queue.request(2, "visible");
    await h.settle();
    const failure = new Error("boom");
    h.pending.get(1)?.reject(failure);
    await h.settle();
    expect(h.onError).toHaveBeenCalledWith(1, failure);
    expect(h.calls).toEqual([1, 2]);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `bun run test plugins/pdf-toolkit/src/lib/thumbnail-queue.test.ts`
Expected: FAIL，无法解析 `./thumbnail-queue`。

- [ ] **Step 3: 实现**

```ts
export type ThumbnailPriority = "visible" | "nearby";

export interface ThumbnailQueue {
  /** 已完成或正在渲染的页忽略；已在队列中的页更新优先级。 */
  request(page: number, priority: ThumbnailPriority): void;
  /** 离开视口：visible → nearby；已是 nearby 且未开始的出队。 */
  demote(page: number): void;
  /** 清空队列与完成记录，中止正在进行的渲染，其结果不再回调。 */
  cancelAll(): void;
  readonly running: number | null;
}

export type ThumbnailQueueOptions<T> = {
  render: (page: number, signal: AbortSignal) => Promise<T>;
  onDone: (page: number, result: T) => void;
  onError: (page: number, error: unknown) => void;
  yieldBetween?: () => Promise<void>;
};

const defaultYield = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export function createThumbnailQueue<T>(options: ThumbnailQueueOptions<T>): ThumbnailQueue {
  const yieldBetween = options.yieldBetween ?? defaultYield;
  const waiting = new Map<number, ThumbnailPriority>();
  const finished = new Set<number>();
  let running: number | null = null;
  let controller: AbortController | null = null;
  let pumping = false;

  function pickNext(): number | null {
    let best: number | null = null;
    let bestPriority: ThumbnailPriority = "nearby";
    for (const [page, priority] of waiting) {
      const outranks =
        best === null ||
        (priority === "visible" && bestPriority === "nearby") ||
        (priority === bestPriority && page < best);
      if (outranks) {
        best = page;
        bestPriority = priority;
      }
    }
    return best;
  }

  async function renderOne(page: number): Promise<void> {
    const current = new AbortController();
    controller = current;
    running = page;
    try {
      const result = await options.render(page, current.signal);
      if (!current.signal.aborted) {
        finished.add(page);
        options.onDone(page, result);
      }
    } catch (error) {
      if (!current.signal.aborted) options.onError(page, error);
    } finally {
      if (controller === current) {
        controller = null;
        running = null;
      }
    }
  }

  async function pump(): Promise<void> {
    if (pumping) return;
    pumping = true;
    try {
      for (let page = pickNext(); page !== null; page = pickNext()) {
        waiting.delete(page);
        await renderOne(page);
        await yieldBetween();
      }
    } finally {
      pumping = false;
    }
  }

  return {
    request(page, priority) {
      if (finished.has(page) || running === page) return;
      waiting.set(page, priority);
      void pump();
    },
    demote(page) {
      const priority = waiting.get(page);
      if (priority === "visible") waiting.set(page, "nearby");
      else if (priority === "nearby") waiting.delete(page);
    },
    cancelAll() {
      waiting.clear();
      finished.clear();
      controller?.abort();
      controller = null;
      running = null;
    },
    get running() {
      return running;
    },
  };
}
```

说明：`cancelAll` 后 `pump` 循环仍在等待被中止的那次 `render` 返回；返回后 `pickNext()` 会取到取消之后新 `request` 的页继续处理，因此不需要额外的「代数」计数。`finally` 中的 `controller === current` 判断防止旧渲染收尾时清掉新渲染的状态。

- [ ] **Step 4: 运行确认通过**

Run: `bun run test plugins/pdf-toolkit/src/lib/thumbnail-queue.test.ts`
Expected: 7 passed。

- [ ] **Step 5: 提交**

```bash
git add plugins/pdf-toolkit/src/lib/thumbnail-queue.ts plugins/pdf-toolkit/src/lib/thumbnail-queue.test.ts
git commit -m "feat: add serial priority queue for pdf thumbnails"
```

---

## Task 5: 缩略图接入四个既有模式

**Files:**
- Create: `src/lib/thumbnail-size.ts`、`src/lib/thumbnail-renderer.ts`、`src/hooks/use-page-thumbnails.ts`、`src/components/PageThumb.tsx`
- Test: `src/lib/thumbnail-size.test.ts`、`src/components/PageGrid.test.tsx`
- Modify: `src/components/PageGrid.tsx`、`src/modes/RangeSelection.tsx`、`src/PdfToolkitPlugin.tsx`、`src/PdfToolkitPlugin.test.tsx`、`src/styles.css`

**Interfaces:**
- Consumes: T3 `toRenderError`、`encodeCanvas`；T4 `createThumbnailQueue`、`ThumbnailQueue`。
- Produces:
  - `THUMBNAIL_LONG_SIDE = 240`、`thumbnailScale(width, height, devicePixelRatio): number`
  - `type ThumbnailResult = { blob: Blob; width: number; height: number }`、`type OpenedPdf = { document: PDFDocumentProxy; destroy: () => Promise<void> }`
  - `openPdfForThumbnails(file: File): Promise<OpenedPdf>`、`renderThumbnail(pdf: PDFDocumentProxy, pageNumber: number, signal: AbortSignal): Promise<ThumbnailResult>`
  - `type ThumbnailState = { status: "ready"; url: string; width: number; height: number } | { status: "error" }`
  - `type PageThumbnails = { thumbnails: ReadonlyMap<number, ThumbnailState>; unavailable: boolean; observe: (element: HTMLElement | null) => void | (() => void) }`
  - `usePageThumbnails(file: File | null): PageThumbnails`
  - `EMPTY_THUMBNAILS: PageThumbnails`（测试与无文件时使用）
  - `PageThumb` props `{ state: ThumbnailState | undefined; rotation: Quarter; blank?: boolean }`，`Quarter` 此时先从 `lib/thumbnail-size.ts` 导出（T6 移入 `protocol.ts` 并改为从那里 re-export）
  - `PageGrid` 新增 prop `thumbnails: PageThumbnails`

- [ ] **Step 1: 失败测试 `src/lib/thumbnail-size.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { THUMBNAIL_LONG_SIDE, thumbnailScale } from "./thumbnail-size";

describe("thumbnailScale", () => {
  it("fits the long side to 240 CSS px at 1x", () => {
    expect(thumbnailScale(612, 792, 1) * 792).toBeCloseTo(THUMBNAIL_LONG_SIDE);
    expect(thumbnailScale(792, 612, 1) * 792).toBeCloseTo(THUMBNAIL_LONG_SIDE);
  });
  it("doubles for retina and caps at 2x", () => {
    expect(thumbnailScale(600, 600, 2) * 600).toBeCloseTo(480);
    expect(thumbnailScale(600, 600, 3) * 600).toBeCloseTo(480);
  });
  it("never goes below 1x", () => {
    expect(thumbnailScale(600, 600, 0.5) * 600).toBeCloseTo(240);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `bun run test plugins/pdf-toolkit/src/lib/thumbnail-size.test.ts`
Expected: FAIL，无法解析模块。

- [ ] **Step 3: 实现 `src/lib/thumbnail-size.ts`**

```ts
export type Quarter = 0 | 90 | 180 | 270;

export const THUMBNAIL_LONG_SIDE = 240;
const MAX_THUMBNAIL_DPR = 2;
/** 未渲染前骨架框使用的宽高比（A4 竖版，宽 / 高）。 */
export const PLACEHOLDER_ASPECT = 1 / Math.SQRT2;

export function thumbnailScale(width: number, height: number, devicePixelRatio: number): number {
  const dpr = Math.min(Math.max(devicePixelRatio, 1), MAX_THUMBNAIL_DPR);
  return (THUMBNAIL_LONG_SIDE * dpr) / Math.max(width, height);
}
```

- [ ] **Step 4: 运行确认通过**

Run: `bun run test plugins/pdf-toolkit/src/lib/thumbnail-size.test.ts`
Expected: 3 passed。

- [ ] **Step 5: 创建 `src/lib/thumbnail-renderer.ts`**

```ts
import { getDocument, type PDFDocumentProxy } from "pdfjs-dist";
import { PDFJS_ASSETS } from "../config";
import { encodeCanvas, toRenderError } from "./pdfjs-shared";
import { thumbnailScale } from "./thumbnail-size";

/**
 * @file 页面缩略图光栅化。与 `render-pages.ts` 相同，必须在主线程运行（理由见其文件头）。
 * 区别：缩略图需要对同一文件反复取页，所以文档由调用方长期持有，而不是每次渲染后销毁。
 */

const THUMBNAIL_QUALITY = 0.7;
const THUMBNAIL_MIMES = ["image/webp", "image/jpeg"] as const;

export type ThumbnailResult = { blob: Blob; width: number; height: number };
export type OpenedPdf = { document: PDFDocumentProxy; destroy: () => Promise<void> };

export async function openPdfForThumbnails(file: File): Promise<OpenedPdf> {
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapPacked: true,
    ...PDFJS_ASSETS,
  });
  try {
    const document = await task.promise;
    return { document, destroy: () => task.destroy() };
  } catch (error) {
    await task.destroy();
    throw toRenderError(error);
  }
}

export async function renderThumbnail(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  signal: AbortSignal,
): Promise<ThumbnailResult> {
  const page = await pdf.getPage(pageNumber);
  const canvas = document.createElement("canvas");
  try {
    signal.throwIfAborted();
    const base = page.getViewport({ scale: 1 });
    // 不传 rotation：pdf.js 默认应用页面自身 /Rotate，编辑中的额外旋转由 CSS 叠加。
    const viewport = page.getViewport({
      scale: thumbnailScale(base.width, base.height, window.devicePixelRatio),
    });
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));

    const task = page.render({ canvas, viewport, background: "#ffffff" });
    const cancel = () => task.cancel();
    signal.addEventListener("abort", cancel, { once: true });
    try {
      await task.promise;
    } finally {
      signal.removeEventListener("abort", cancel);
    }
    signal.throwIfAborted();

    for (const mime of THUMBNAIL_MIMES) {
      const encoded = await encodeCanvas(canvas, mime, THUMBNAIL_QUALITY);
      if (encoded.ok) return { blob: encoded.blob, width: canvas.width, height: canvas.height };
    }
    throw new Error("缩略图编码失败");
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    page.cleanup();
  }
}
```

- [ ] **Step 6: 创建 `src/hooks/use-page-thumbnails.ts`**

```ts
import { useCallback, useEffect, useRef, useState } from "react";
import { createThumbnailQueue, type ThumbnailQueue } from "../lib/thumbnail-queue";
import type { OpenedPdf, ThumbnailResult } from "../lib/thumbnail-renderer";

export type ThumbnailState =
  | { status: "ready"; url: string; width: number; height: number }
  | { status: "error" };

export type PageThumbnails = {
  thumbnails: ReadonlyMap<number, ThumbnailState>;
  /** pdf.js 无法打开该文档（pdf-lib 却能探测）时为 true，网格回退为纯页码。 */
  unavailable: boolean;
  /** 作为 ref 挂到带 `data-page` 的元素上。 */
  observe: (element: HTMLElement | null) => void | (() => void);
};

export const EMPTY_THUMBNAILS: PageThumbnails = {
  thumbnails: new Map(),
  unavailable: false,
  observe: () => undefined,
};

/** 视口上下各预取一屏。 */
const ROOT_MARGIN = "100% 0px";

function pageOf(element: Element): number {
  return Number((element as HTMLElement).dataset.page);
}

export function usePageThumbnails(file: File | null): PageThumbnails {
  const [thumbnails, setThumbnails] = useState<ReadonlyMap<number, ThumbnailState>>(() => new Map());
  const [unavailable, setUnavailable] = useState(false);
  const queueRef = useRef<ThumbnailQueue | null>(null);
  const pageCountRef = useRef(0);
  // 当前处于视口内的页。文件切换时元素不会重新触发 IntersectionObserver，必须靠它补发请求。
  const visibleRef = useRef(new Set<number>());
  const observerRef = useRef<IntersectionObserver | null>(null);

  function request(page: number): void {
    if (page >= 1 && page <= pageCountRef.current) queueRef.current?.request(page, "visible");
  }

  // ref 回调先于 effect 执行，observer 只能惰性创建。
  function getObserver(): IntersectionObserver | null {
    if (observerRef.current || typeof IntersectionObserver === "undefined") return observerRef.current;
    observerRef.current = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const page = pageOf(entry.target);
          if (!Number.isInteger(page)) continue;
          if (entry.isIntersecting) {
            visibleRef.current.add(page);
            request(page);
          } else {
            visibleRef.current.delete(page);
            queueRef.current?.demote(page);
          }
        }
      },
      { rootMargin: ROOT_MARGIN },
    );
    return observerRef.current;
  }

  useEffect(() => () => observerRef.current?.disconnect(), []);

  useEffect(() => {
    setThumbnails(new Map());
    setUnavailable(false);
    if (!file) return;

    let disposed = false;
    let opened: OpenedPdf | null = null;
    const urls: string[] = [];

    void (async () => {
      try {
        // pdf.js 只在真正需要缩略图时加载（spec PERF-005）。
        const { openPdfForThumbnails, renderThumbnail } = await import("../lib/thumbnail-renderer");
        const pdf = await openPdfForThumbnails(file);
        if (disposed) {
          await pdf.destroy();
          return;
        }
        opened = pdf;
        pageCountRef.current = pdf.document.numPages;
        queueRef.current = createThumbnailQueue<ThumbnailResult>({
          render: (page, signal) => renderThumbnail(pdf.document, page, signal),
          onDone: (page, result) => {
            const url = URL.createObjectURL(result.blob);
            urls.push(url);
            setThumbnails((current) =>
              new Map(current).set(page, { status: "ready", url, width: result.width, height: result.height }),
            );
          },
          onError: (page) => setThumbnails((current) => new Map(current).set(page, { status: "error" })),
        });
        for (const page of visibleRef.current) request(page);
      } catch {
        // 打开失败不是致命错误：网格退回纯页码，导出走 pdf-lib 不受影响。
        if (!disposed) setUnavailable(true);
      }
    })();

    return () => {
      disposed = true;
      queueRef.current?.cancelAll();
      queueRef.current = null;
      pageCountRef.current = 0;
      for (const url of urls) URL.revokeObjectURL(url);
      void opened?.destroy();
    };
  }, [file]);

  const observe = useCallback((element: HTMLElement | null) => {
    const observer = getObserver();
    if (!element || !observer) return;
    observer.observe(element);
    return () => {
      observer.unobserve(element);
      visibleRef.current.delete(pageOf(element));
    };
    // getObserver 只读 ref，无需作为依赖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { thumbnails, unavailable, observe };
}
```

- [ ] **Step 7: 创建 `src/components/PageThumb.tsx`**

```tsx
import type { ThumbnailState } from "../hooks/use-page-thumbnails";
import { PLACEHOLDER_ASPECT, type Quarter } from "../lib/thumbnail-size";

export interface PageThumbProps {
  state: ThumbnailState | undefined;
  rotation: Quarter;
  blank?: boolean;
}

export function PageThumb({ state, rotation, blank = false }: PageThumbProps) {
  const aspect = state?.status === "ready" ? state.width / state.height : PLACEHOLDER_ASPECT;
  const turned = rotation === 90 || rotation === 270;
  // 旋转 90/270 时外框交换宽高比；图片未旋转前的尺寸按比例反推，旋转后恰好铺满外框。
  const frameAspect = turned ? 1 / aspect : aspect;
  const imageSize = turned
    ? { width: `${aspect * 100}%`, height: `${(1 / aspect) * 100}%` }
    : { width: "100%", height: "100%" };

  return (
    <span className="page-thumb" data-rotation={rotation} style={{ aspectRatio: String(frameAspect) }}>
      {blank ? (
        <span className="page-thumb-label">空白页</span>
      ) : state?.status === "ready" ? (
        <img src={state.url} alt="" style={{ ...imageSize, transform: `translate(-50%, -50%) rotate(${rotation}deg)` }} />
      ) : state?.status === "error" ? (
        <span className="page-thumb-label">预览失败</span>
      ) : (
        <span className="page-thumb-skeleton" aria-hidden="true" />
      )}
    </span>
  );
}
```

- [ ] **Step 8: 失败测试 `src/components/PageGrid.test.tsx`**

```tsx
// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PageThumbnails, ThumbnailState } from "../hooks/use-page-thumbnails";
import { PageGrid } from "./PageGrid";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

function mount(thumbnails: PageThumbnails, onToggle = vi.fn()): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root?.render(
      <PageGrid pageCount={3} selected={[2]} showOrder onToggle={onToggle} thumbnails={thumbnails} />,
    ),
  );
  return container;
}

function thumbs(entries: [number, ThumbnailState][], observe = vi.fn()): PageThumbnails {
  return { thumbnails: new Map(entries), unavailable: false, observe };
}

describe("PageGrid", () => {
  it("shows an image, an error label and a skeleton per state", () => {
    const host = mount(
      thumbs([
        [1, { status: "ready", url: "blob:one", width: 100, height: 141 }],
        [2, { status: "error" }],
      ]),
    );
    const cells = host.querySelectorAll(".page-grid button");
    expect(cells[0].querySelector("img")?.getAttribute("src")).toBe("blob:one");
    expect(cells[1].textContent).toContain("预览失败");
    expect(cells[2].querySelector(".page-thumb-skeleton")).not.toBeNull();
  });

  it("labels pages, marks selection and order", () => {
    const host = mount(thumbs([]));
    const cells = host.querySelectorAll<HTMLButtonElement>(".page-grid button");
    expect(cells[1].getAttribute("aria-label")).toBe("第 2 页");
    expect(cells[1].getAttribute("aria-pressed")).toBe("true");
    expect(cells[1].querySelector("small")?.textContent).toBe("1");
    expect(cells[0].getAttribute("aria-pressed")).toBe("false");
  });

  it("registers each cell with the observer and forwards clicks", () => {
    const observe = vi.fn();
    const onToggle = vi.fn();
    const host = mount(thumbs([], observe), onToggle);
    expect(observe).toHaveBeenCalledTimes(3);
    act(() => host.querySelectorAll<HTMLButtonElement>(".page-grid button")[2].click());
    expect(onToggle).toHaveBeenCalledWith(3);
  });
});
```

- [ ] **Step 9: 运行确认失败**

Run: `bun run test plugins/pdf-toolkit/src/components/PageGrid.test.tsx`
Expected: FAIL（`PageGrid` 尚无 `thumbnails` prop，找不到 img / aria-label）。

- [ ] **Step 10: 重写 `src/components/PageGrid.tsx`**

```tsx
import { memo, useCallback, useMemo, useRef } from "react";
import type { PageThumbnails, ThumbnailState } from "../hooks/use-page-thumbnails";
import { PageThumb } from "./PageThumb";

export interface PageGridProps {
  pageCount: number;
  selected: readonly number[];
  showOrder: boolean;
  onToggle: (page: number) => void;
  thumbnails: PageThumbnails;
}

interface PageCellProps {
  page: number;
  position: number | undefined;
  showOrder: boolean;
  state: ThumbnailState | undefined;
  observe: PageThumbnails["observe"];
  onToggle: (page: number) => void;
}

// 每完成一张缩略图整个网格都会重渲染，单元格必须 memo，否则千页文档会反复 diff 全部按钮。
const PageCell = memo(function PageCell({ page, position, showOrder, state, observe, onToggle }: PageCellProps) {
  const selected = position !== undefined;
  return (
    <button
      type="button"
      data-page={page}
      ref={observe}
      className={selected ? "active" : ""}
      aria-label={`第 ${page} 页`}
      aria-pressed={selected}
      onClick={() => onToggle(page)}
    >
      <PageThumb state={state} rotation={0} />
      <span className="page-number">{page}</span>
      {showOrder && selected && <small>{position + 1}</small>}
    </button>
  );
});

export function PageGrid({ pageCount, selected, showOrder, onToggle, thumbnails }: PageGridProps) {
  const positions = useMemo(() => new Map(selected.map((page, index) => [page, index])), [selected]);
  // onToggle 每次外壳渲染都是新函数；经 ref 转成稳定引用，PageCell 的 memo 才有效。
  const toggleRef = useRef(onToggle);
  toggleRef.current = onToggle;
  const stableToggle = useCallback((page: number) => toggleRef.current(page), []);

  return (
    <div className="page-grid" aria-label="页码选择">
      {Array.from({ length: pageCount }, (_, index) => index + 1).map((page) => (
        <PageCell
          key={page}
          page={page}
          position={positions.get(page)}
          showOrder={showOrder}
          state={thumbnails.thumbnails.get(page)}
          observe={thumbnails.observe}
          onToggle={stableToggle}
        />
      ))}
    </div>
  );
}
```

- [ ] **Step 11: 运行确认通过**

Run: `bun run test plugins/pdf-toolkit/src/components/PageGrid.test.tsx`
Expected: 3 passed。

- [ ] **Step 12: 接线 `RangeSelection` 与外壳**

`src/modes/RangeSelection.tsx`：
- import `type PageThumbnails` from `"../hooks/use-page-thumbnails"`；
- props 接口新增 `thumbnails: PageThumbnails;` 并在解构中加入 `thumbnails`；
- `<PageGrid ... />` 增加 `thumbnails={thumbnails}`；
- 在 `rangeError` 段之后、`<PageGrid>` 之前插入：

```tsx
      {thumbnails.unavailable && <p className="pdf-note">无法生成预览，仍可按页码操作。</p>}
```

`src/PdfToolkitPlugin.tsx`：
- 新增 import：`import { useRef, useState } from "react";`（替换原 `useState` import）、`import { usePageThumbnails } from "./hooks/use-page-thumbnails";`
- 在 `const { active } = files;` 之后加入：

```tsx
  // 用户第一次进入需要缩略图的模式后才打开 pdf.js，此后切回「合并」也保持，避免反复重建。
  const wantsThumbnails = useRef(false);
  if (mode !== "merge") wantsThumbnails.current = true;
  const thumbnails = usePageThumbnails(wantsThumbnails.current ? (active?.file ?? null) : null);
```

- `<RangeSelection ... />` 增加 `thumbnails={thumbnails}`。

`src/PdfToolkitPlugin.test.tsx`：在 `vi.mock("@repo/plugin-sdk", ...)` 之后加入，避免 happy-dom 中真的加载 pdf.js：

```tsx
vi.mock("./hooks/use-page-thumbnails", async () => {
  const actual = await vi.importActual<typeof import("./hooks/use-page-thumbnails")>(
    "./hooks/use-page-thumbnails",
  );
  return { ...actual, usePageThumbnails: () => actual.EMPTY_THUMBNAILS };
});
```

- [ ] **Step 13: 样式 `src/styles.css`**

把现有 `.page-grid`、`.page-grid button`、`.page-grid button.active`、`.page-grid small` 四个规则整体替换为：

```css
  .page-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
    gap: 0.75rem;
  }
  @media (max-width: 520px) {
    .page-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  .page-grid button {
    position: relative;
    display: grid;
    gap: 0.35rem;
    padding: 0.45rem;
    border: 1px solid var(--line);
    border-radius: 0.6rem;
    background: var(--paper);
    cursor: pointer;
  }
  .page-grid button.active {
    border-color: var(--green);
    color: var(--green);
    background: var(--green-soft);
    font-weight: 700;
  }
  .page-grid small {
    position: absolute;
    top: -0.4rem;
    right: -0.4rem;
    display: grid;
    place-items: center;
    width: 1.3rem;
    height: 1.3rem;
    border-radius: 50%;
    color: white;
    background: var(--green);
    font-size: 0.7rem;
  }
  .page-number {
    font-size: 0.78rem;
  }
  .page-thumb {
    position: relative;
    display: grid;
    place-items: center;
    overflow: hidden;
    width: 100%;
    border-radius: 0.3rem;
    background: white;
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .page-thumb img {
    position: absolute;
    top: 50%;
    left: 50%;
    object-fit: contain;
    transition: transform 160ms ease;
  }
  .page-thumb-skeleton {
    position: absolute;
    inset: 0;
    background: linear-gradient(100deg, var(--panel) 30%, var(--paper) 50%, var(--panel) 70%);
    background-size: 200% 100%;
    animation: page-thumb-shimmer 1.2s linear infinite;
  }
  .page-thumb-label {
    padding: 0.5rem;
    color: var(--muted);
    font-size: 0.75rem;
  }
  @media (prefers-reduced-motion: reduce) {
    .page-thumb img {
      transition: none;
    }
    .page-thumb-skeleton {
      animation: none;
    }
  }
```

并在 `@scope (.pdf-tool) { ... }` 块**之外**、文件末尾追加（`@keyframes` 不能写在 `@scope` 内）：

```css
@keyframes page-thumb-shimmer {
  to {
    background-position: -200% 0;
  }
}
```

- [ ] **Step 14: 全量验证**

Run: `bun run test plugins/pdf-toolkit && bun --filter @repo/plugin-pdf-toolkit typecheck && bun studio:build`
Expected: 全部通过；`apps/studio/dist/_studio/assets/` 下出现 `thumbnail-renderer-*.js`、`render-pages-*.js` 两个小 chunk 与一个约 860 KB 的 `pdfjs-shared-*.js`（pdf.js 本体），路由 chunk `pdf-toolkit-*.js` 约 25 KB。

Run: `grep -c GlobalWorkerOptions apps/studio/dist/_studio/assets/pdf-toolkit-*.js apps/studio/dist/_studio/assets/index-*.js`
Expected: 每个文件都是 `0`（pdf.js 只经动态 import 加载）。不要用 `grep pdfjs` 检查——路由 chunk 里有 `pdfjs-shared` 文件名与 `/_studio/pdfjs/` 资源路径字符串，会误报。

- [ ] **Step 15: 快速人工冒烟**

Run: `bun studio:dev`，打开 `/pdf-toolkit`，拖入任意多页 PDF，切到「拆分 / 提取」：缩略图逐步出现，点选页仍能改写范围输入框。

- [ ] **Step 16: 提交**

```bash
git add plugins/pdf-toolkit/src
git commit -m "feat: show lazy page thumbnails in pdf-toolkit page grids"
```

---

## Task 6: 页面编辑状态模型

**Files:**
- Create: `src/lib/page-edits.ts`、`src/lib/edit-announcements.ts`
- Test: `src/lib/page-edits.test.ts`、`src/lib/edit-announcements.test.ts`
- Modify: `src/protocol.ts`、`src/lib/thumbnail-size.ts`

**Interfaces:**
- Produces（`protocol.ts`）:
  - `type Quarter = 0 | 90 | 180 | 270`
  - `type OrganizeOp = { kind: "source"; sourcePage: number; rotationDelta: Quarter } | { kind: "blank"; sizeFrom: number; rotationDelta: Quarter }`
  - `type OrganizePayload = { fileBytes: ArrayBuffer; ops: OrganizeOp[] }`、`type OrganizeResult = { bytes: Uint8Array }`
- Produces（`lib/page-edits.ts`）:
  - `type EditedPage = { id: string; kind: "source"; sourcePage: number; rotationDelta: Quarter } | { id: string; kind: "blank"; sizeFrom: number; rotationDelta: Quarter }`
  - `type EditState = { pageCount: number; pages: readonly EditedPage[]; past: readonly (readonly EditedPage[])[]; future: readonly (readonly EditedPage[])[] }`
  - `type EditAction = { type: "rotate"; id: string; delta: 90 | -90 } | { type: "rotateAll"; delta: 90 | -90 } | { type: "remove"; id: string } | { type: "insertBlankAfter"; id: string; newId: string } | { type: "move"; id: string; toIndex: number } | { type: "undo" } | { type: "redo" } | { type: "reset" }`
  - `HISTORY_LIMIT = 50`
  - `normalizeQuarter(angle: number): Quarter`、`createEditState(pageCount: number): EditState`、`editReducer(state, action): EditState`、`isDirty(state): boolean`、`summarizeEdits(state): EditSummary`、`toOrganizeOps(pages): OrganizeOp[]`、`pageLabel(page: EditedPage, index: number): string`
  - `type EditSummary = { total: number; original: number; rotated: number; deleted: number }`
- Produces（`lib/edit-announcements.ts`）: `describeEdit(pages: readonly EditedPage[], action: EditAction): string`

设计备注（与 spec §3 的差异，已同步回 spec）：初始页 id 为确定性的 `p1…pN`，不需要注入 `makeId`；插入空白页的新 id 由调用方随动作传入（`newId`），reducer 因此保持纯函数；`EditState` 携带 `pageCount` 以支持 `reset`。

- [ ] **Step 1: 扩展 `src/protocol.ts`**（文件末尾追加）

```ts
export type Quarter = 0 | 90 | 180 | 270;

export type OrganizeOp =
  | { kind: "source"; sourcePage: number; rotationDelta: Quarter }
  | { kind: "blank"; sizeFrom: number; rotationDelta: Quarter };

export type OrganizePayload = { fileBytes: ArrayBuffer; ops: OrganizeOp[] };
export type OrganizeResult = { bytes: Uint8Array };
```

并把 `src/lib/thumbnail-size.ts` 第一行 `export type Quarter = 0 | 90 | 180 | 270;` 替换为：

```ts
export type { Quarter } from "../protocol";
```

- [ ] **Step 2: 失败测试 `src/lib/page-edits.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import {
  HISTORY_LIMIT,
  createEditState,
  editReducer,
  isDirty,
  normalizeQuarter,
  pageLabel,
  summarizeEdits,
  toOrganizeOps,
  type EditAction,
  type EditState,
} from "./page-edits";

function apply(state: EditState, ...actions: EditAction[]): EditState {
  return actions.reduce(editReducer, state);
}

describe("normalizeQuarter", () => {
  it("maps any multiple of 90 into 0..270", () => {
    expect(normalizeQuarter(-90)).toBe(270);
    expect(normalizeQuarter(450)).toBe(90);
    expect(normalizeQuarter(360)).toBe(0);
    expect(normalizeQuarter(-0)).toBe(0);
  });
});

describe("createEditState", () => {
  it("lists source pages with deterministic ids and no history", () => {
    const state = createEditState(3);
    expect(state.pages.map((page) => page.id)).toEqual(["p1", "p2", "p3"]);
    expect(state.pages.every((page) => page.kind === "source" && page.rotationDelta === 0)).toBe(true);
    expect(state.past).toEqual([]);
    expect(isDirty(state)).toBe(false);
  });
});

describe("editReducer", () => {
  it("rotates a page and wraps around", () => {
    const once = apply(createEditState(2), { type: "rotate", id: "p1", delta: -90 });
    expect(once.pages[0].rotationDelta).toBe(270);
    const full = apply(createEditState(2), ...Array(4).fill({ type: "rotate", id: "p1", delta: 90 }));
    expect(full.pages[0].rotationDelta).toBe(0);
  });

  it("returns the same reference for no-op actions without touching history", () => {
    const state = createEditState(2);
    expect(editReducer(state, { type: "rotate", id: "nope", delta: 90 })).toBe(state);
    expect(editReducer(state, { type: "remove", id: "nope" })).toBe(state);
    expect(editReducer(state, { type: "undo" })).toBe(state);
    expect(editReducer(state, { type: "redo" })).toBe(state);
    expect(editReducer(state, { type: "reset" })).toBe(state);
    expect(editReducer(state, { type: "move", id: "p1", toIndex: 0 })).toBe(state);
  });

  it("removes, undoes and redoes", () => {
    const removed = apply(createEditState(3), { type: "remove", id: "p2" });
    expect(removed.pages.map((page) => page.id)).toEqual(["p1", "p3"]);
    const undone = editReducer(removed, { type: "undo" });
    expect(undone.pages.map((page) => page.id)).toEqual(["p1", "p2", "p3"]);
    const redone = editReducer(undone, { type: "redo" });
    expect(redone.pages.map((page) => page.id)).toEqual(["p1", "p3"]);
  });

  it("clears redo history on a new edit", () => {
    const state = apply(createEditState(3), { type: "remove", id: "p2" }, { type: "undo" }, {
      type: "rotate",
      id: "p1",
      delta: 90,
    });
    expect(state.future).toEqual([]);
  });

  it("inserts a blank page sized from the target, inheriting through blanks", () => {
    const state = apply(
      createEditState(3),
      { type: "insertBlankAfter", id: "p2", newId: "b1" },
      { type: "insertBlankAfter", id: "b1", newId: "b2" },
    );
    expect(state.pages.map((page) => page.id)).toEqual(["p1", "p2", "b1", "b2", "p3"]);
    expect(state.pages[2]).toEqual({ id: "b1", kind: "blank", sizeFrom: 2, rotationDelta: 0 });
    expect(state.pages[3]).toMatchObject({ kind: "blank", sizeFrom: 2 });
  });

  it("ignores an insert whose new id already exists", () => {
    const state = createEditState(2);
    expect(editReducer(state, { type: "insertBlankAfter", id: "p1", newId: "p2" })).toBe(state);
  });

  it("moves with remove-then-insert semantics and clamps the index", () => {
    const ids = (state: EditState) => state.pages.map((page) => page.id);
    expect(ids(apply(createEditState(4), { type: "move", id: "p4", toIndex: 0 }))).toEqual(["p4", "p1", "p2", "p3"]);
    expect(ids(apply(createEditState(4), { type: "move", id: "p1", toIndex: 3 }))).toEqual(["p2", "p3", "p4", "p1"]);
    expect(ids(apply(createEditState(4), { type: "move", id: "p1", toIndex: 99 }))).toEqual(["p2", "p3", "p4", "p1"]);
    expect(ids(apply(createEditState(4), { type: "move", id: "p3", toIndex: -5 }))).toEqual(["p3", "p1", "p2", "p4"]);
  });

  it("treats rotateAll as a single undo step", () => {
    const rotated = apply(createEditState(3), { type: "rotateAll", delta: 90 });
    expect(rotated.pages.every((page) => page.rotationDelta === 90)).toBe(true);
    expect(editReducer(rotated, { type: "undo" }).pages.every((page) => page.rotationDelta === 0)).toBe(true);
  });

  it("caps the undo history", () => {
    let state = createEditState(1);
    for (let i = 0; i < HISTORY_LIMIT + 10; i += 1) {
      state = editReducer(state, { type: "rotate", id: "p1", delta: 90 });
    }
    expect(state.past).toHaveLength(HISTORY_LIMIT);
  });

  it("resets to the original pages and the reset is undoable", () => {
    const edited = apply(createEditState(3), { type: "remove", id: "p1" });
    const reset = editReducer(edited, { type: "reset" });
    expect(isDirty(reset)).toBe(false);
    expect(editReducer(reset, { type: "undo" }).pages).toHaveLength(2);
  });

  it("allows removing every page (export validates later)", () => {
    const state = apply(createEditState(2), { type: "remove", id: "p1" }, { type: "remove", id: "p2" });
    expect(state.pages).toEqual([]);
  });

  it("never mutates the previous state", () => {
    const state = apply(createEditState(3), { type: "insertBlankAfter", id: "p1", newId: "b1" });
    const snapshot = structuredClone(state);
    apply(
      state,
      { type: "rotate", id: "b1", delta: 90 },
      { type: "move", id: "p3", toIndex: 0 },
      { type: "remove", id: "p2" },
      { type: "rotateAll", delta: -90 },
      { type: "undo" },
      { type: "reset" },
    );
    expect(state).toEqual(snapshot);
  });
});

describe("isDirty / summarizeEdits / toOrganizeOps / pageLabel", () => {
  it("detects rotation and order changes", () => {
    expect(isDirty(apply(createEditState(2), { type: "rotate", id: "p1", delta: 90 }))).toBe(true);
    expect(isDirty(apply(createEditState(2), { type: "move", id: "p2", toIndex: 0 }))).toBe(true);
    expect(
      isDirty(apply(createEditState(2), { type: "rotate", id: "p1", delta: 90 }, { type: "rotate", id: "p1", delta: -90 })),
    ).toBe(false);
  });

  it("summarizes totals, rotations and deletions", () => {
    const state = apply(
      createEditState(5),
      { type: "remove", id: "p2" },
      { type: "remove", id: "p4" },
      { type: "rotate", id: "p1", delta: 90 },
      { type: "insertBlankAfter", id: "p5", newId: "b1" },
    );
    expect(summarizeEdits(state)).toEqual({ total: 4, original: 5, rotated: 1, deleted: 2 });
  });

  it("strips ids for the worker", () => {
    const state = apply(createEditState(2), { type: "insertBlankAfter", id: "p1", newId: "b1" });
    expect(toOrganizeOps(state.pages)).toEqual([
      { kind: "source", sourcePage: 1, rotationDelta: 0 },
      { kind: "blank", sizeFrom: 1, rotationDelta: 0 },
      { kind: "source", sourcePage: 2, rotationDelta: 0 },
    ]);
  });

  it("labels source and blank pages", () => {
    const state = apply(createEditState(2), { type: "insertBlankAfter", id: "p1", newId: "b1" });
    expect(pageLabel(state.pages[0], 0)).toBe("第 1 页");
    expect(pageLabel(state.pages[1], 1)).toBe("第 2 位的空白页");
  });
});
```

- [ ] **Step 3: 运行确认失败**

Run: `bun run test plugins/pdf-toolkit/src/lib/page-edits.test.ts`
Expected: FAIL，无法解析 `./page-edits`。

- [ ] **Step 4: 实现 `src/lib/page-edits.ts`**

```ts
import type { OrganizeOp, Quarter } from "../protocol";

export type EditedPage =
  | { id: string; kind: "source"; sourcePage: number; rotationDelta: Quarter }
  | { id: string; kind: "blank"; sizeFrom: number; rotationDelta: Quarter };

export type EditState = {
  pageCount: number;
  pages: readonly EditedPage[];
  past: readonly (readonly EditedPage[])[];
  future: readonly (readonly EditedPage[])[];
};

export type EditAction =
  | { type: "rotate"; id: string; delta: 90 | -90 }
  | { type: "rotateAll"; delta: 90 | -90 }
  | { type: "remove"; id: string }
  | { type: "insertBlankAfter"; id: string; newId: string }
  | { type: "move"; id: string; toIndex: number }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "reset" };

export type EditSummary = { total: number; original: number; rotated: number; deleted: number };

export const HISTORY_LIMIT = 50;

export function normalizeQuarter(angle: number): Quarter {
  return ((((Math.round(angle / 90) * 90) % 360) + 360) % 360) as Quarter;
}

function initialPages(pageCount: number): EditedPage[] {
  return Array.from({ length: pageCount }, (_, index) => ({
    id: `p${index + 1}`,
    kind: "source" as const,
    sourcePage: index + 1,
    rotationDelta: 0 as const,
  }));
}

export function createEditState(pageCount: number): EditState {
  return { pageCount, pages: initialPages(pageCount), past: [], future: [] };
}

function isPristine(pages: readonly EditedPage[], pageCount: number): boolean {
  return (
    pages.length === pageCount &&
    pages.every(
      (page, index) => page.kind === "source" && page.sourcePage === index + 1 && page.rotationDelta === 0,
    )
  );
}

export function isDirty(state: EditState): boolean {
  return !isPristine(state.pages, state.pageCount);
}

function rotated(page: EditedPage, delta: number): EditedPage {
  return { ...page, rotationDelta: normalizeQuarter(page.rotationDelta + delta) };
}

/** 无效动作返回原数组引用，调用方据此判断是否入撤销栈。 */
function applyEdit(state: EditState, action: EditAction): readonly EditedPage[] {
  const { pages } = state;
  const index = "id" in action ? pages.findIndex((page) => page.id === action.id) : -1;

  switch (action.type) {
    case "rotate":
      return index < 0 ? pages : pages.map((page, i) => (i === index ? rotated(page, action.delta) : page));
    case "rotateAll":
      return pages.length ? pages.map((page) => rotated(page, action.delta)) : pages;
    case "remove":
      return index < 0 ? pages : pages.filter((_, i) => i !== index);
    case "insertBlankAfter": {
      if (index < 0 || pages.some((page) => page.id === action.newId)) return pages;
      const target = pages[index];
      const blank: EditedPage = {
        id: action.newId,
        kind: "blank",
        sizeFrom: target.kind === "source" ? target.sourcePage : target.sizeFrom,
        rotationDelta: 0,
      };
      return [...pages.slice(0, index + 1), blank, ...pages.slice(index + 1)];
    }
    case "move": {
      if (index < 0) return pages;
      const without = pages.filter((_, i) => i !== index);
      const to = Math.min(Math.max(Math.trunc(action.toIndex), 0), without.length);
      return to === index ? pages : [...without.slice(0, to), pages[index], ...without.slice(to)];
    }
    case "reset":
      return isPristine(pages, state.pageCount) ? pages : initialPages(state.pageCount);
    default:
      return pages;
  }
}

function pushHistory(
  past: EditState["past"],
  pages: readonly EditedPage[],
): readonly (readonly EditedPage[])[] {
  return [...past, pages].slice(-HISTORY_LIMIT);
}

export function editReducer(state: EditState, action: EditAction): EditState {
  if (action.type === "undo") {
    if (state.past.length === 0) return state;
    return {
      ...state,
      pages: state.past[state.past.length - 1],
      past: state.past.slice(0, -1),
      future: [state.pages, ...state.future],
    };
  }
  if (action.type === "redo") {
    if (state.future.length === 0) return state;
    const [next, ...rest] = state.future;
    return { ...state, pages: next, past: pushHistory(state.past, state.pages), future: rest };
  }
  const pages = applyEdit(state, action);
  if (pages === state.pages) return state;
  return { ...state, pages, past: pushHistory(state.past, state.pages), future: [] };
}

export function summarizeEdits(state: EditState): EditSummary {
  const kept = new Set(state.pages.flatMap((page) => (page.kind === "source" ? [page.sourcePage] : [])));
  return {
    total: state.pages.length,
    original: state.pageCount,
    rotated: state.pages.filter((page) => page.rotationDelta !== 0).length,
    deleted: state.pageCount - kept.size,
  };
}

export function toOrganizeOps(pages: readonly EditedPage[]): OrganizeOp[] {
  return pages.map((page) =>
    page.kind === "source"
      ? { kind: "source", sourcePage: page.sourcePage, rotationDelta: page.rotationDelta }
      : { kind: "blank", sizeFrom: page.sizeFrom, rotationDelta: page.rotationDelta },
  );
}

export function pageLabel(page: EditedPage, index: number): string {
  return page.kind === "source" ? `第 ${page.sourcePage} 页` : `第 ${index + 1} 位的空白页`;
}
```

- [ ] **Step 5: 运行确认通过**

Run: `bun run test plugins/pdf-toolkit/src/lib/page-edits.test.ts`
Expected: 全部通过。

- [ ] **Step 6: 失败测试 `src/lib/edit-announcements.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { describeEdit } from "./edit-announcements";
import { createEditState } from "./page-edits";

const pages = createEditState(3).pages;

describe("describeEdit", () => {
  it("describes page-level edits", () => {
    expect(describeEdit(pages, { type: "rotate", id: "p3", delta: 90 })).toBe("第 3 页已右转，现为 90 度");
    expect(describeEdit(pages, { type: "rotate", id: "p1", delta: -90 })).toBe("第 1 页已左转，现为 270 度");
    expect(describeEdit(pages, { type: "remove", id: "p2" })).toBe("已删除第 2 页，可撤销");
    expect(describeEdit(pages, { type: "insertBlankAfter", id: "p1", newId: "b1" })).toBe("已在第 1 页后插入空白页");
    expect(describeEdit(pages, { type: "move", id: "p3", toIndex: 0 })).toBe("第 3 页已移到第 1 位");
  });
  it("describes document-level edits", () => {
    expect(describeEdit(pages, { type: "rotateAll", delta: 90 })).toBe("全部页面已右转");
    expect(describeEdit(pages, { type: "undo" })).toBe("已撤销");
    expect(describeEdit(pages, { type: "redo" })).toBe("已重做");
    expect(describeEdit(pages, { type: "reset" })).toBe("已重置为原始页面");
  });
  it("returns an empty string for unknown ids", () => {
    expect(describeEdit(pages, { type: "remove", id: "nope" })).toBe("");
  });
});
```

- [ ] **Step 7: 运行确认失败**

Run: `bun run test plugins/pdf-toolkit/src/lib/edit-announcements.test.ts`
Expected: FAIL，无法解析模块。

- [ ] **Step 8: 实现 `src/lib/edit-announcements.ts`**

```ts
import { normalizeQuarter, pageLabel, type EditAction, type EditedPage } from "./page-edits";

/** 供 aria-live 播报。基于动作执行**前**的页面序列计算。 */
export function describeEdit(pages: readonly EditedPage[], action: EditAction): string {
  switch (action.type) {
    case "undo":
      return "已撤销";
    case "redo":
      return "已重做";
    case "reset":
      return "已重置为原始页面";
    case "rotateAll":
      return `全部页面已${action.delta > 0 ? "右" : "左"}转`;
    default:
      break;
  }
  const index = pages.findIndex((page) => page.id === action.id);
  if (index < 0) return "";
  const page = pages[index];
  const label = pageLabel(page, index);
  switch (action.type) {
    case "rotate":
      return `${label}已${action.delta > 0 ? "右" : "左"}转，现为 ${normalizeQuarter(page.rotationDelta + action.delta)} 度`;
    case "remove":
      return `已删除${label}，可撤销`;
    case "insertBlankAfter":
      return `已在${label}后插入空白页`;
    case "move":
      return `${label}已移到第 ${Math.max(0, action.toIndex) + 1} 位`;
  }
}
```

- [ ] **Step 9: 运行确认通过，并类型检查**

Run: `bun run test plugins/pdf-toolkit/src/lib && bun --filter @repo/plugin-pdf-toolkit typecheck`
Expected: 全部通过。若 TS 抱怨 `describeEdit` 末尾缺少 return，说明 `switch` 未穷尽——检查 `EditAction` 联合是否与 `page-edits.ts` 一致，不要加兜底 `return ""` 掩盖。

- [ ] **Step 10: 提交**

```bash
git add plugins/pdf-toolkit/src/protocol.ts plugins/pdf-toolkit/src/lib
git commit -m "feat: add immutable page edit model with undo history"
```

---

## Task 7: Worker 端应用页面编辑

**Files:**
- Create: `src/lib/organize.ts`
- Test: `src/lib/organize.test.ts`
- Modify: `src/lib/pdf-test-helper.ts`、`src/worker.ts`

**Interfaces:**
- Consumes: T6 `OrganizeOp`、`OrganizePayload`、`OrganizeResult`、`normalizeQuarter`；既有 `loadPdf`。
- Produces: `organizePdf(bytes: Uint8Array, ops: readonly OrganizeOp[]): Promise<Uint8Array>`；worker 消息类型 `"organize"`。
- Test helpers（`pdf-test-helper.ts` 新增）: `withRotation(bytes: Uint8Array, rotations: Record<number, number>): Promise<Uint8Array>`、`pageInfo(bytes: Uint8Array): Promise<{ width: number; height: number; rotation: number }[]>`

- [ ] **Step 1: 扩展 `src/lib/pdf-test-helper.ts`**（追加，`degrees` 加入 import）

```ts
import { PDFDocument, degrees } from "pdf-lib";

/** rotations 的键为 1-indexed 页码。 */
export async function withRotation(
  bytes: Uint8Array,
  rotations: Record<number, number>,
): Promise<Uint8Array> {
  const document = await PDFDocument.load(bytes);
  for (const [page, angle] of Object.entries(rotations)) {
    document.getPage(Number(page) - 1).setRotation(degrees(angle));
  }
  return document.save();
}

export async function pageInfo(
  bytes: Uint8Array,
): Promise<{ width: number; height: number; rotation: number }[]> {
  const document = await PDFDocument.load(bytes);
  return document.getPages().map((page) => ({
    width: page.getWidth(),
    height: page.getHeight(),
    rotation: page.getRotation().angle,
  }));
}
```

（把文件顶部原有 `import { PDFDocument } from "pdf-lib";` 改为上面的形式，不要重复 import。）

- [ ] **Step 2: 失败测试 `src/lib/organize.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { organizePdf } from "./organize";
import { makePdf, pageInfo, widths, withRotation } from "./pdf-test-helper";

describe("organizePdf", () => {
  it("reorders and drops pages", async () => {
    const source = await makePdf([101, 102, 103, 104, 105]);
    const result = await organizePdf(source, [
      { kind: "source", sourcePage: 5, rotationDelta: 0 },
      { kind: "source", sourcePage: 1, rotationDelta: 0 },
    ]);
    expect(await widths(result)).toEqual([105, 101]);
  });

  it("adds rotation on top of the page's existing /Rotate", async () => {
    const source = await withRotation(await makePdf([101, 102]), { 1: 90 });
    const result = await organizePdf(source, [
      { kind: "source", sourcePage: 1, rotationDelta: 90 },
      { kind: "source", sourcePage: 2, rotationDelta: 270 },
    ]);
    expect((await pageInfo(result)).map((page) => page.rotation)).toEqual([180, 270]);
  });

  it("normalizes a non-canonical existing rotation", async () => {
    const source = await withRotation(await makePdf([101]), { 1: -90 });
    const result = await organizePdf(source, [{ kind: "source", sourcePage: 1, rotationDelta: 90 }]);
    expect((await pageInfo(result))[0].rotation).toBe(0);
  });

  it("sizes a blank page from its reference page", async () => {
    const source = await makePdf([300]);
    const result = await organizePdf(source, [
      { kind: "source", sourcePage: 1, rotationDelta: 0 },
      { kind: "blank", sizeFrom: 1, rotationDelta: 90 },
    ]);
    const [, blank] = await pageInfo(result);
    expect(blank).toEqual({ width: 300, height: 100, rotation: 90 });
  });

  it("swaps blank page dimensions when the reference page is turned", async () => {
    const source = await withRotation(await makePdf([300]), { 1: 90 });
    const result = await organizePdf(source, [{ kind: "blank", sizeFrom: 1, rotationDelta: 0 }]);
    expect((await pageInfo(result))[0]).toMatchObject({ width: 100, height: 300 });
  });

  it("copies a repeated source page independently", async () => {
    const source = await makePdf([101]);
    const result = await organizePdf(source, [
      { kind: "source", sourcePage: 1, rotationDelta: 90 },
      { kind: "source", sourcePage: 1, rotationDelta: 0 },
    ]);
    expect((await pageInfo(result)).map((page) => page.rotation)).toEqual([90, 0]);
  });

  it("rejects empty output and out-of-range pages", async () => {
    const source = await makePdf([101, 102, 103, 104, 105]);
    await expect(organizePdf(source, [])).rejects.toThrow("至少要保留一页");
    await expect(
      organizePdf(source, [{ kind: "source", sourcePage: 9, rotationDelta: 0 }]),
    ).rejects.toThrow("第 9 页超出范围（共 5 页）");
    await expect(organizePdf(source, [{ kind: "blank", sizeFrom: 0, rotationDelta: 0 }])).rejects.toThrow(
      "第 0 页超出范围（共 5 页）",
    );
  });
});
```

- [ ] **Step 3: 运行确认失败**

Run: `bun run test plugins/pdf-toolkit/src/lib/organize.test.ts`
Expected: FAIL，无法解析 `./organize`。

- [ ] **Step 4: 实现 `src/lib/organize.ts`**

```ts
import { PDFDocument, degrees, type PDFPage } from "pdf-lib";
import type { OrganizeOp } from "../protocol";
import { normalizeQuarter } from "./page-edits";
import { loadPdf } from "./pdf-load";

function assertInRange(page: number, pageCount: number): void {
  if (!Number.isInteger(page) || page < 1 || page > pageCount) {
    throw new Error(`第 ${page} 页超出范围（共 ${pageCount} 页）`);
  }
}

/** 页面在阅读器中呈现的宽高：/Rotate 为 90 或 270 时交换。 */
function visibleSize(page: PDFPage): [number, number] {
  const { width, height } = page.getCropBox();
  return normalizeQuarter(page.getRotation().angle) % 180 === 0 ? [width, height] : [height, width];
}

export async function organizePdf(bytes: Uint8Array, ops: readonly OrganizeOp[]): Promise<Uint8Array> {
  if (ops.length === 0) throw new Error("至少要保留一页");
  const source = await loadPdf(bytes);
  const pageCount = source.getPageCount();
  for (const op of ops) assertInRange(op.kind === "source" ? op.sourcePage : op.sizeFrom, pageCount);

  const output = await PDFDocument.create();
  const uniquePages = [
    ...new Set(ops.flatMap((op) => (op.kind === "source" ? [op.sourcePage] : []))),
  ];
  const batch = await output.copyPages(
    source,
    uniquePages.map((page) => page - 1),
  );
  // 同一源页第二次出现时必须单独复制——复用同一个页对象会让两处共享旋转等属性。
  const unused = new Map(uniquePages.map((page, index) => [page, batch[index]]));

  for (const op of ops) {
    if (op.kind === "blank") {
      const blank = output.addPage(visibleSize(source.getPage(op.sizeFrom - 1)));
      blank.setRotation(degrees(op.rotationDelta));
      continue;
    }
    const first = unused.get(op.sourcePage);
    unused.delete(op.sourcePage);
    const page = first ?? (await output.copyPages(source, [op.sourcePage - 1]))[0];
    // 叠加而非覆盖：扫描件常自带 /Rotate，直接写 delta 会把正向显示的页转歪。
    const base = normalizeQuarter(page.getRotation().angle);
    page.setRotation(degrees(normalizeQuarter(base + op.rotationDelta)));
    output.addPage(page);
  }
  return output.save();
}
```

- [ ] **Step 5: 运行确认通过**

Run: `bun run test plugins/pdf-toolkit/src/lib/organize.test.ts`
Expected: 7 passed。

若「reorders and drops pages」失败提示 `copyPages` 对同一 `PDFDocument` 的第二次调用异常，保留实现结构不变，把 `batch` 的复制也改成逐页 `copyPages(source, [i])`，并在本任务提交信息里注明原因。

- [ ] **Step 6: 接入 `src/worker.ts`**

1. import 增加 `import { organizePdf } from "./lib/organize";`，类型 import 增加 `OrganizePayload, OrganizeResult`。
2. `let result:` 的联合类型追加 `| OrganizeResult`。
3. 在 `else if (type === "reorder") { ... }` 之后、`else { return; }` 之前插入：

```ts
    } else if (type === "organize") {
      const input = payload as OrganizePayload;
      result = {
        bytes: await organizePdf(new Uint8Array(input.fileBytes), input.ops),
      };
```

transfer 逻辑无需修改（`"bytes" in result` 已覆盖）。

- [ ] **Step 7: 验证并提交**

Run: `bun run test plugins/pdf-toolkit && bun --filter @repo/plugin-pdf-toolkit typecheck`
Expected: 全部通过。

```bash
git add plugins/pdf-toolkit/src
git commit -m "feat: apply page organize ops in pdf-toolkit worker"
```

---

## Task 8: 页面编辑模式 UI

**Files:**
- Create: `src/hooks/use-page-edits.ts`、`src/components/OrganizeCard.tsx`、`src/modes/OrganizeMode.tsx`
- Test: `src/modes/OrganizeMode.test.tsx`
- Modify: `src/modes/mode.ts`、`src/exports.ts`、`src/lib/pdf-batch.ts`、`src/lib/pdf-batch.test.ts`、`src/PdfToolkitPlugin.tsx`、`src/PdfToolkitPlugin.test.tsx`、`src/styles.css`、`manifest.json`

**Interfaces:**
- Consumes: T5 `PageThumbnails`、`PageThumb`；T6 `EditState`、`EditAction`、`editReducer`、`createEditState`、`isDirty`、`summarizeEdits`、`pageLabel`、`toOrganizeOps`、`describeEdit`；T7 worker `"organize"`。
- Produces:
  - `usePageEdits(target: { id: string; pageCount: number } | null): { state: EditState | null; dispatch: (action: EditAction) => void }`
  - `OrganizeMode` props `{ state: EditState; dispatch: (action: EditAction) => void; thumbnails: PageThumbnails }`
  - `exportOrganize(run: RunWorker, file: File, state: EditState): Promise<void>`
  - `Mode` 增加 `"organize"`

- [ ] **Step 1: `pdf-batch` 后缀——先改测试**

在 `src/lib/pdf-batch.test.ts` 的 `builds output and collision-free names` 用例里追加一行：

```ts
    expect(buildOutputName("scan.pdf", "已编辑")).toBe("scan-已编辑.pdf");
```

Run: `bun --filter @repo/plugin-pdf-toolkit typecheck`
Expected: FAIL，`"已编辑"` 不可赋给 `"页面" | "重排"`。

然后把 `src/lib/pdf-batch.ts` 的签名改为：

```ts
export function buildOutputName(name: string, suffix: "页面" | "重排" | "已编辑"): string {
```

Run: `bun run test plugins/pdf-toolkit/src/lib/pdf-batch.test.ts`
Expected: PASS。

- [ ] **Step 2: 创建 `src/hooks/use-page-edits.ts`**

```ts
import { useCallback, useMemo, useState } from "react";
import { createEditState, editReducer, type EditAction, type EditState } from "../lib/page-edits";

type Target = { id: string; pageCount: number };

/** 编辑 state 与文件 id 绑定：当前文件变化时自动回到该文件的初始 state（spec FR-018）。 */
export function usePageEdits(target: Target | null) {
  const [slot, setSlot] = useState<{ fileId: string; state: EditState } | null>(null);
  const targetId = target?.id ?? null;
  const pageCount = target?.pageCount ?? 0;

  const initial = useMemo(() => (targetId ? createEditState(pageCount) : null), [targetId, pageCount]);
  const state = targetId && slot?.fileId === targetId ? slot.state : initial;

  const dispatch = useCallback(
    (action: EditAction) => {
      if (!targetId || !initial) return;
      setSlot((previous) => {
        const base = previous?.fileId === targetId ? previous.state : initial;
        const next = editReducer(base, action);
        return next === base && previous?.fileId === targetId ? previous : { fileId: targetId, state: next };
      });
    },
    [targetId, initial],
  );

  return { state, dispatch };
}
```

- [ ] **Step 3: 写失败的组件测试 `src/modes/OrganizeMode.test.tsx`**

```tsx
// @vitest-environment happy-dom
import { act, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { EMPTY_THUMBNAILS } from "../hooks/use-page-thumbnails";
import { createEditState, editReducer } from "../lib/page-edits";
import { OrganizeMode } from "./OrganizeMode";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

function Harness() {
  const [state, dispatch] = useReducer(editReducer, 3, createEditState);
  return (
    <>
      <input aria-label="outside" />
      <OrganizeMode state={state} dispatch={dispatch} thumbnails={EMPTY_THUMBNAILS} />
    </>
  );
}

function mount(): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(<Harness />));
  return container;
}

function button(host: HTMLElement, label: string): HTMLButtonElement {
  const found = host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
    ?? Array.from(host.querySelectorAll("button")).find((b) => b.textContent === label);
  if (!found) throw new Error(`找不到按钮：${label}`);
  return found;
}

const cards = (host: HTMLElement) => host.querySelectorAll(".organize-card");

function press(key: string, init: KeyboardEventInit, target: EventTarget = window): void {
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...init }));
  });
}

describe("OrganizeMode", () => {
  it("rotates a page and announces it", () => {
    const host = mount();
    act(() => button(host, "将第 2 页右转 90 度").click());
    expect(cards(host)[1].querySelector(".page-thumb")?.getAttribute("data-rotation")).toBe("90");
    expect(host.querySelector("[aria-live]")?.textContent).toBe("第 2 页已右转，现为 90 度");
  });

  it("deletes, then undoes with the toolbar", () => {
    const host = mount();
    act(() => button(host, "删除第 1 页").click());
    expect(cards(host)).toHaveLength(2);
    expect(host.textContent).toContain("共 2 页（原 3 页）· 已旋转 0 页 · 已删除 1 页");
    act(() => button(host, "撤销").click());
    expect(cards(host)).toHaveLength(3);
  });

  it("inserts a blank page after a card", () => {
    const host = mount();
    act(() => button(host, "在第 1 页后插入空白页").click());
    expect(cards(host)).toHaveLength(4);
    expect(cards(host)[1].textContent).toContain("空白页");
  });

  it("moves a page forward and disables impossible moves", () => {
    const host = mount();
    expect(button(host, "将第 1 页前移").disabled).toBe(true);
    act(() => button(host, "将第 3 页前移").click());
    expect(Array.from(cards(host)).map((card) => card.getAttribute("data-source"))).toEqual(["1", "3", "2"]);
  });

  it("supports Ctrl+Z and Ctrl+Shift+Z outside text fields only", () => {
    const host = mount();
    act(() => button(host, "删除第 1 页").click());
    const outside = host.querySelector<HTMLInputElement>('input[aria-label="outside"]');
    if (!outside) throw new Error("缺少输入框");
    press("z", { ctrlKey: true }, outside);
    expect(cards(host)).toHaveLength(2);
    press("z", { ctrlKey: true });
    expect(cards(host)).toHaveLength(3);
    press("Z", { ctrlKey: true, shiftKey: true });
    expect(cards(host)).toHaveLength(2);
  });

  it("disables undo and redo when there is no history", () => {
    const host = mount();
    expect(button(host, "撤销").disabled).toBe(true);
    expect(button(host, "重做").disabled).toBe(true);
  });
});
```

- [ ] **Step 4: 运行确认失败**

Run: `bun run test plugins/pdf-toolkit/src/modes/OrganizeMode.test.tsx`
Expected: FAIL，无法解析 `./OrganizeMode`。

- [ ] **Step 5: 创建 `src/components/OrganizeCard.tsx`**

```tsx
import { memo } from "react";
import type { PageThumbnails, ThumbnailState } from "../hooks/use-page-thumbnails";
import { pageLabel, type EditAction, type EditedPage } from "../lib/page-edits";
import { PageThumb } from "./PageThumb";

export interface OrganizeCardProps {
  page: EditedPage;
  index: number;
  total: number;
  thumbnail: ThumbnailState | undefined;
  observe: PageThumbnails["observe"];
  onAction: (action: EditAction) => void;
  onBlankId: () => string;
}

const DRAG_TYPE = "application/x-dabang-page-id";

export const OrganizeCard = memo(function OrganizeCard(props: OrganizeCardProps) {
  const { page, index, total, thumbnail, observe, onAction, onBlankId } = props;
  const label = pageLabel(page, index);
  const isSource = page.kind === "source";

  return (
    <li
      className="organize-card"
      data-source={isSource ? page.sourcePage : "blank"}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, page.id);
        event.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes(DRAG_TYPE)) event.preventDefault();
      }}
      onDrop={(event) => {
        event.preventDefault();
        const id = event.dataTransfer.getData(DRAG_TYPE);
        if (id && id !== page.id) onAction({ type: "move", id, toIndex: index });
      }}
    >
      <span className="organize-thumb" data-page={isSource ? page.sourcePage : undefined} ref={isSource ? observe : undefined}>
        <PageThumb state={thumbnail} rotation={page.rotationDelta} blank={!isSource} />
      </span>
      <span className="organize-meta">
        <b>{index + 1}</b>
        <small>{isSource ? `原 ${page.sourcePage}` : "空白"}</small>
      </span>
      <div className="organize-actions">
        <button type="button" aria-label={`将${label}左转 90 度`} onClick={() => onAction({ type: "rotate", id: page.id, delta: -90 })}>
          ↺
        </button>
        <button type="button" aria-label={`将${label}右转 90 度`} onClick={() => onAction({ type: "rotate", id: page.id, delta: 90 })}>
          ↻
        </button>
        <button type="button" aria-label={`删除${label}`} onClick={() => onAction({ type: "remove", id: page.id })}>
          ✕
        </button>
        <details>
          <summary aria-label={`${label}的更多操作`}>⋯</summary>
          <div className="organize-more">
            <button
              type="button"
              aria-label={`在${label}后插入空白页`}
              onClick={() => onAction({ type: "insertBlankAfter", id: page.id, newId: onBlankId() })}
            >
              插入空白页
            </button>
            <button
              type="button"
              aria-label={`将${label}前移`}
              disabled={index === 0}
              onClick={() => onAction({ type: "move", id: page.id, toIndex: index - 1 })}
            >
              前移
            </button>
            <button
              type="button"
              aria-label={`将${label}后移`}
              disabled={index === total - 1}
              onClick={() => onAction({ type: "move", id: page.id, toIndex: index + 1 })}
            >
              后移
            </button>
          </div>
        </details>
      </div>
    </li>
  );
});
```

- [ ] **Step 6: 创建 `src/modes/OrganizeMode.tsx`**

```tsx
import { useCallback, useEffect, useRef, useState } from "react";
import { OrganizeCard } from "../components/OrganizeCard";
import type { PageThumbnails } from "../hooks/use-page-thumbnails";
import { describeEdit } from "../lib/edit-announcements";
import { summarizeEdits, type EditAction, type EditState } from "../lib/page-edits";

export interface OrganizeModeProps {
  state: EditState;
  dispatch: (action: EditAction) => void;
  thumbnails: PageThumbnails;
}

function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable;
}

export function OrganizeMode({ state, dispatch, thumbnails }: OrganizeModeProps) {
  const [announcement, setAnnouncement] = useState("");
  const pagesRef = useRef(state.pages);
  pagesRef.current = state.pages;

  // 稳定引用：卡片是 memo 组件，键盘监听也只注册一次。
  const perform = useCallback(
    (action: EditAction) => {
      setAnnouncement(describeEdit(pagesRef.current, action));
      dispatch(action);
    },
    [dispatch],
  );
  const blankId = useCallback(() => `blank-${crypto.randomUUID()}`, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z") return;
      if (isTextField(event.target)) return;
      event.preventDefault();
      perform({ type: event.shiftKey ? "redo" : "undo" });
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [perform]);

  const summary = summarizeEdits(state);

  return (
    <section className="pdf-organize">
      <div className="organize-toolbar">
        <button type="button" disabled={state.past.length === 0} onClick={() => perform({ type: "undo" })}>
          撤销
        </button>
        <button type="button" disabled={state.future.length === 0} onClick={() => perform({ type: "redo" })}>
          重做
        </button>
        <button type="button" disabled={state.pages.length === 0} onClick={() => perform({ type: "rotateAll", delta: 90 })}>
          全部右转 90°
        </button>
        <button type="button" onClick={() => perform({ type: "reset" })}>
          重置
        </button>
      </div>
      <p className="pdf-note">
        共 {summary.total} 页（原 {summary.original} 页）· 已旋转 {summary.rotated} 页 · 已删除 {summary.deleted} 页
      </p>
      {thumbnails.unavailable && <p className="pdf-note">无法生成预览，仍可按页码操作。</p>}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      <ol className="organize-grid">
        {state.pages.map((page, index) => (
          <OrganizeCard
            key={page.id}
            page={page}
            index={index}
            total={state.pages.length}
            thumbnail={page.kind === "source" ? thumbnails.thumbnails.get(page.sourcePage) : undefined}
            observe={thumbnails.observe}
            onAction={perform}
            onBlankId={blankId}
          />
        ))}
      </ol>
      <p className="pdf-note">复制页面时，书签、大纲等文档级结构可能不会保留。</p>
    </section>
  );
}
```

注意：测试里「共 2 页（原 3 页）· 已旋转 0 页 · 已删除 1 页」是 `textContent` 拼接，JSX 中 `{summary.total}` 等表达式之间的文字必须与上面逐字一致（含全角括号与 `·` 两侧空格）。

- [ ] **Step 7: 运行组件测试**

Run: `bun run test plugins/pdf-toolkit/src/modes/OrganizeMode.test.tsx`
Expected: 6 passed。

排障提示：若「inserts a blank page」找不到按钮，确认 happy-dom 中 `<details>` 未展开时按钮仍在 DOM 中（应当在；`querySelector` 不受 `open` 影响）。

- [ ] **Step 8: 模式注册与导出**

`src/modes/mode.ts` 整体替换为：

```ts
export type Mode = "merge" | "split" | "reorder" | "organize" | "image";

export const MODES: readonly Mode[] = ["merge", "split", "reorder", "organize", "image"];

export const MODE_LABELS: Record<Mode, string> = {
  merge: "合并",
  split: "拆分 / 提取",
  reorder: "重排 / 删除",
  organize: "页面编辑",
  image: "转图片",
};

export const EXPORT_LABELS: Record<Mode, string> = {
  merge: "导出合并结果",
  split: "导出所选页面",
  reorder: "导出重排结果",
  organize: "导出编辑结果",
  image: "导出图片",
};
```

`src/exports.ts` 追加（import 同步补齐 `toOrganizeOps`、`type EditState`、`OrganizePayload`、`OrganizeResult`）：

```ts
import { toOrganizeOps, type EditState } from "./lib/page-edits";

export async function exportOrganize(run: RunWorker, file: File, state: EditState): Promise<void> {
  if (state.pages.length === 0) throw new Error("至少要保留一页");
  const fileBytes = await file.arrayBuffer();
  const result = await run<OrganizePayload, OrganizeResult>(
    "organize",
    { fileBytes, ops: toOrganizeOps(state.pages) },
    undefined,
    [fileBytes],
  );
  download(result.bytes, buildOutputName(file.name, "已编辑"), "application/pdf");
}
```

- [ ] **Step 9: 接入外壳 `src/PdfToolkitPlugin.tsx`**

1. import 增加：`exportOrganize`（从 `./exports`）、`import { usePageEdits } from "./hooks/use-page-edits";`、`import { isDirty } from "./lib/page-edits";`、`import { OrganizeMode } from "./modes/OrganizeMode";`
2. `selectionMode` 改为只在需要时计算（organize 不走范围选择）：

```tsx
  const selectionMode = mode === "reorder" || mode === "image" ? mode : "split";
```

3. 在 `const thumbnails = ...` 之后加：

```tsx
  const edits = usePageEdits(active);
```

4. `chooseFile` 改为：

```tsx
  function chooseFile(item: PdfItem): void {
    const switching = item.id !== active?.id;
    if (
      switching &&
      edits.state &&
      isDirty(edits.state) &&
      !window.confirm("切换文件会丢弃当前的页面编辑，继续吗？")
    ) {
      return;
    }
    if (!files.choose(item)) return;
    setRangeInput(`1-${item.pageCount}`);
    setOpError(null);
  }
```

5. `exportCurrent` 中，在 `if (mode === "merge") { ... }` 块之后、`const { target, range } = requireTarget();` 之前插入：

```tsx
    if (mode === "organize") {
      if (!active || !edits.state) throw new Error("请先选择一份可用的 PDF");
      await exportOrganize(run, active.file, edits.state);
      return;
    }
```

6. `RangeSelection` 的渲染条件从 `mode !== "merge" && active && selection` 改为 `(mode === "split" || mode === "reorder" || mode === "image") && active && selection`，并在其后加入：

```tsx
        {mode === "organize" && active && edits.state && (
          <OrganizeMode state={edits.state} dispatch={edits.dispatch} thumbnails={thumbnails} />
        )}
```

7. hero 标题改为 `PDF 合并、拆分、页面编辑与转图片`。

- [ ] **Step 10: 更新护栏测试 `src/PdfToolkitPlugin.test.tsx`**

- 第一条用例的期望 tab 列表改为 `["合并", "拆分 / 提取", "重排 / 删除", "页面编辑", "转图片"]`。
- 追加用例：

```tsx
  it("exports page edits through the organize worker call", async () => {
    runMock.mockImplementation(async (type: string) => {
      if (type === "probe") return { pageCount: 3 };
      if (type === "organize") return { bytes: new Uint8Array([1]) };
      throw new Error(`unexpected worker call: ${type}`);
    });
    const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:out");
    const revokeUrl = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    // happy-dom 会对带 href 的 <a>.click() 发起真实导航，下载在这里只需被触发、不需被执行。
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const host = mount();
    await dropFiles(host, [pdf("scan.pdf")]);
    act(() => tab(host, "页面编辑").click());
    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="删除第 2 页"]')?.click());
    const exportButton = host.querySelector<HTMLButtonElement>(".pdf-actionbar > button");
    expect(exportButton?.textContent).toBe("导出编辑结果");
    await act(async () => exportButton?.click());
    await flush();
    expect(runMock).toHaveBeenCalledWith(
      "organize",
      expect.objectContaining({
        ops: [
          { kind: "source", sourcePage: 1, rotationDelta: 0 },
          { kind: "source", sourcePage: 3, rotationDelta: 0 },
        ],
      }),
      undefined,
      expect.any(Array),
    );
    expect(anchorClick).toHaveBeenCalledTimes(1);
    createUrl.mockRestore();
    revokeUrl.mockRestore();
    anchorClick.mockRestore();
  });

  it("asks before switching files with unsaved page edits", async () => {
    // happy-dom 未实现 window.confirm，只能整体 stub。
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    const host = mount();
    await dropFiles(host, [pdf("a.pdf"), pdf("b.pdf")]);
    act(() => tab(host, "页面编辑").click());
    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="删除第 1 页"]')?.click());
    const radios = host.querySelectorAll<HTMLInputElement>('.pdf-list input[type="radio"]');
    act(() => radios[1].click());
    expect(confirm).toHaveBeenCalledWith("切换文件会丢弃当前的页面编辑，继续吗？");
    expect(radios[0].checked).toBe(true);
    vi.unstubAllGlobals();
  });
```

- [ ] **Step 11: 样式与 manifest**

`src/styles.css`，在 `@scope (.pdf-tool) { ... }` 块内（`.pdf-note` 规则之前）追加：

```css
  .organize-toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .organize-toolbar button,
  .organize-actions button,
  .organize-actions summary {
    padding: 0.35rem 0.6rem;
    border: 1px solid var(--line);
    border-radius: 0.45rem;
    color: var(--ink);
    background: var(--surface);
    cursor: pointer;
  }
  .organize-toolbar button:disabled,
  .organize-actions button:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .organize-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
    gap: 0.75rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  @media (max-width: 520px) {
    .organize-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  .organize-card {
    display: grid;
    gap: 0.35rem;
    padding: 0.45rem;
    border: 1px solid var(--line);
    border-radius: 0.6rem;
    background: var(--paper);
  }
  .organize-card:focus-within {
    border-color: var(--green);
  }
  .organize-meta {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    font-size: 0.78rem;
  }
  .organize-meta small {
    color: var(--muted);
  }
  .organize-actions {
    position: relative;
    display: flex;
    gap: 0.25rem;
  }
  .organize-actions details {
    margin-left: auto;
  }
  .organize-actions summary {
    list-style: none;
  }
  .organize-more {
    position: absolute;
    z-index: 2;
    right: 0;
    display: grid;
    gap: 0.25rem;
    margin-top: 0.25rem;
    padding: 0.35rem;
    border: 1px solid var(--line);
    border-radius: 0.5rem;
    background: var(--surface);
    box-shadow: 0 6px 18px #0000001a;
    white-space: nowrap;
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
```

`manifest.json` 的 `description` 改为（逐字）：

```
在浏览器内合并、拆分、重排、旋转、删除 PDF 页面并预览缩略图，或按指定 DPI 转成图片，文件不出设备，支持多份导出为 ZIP。
```

- [ ] **Step 12: 全量验证**

Run: `bun run test plugins/pdf-toolkit && bun run test apps/studio && bun --filter @repo/plugin-pdf-toolkit typecheck && bun studio:build`
Expected: 全部通过。`apps/studio` 测试覆盖 manifest 解析与首页目录，确认描述变更未破坏它们。

Run: `wc -l plugins/pdf-toolkit/src/*.tsx plugins/pdf-toolkit/src/*/*.ts plugins/pdf-toolkit/src/*/*.tsx | sort -n | tail -5`
Expected: 最大文件 ≤ 400 行，`PdfToolkitPlugin.tsx` ≤ 300 行。若外壳超出，把 `<header className="pdf-hero">` 与 tab `<nav>` 提取为 `components/ToolHeader.tsx`（props：`mode`、`onMode`），不要压缩代码格式来凑行数。

- [ ] **Step 13: 提交**

```bash
git add plugins/pdf-toolkit
git commit -m "feat: add visual page organizer mode to pdf-toolkit"
```

---

## Task 9: 浏览器验证记录

真实浏览器才能覆盖 pdf.js 渲染、`/Rotate` 朝向、内存与性能。本任务产出一份记录文档，**所有数据来自实测**，不得估算。

**Files:**
- Create: `specs/014-pdf-page-tools/browser-verification.md`

- [ ] **Step 1: 生成测试用 PDF**

在仓库根目录执行（文件写入临时目录，不入库）：

```bash
mkdir -p /tmp/pdf-014 && cat > /tmp/pdf-014/make.ts <<'EOF'
import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";

async function write(name: string, build: (doc: PDFDocument) => Promise<void>) {
  const doc = await PDFDocument.create();
  await build(doc);
  await Bun.write(`/tmp/pdf-014/${name}`, await doc.save());
}

await write("200-pages.pdf", async (doc) => {
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  for (let i = 1; i <= 200; i += 1) {
    const page = doc.addPage([595, 842]);
    page.drawRectangle({ x: 40, y: 40, width: 515, height: 762, color: rgb((i % 7) / 7, 0.6, 0.8) });
    page.drawText(String(i), { x: 220, y: 380, size: 120, font });
  }
});

await write("rotated-scan.pdf", async (doc) => {
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  for (let i = 1; i <= 3; i += 1) {
    const page = doc.addPage([842, 595]);
    page.drawText(`UP ${i}`, { x: 60, y: 480, size: 72, font });
    if (i === 2) page.setRotation(degrees(90));
  }
});
EOF
bun --cwd plugins/pdf-toolkit /tmp/pdf-014/make.ts && ls -la /tmp/pdf-014
```

Expected: 生成 `200-pages.pdf` 与 `rotated-scan.pdf`。

- [ ] **Step 2: 生产构建下验证**

Run: `bun studio:build && bun --filter @repo/studio preview`，在 Chrome 打开预览地址的 `/pdf-toolkit`。逐项执行并记录：

| # | 操作 | 记录 |
|---|---|---|
| V1 | 拖入 `200-pages.pdf`，切到「页面编辑」。Performance 面板录制从切换 tab 到首屏缩略图出现 | 首张缩略图出现耗时（ms），PERF-001 要求 < 2000 |
| V2 | 录制期间快速滚动到底再回顶 | 最长任务（ms），PERF-003 要求 < 200 |
| V3 | 滚动到底后 Memory 面板取 JS heap 与 `performance.memory` | 数值 |
| V4 | 拖入 `rotated-scan.pdf`：第 2 页缩略图朝向 | 是否与系统阅读器一致 |
| V5 | 第 2 页右转一次、第 1 页后插入空白页、删除第 3 页，导出；用系统阅读器打开 | 页数 3；第 2 页朝向与预览一致；空白页与第 1 页同尺寸 |
| V6 | 只用键盘：Tab 到第 1 页卡片 → 右转 → 删除 → Ctrl+Z → 导出 | 是否全程可完成，屏幕阅读器（或 DevTools Accessibility 面板）播报内容 |
| V7 | 在 `200-pages.pdf` 与另一文件间切换（有编辑时确认框出现） | 确认框文案；切换后 Memory 面板 heap 是否回落；旧 blob URL 访问是否失效 |
| V8 | Network 面板全程 | 是否仅有同源请求（`/_studio/assets/`、`/_studio/pdfjs/`） |
| V9 | 「拆分 / 提取」「重排 / 删除」「转图片」三模式各点一次缩略图网格并导出 | 行为与 008 一致 |
| V10 | Safari（若可用）打开同一页面 | OQ-001：缩略图 blob 的 MIME（DevTools 中查看 img src 对应资源类型） |

- [ ] **Step 3: 写 `specs/014-pdf-page-tools/browser-verification.md`**

结构参照 `specs/013-image-watermark/browser-verification.md`：顶部写环境（日期、浏览器与版本、OS、机器型号、构建 commit），然后 V1–V10 表格填实测值与「通过 / 未通过」，最后逐条回答 spec 的 OQ-001 ~ OQ-004。任一项未通过，**不要改文档掩盖**——在文档中记录，并回到对应任务修复后重测。

- [ ] **Step 4: 提交**

```bash
git add specs/014-pdf-page-tools/browser-verification.md
git commit -m "docs: record browser verification for 014 pdf page tools"
```

---

## Spec 覆盖对照

| Spec 条目 | 任务 |
|---|---|
| FR-001 所有网格显示缩略图 | T5（split / reorder / image）、T8（organize） |
| FR-002 懒渲染 / 视口 | T5 `use-page-thumbnails` |
| FR-003 串行 + 让出 + 视口优先 | T4 |
| FR-004 切换文件取消、revoke、destroy | T5 hook 清理函数；T9 V7 |
| FR-005 单页失败占位 | T5 `PageThumb`、`PageGrid.test` |
| FR-006 缩略图前可交互 | T5 骨架占位 |
| FR-010 页面编辑 tab | T8 |
| FR-011 卡片六个操作 + aria-label | T8 `OrganizeCard` |
| FR-012 拖拽增强，无新依赖 | T8 `OrganizeCard` 原生 DnD |
| FR-013 撤销 / 重做 / 全部右转 / 重置 + 快捷键 | T6 reducer、T8 `OrganizeMode` |
| FR-014 CSS 旋转预览 | T5 `PageThumb` |
| FR-015 空白页卡片 | T5 `PageThumb blank`、T8 |
| FR-016 至少一页 | T7 `organizePdf`、T8 `exportOrganize` |
| FR-017 文件名 | T8 `buildOutputName("已编辑")` |
| FR-018 切换确认、历史清空 | T8 `usePageEdits`、`chooseFile` |
| PERF-001 / 003 | T9 V1 / V2 |
| PERF-002 尺寸与编码 | T5 `thumbnail-size`、`thumbnail-renderer` |
| PERF-004 编辑不解析 PDF | T6 纯 reducer |
| PERF-005 pdf.js 按需加载 | T5 动态 import + `wantsThumbnails`；Step 14 构建检查 |
| 决策 1 主线程渲染 | T5 |
| 决策 2 渲染器 / 调度器分离、共享层提取 | T3、T4、T5 |
| 决策 3 不可变编辑模型 | T6 |
| 决策 4 旋转叠加 | T7 测试「adds rotation on top」 |
| 决策 5 空白页尺寸 | T7 测试「swaps blank page dimensions」 |
| 决策 6 Worker 协议 | T6 protocol、T7 worker |
| 决策 7 拆分外壳 | T1、T2 |
| 浏览器验证 / OQ | T9 |
