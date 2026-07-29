# Video Crop Canvas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `plugins/video-resize` 的主交互从三模式表单换成直接操作的裁切画布：预览视频、拖动定位、滚轮缩放，输出框外的部分被裁掉。

**Architecture:** 取景状态是与输出框解耦的 `{zoom, centerX, centerY}`，存在插件里、按队列项 id 索引。所有换算集中在一个无 DOM 依赖的纯函数模块 `crop-view.ts`，画布组件只负责把指针事件喂给它。`viewToLayout` 从 `viewToCrop` 的结果反推，使预览与导出在结构上不可能漂移。

**Tech Stack:** Bun workspaces、TypeScript、React 19、mediabunny 1.51（`Conversion` 的 `crop` 选项）、Vitest + happy-dom。

## Global Constraints

- 单文件 <800 行；逻辑函数 <50 行（JSX render body 豁免，但不得为凑数字把 JSX 拆成微组件）；无深嵌套（>4 层）。
- 不可变更新：一律返回新对象，禁止原地改。
- 避免 `any`；组件 props 用具名 `type`，不用 `React.FC`。
- 不引入 `@testing-library/*`；React hook/组件测试用 `createRoot` + `act` + Harness，范式见 `packages/plugin-sdk/src/use-plugin-worker.test.tsx`。
- 不新增运行时依赖。手势自行实现，不引入手势库。
- 所有面向用户的文案为简体中文。
- **测试命令是 `bun run test`，不是 `bun test`**——后者被 Bun 内建 runner 遮蔽，会报 13 个假失败。聚焦运行用 `bun vitest run <path>`。
- 提交信息格式 `<type>: <description>`，不加署名。

## File Structure

| 文件 | 职责 |
|---|---|
| `packages/video-core/src/convert/plan.ts` | `ConversionRequest`/`ConversionPlan` 增加 `crop?: CropRectangle` |
| `packages/video-core/src/convert/convert.ts` | 把 `plan.crop` 透传给 `Conversion.init` |
| `packages/video-core/index.ts` | 重导出 mediabunny 的 `CropRectangle` 类型 |
| `plugins/video-resize/src/lib/crop-view.ts` | ★ `CropView` + `viewToCrop` / `viewToLayout` / `panBy` / `zoomAt` / 钳制。纯函数 |
| `plugins/video-resize/src/lib/frame-settings.ts` | 由 `resize-plan.ts` 改名，去掉 `fit` |
| `plugins/video-resize/src/CropCanvas.tsx` | 画布：`<video>` + 指针/滚轮/键盘手势 |
| `plugins/video-resize/src/VideoResizePlugin.tsx` | 组装：画布 + 队列选中 + 降级后的设置面板 |
| `plugins/video-resize/src/styles.css` | 画布与队列选中态样式 |

---

## Task 1: core 支持 crop 透传

**Files:**
- Modify: `packages/video-core/src/convert/plan.ts`
- Modify: `packages/video-core/src/convert/convert.ts`
- Modify: `packages/video-core/index.ts`
- Test: `packages/video-core/src/convert/plan.test.ts`

**Interfaces:**
- Consumes: 现有 `ConversionRequest` / `ConversionPlan` / `pickOutputPlan` / `convertVideo`
- Produces: `ConversionRequest.crop?: CropRectangle`；`ConversionPlan.crop?: CropRectangle`；从 `@repo/video-core` 重导出的 `CropRectangle` 类型

- [ ] **Step 1: 写失败测试**

在 `packages/video-core/src/convert/plan.test.ts` 末尾追加：

```ts
describe("pickOutputPlan: crop", () => {
  it("passes a crop rectangle through to the plan untouched", async () => {
    const crop = { left: 100, top: 50, width: 800, height: 600 };
    const { plan } = await pickOutputPlan(
      request({ crop, target: { width: 800, height: 600, fit: "fill" } }),
      source,
      "clip.mp4",
      allowAll,
    );
    expect(plan.crop).toEqual(crop);
  });

  it("leaves crop undefined when the request has none", async () => {
    const { plan } = await pickOutputPlan(
      request(),
      source,
      "clip.mp4",
      allowAll,
    );
    expect(plan.crop).toBeUndefined();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run packages/video-core/src/convert/plan.test.ts`
Expected: FAIL — `plan.crop` 是 `undefined`，第一个用例不通过

- [ ] **Step 3: 在 plan.ts 加字段**

`ConversionRequest` 加：

```ts
  /**
   * Optional rectangular region of the SOURCE to keep, in source display pixels.
   * mediabunny clamps it to the source's own dimensions, so it can never be used
   * to pad — only to crop. Applied before the resize to `target`.
   */
  crop?: CropRectangle;
```

`ConversionPlan` 加同样的 `crop?: CropRectangle;`。两处都要 `import type { CropRectangle } from "mediabunny";`。

`pickOutputPlan` 内部：把 `request.crop` 原样带进它构造的每一个 plan 对象。它已经有一个 `dimensions` 变量用于展开，照同样的写法加一个：

```ts
  const cropOption = request.crop ? { crop: request.crop } : {};
```

然后在 `buildWebmPlan` 的返回值与 mp4 分支的 plan 字面量里展开 `...cropOption`。注意 `crop` 是 `ConversionPlan` 的顶层字段，不在 `video` 里。

- [ ] **Step 4: 在 convert.ts 透传**

`convertVideo` 里 `Conversion.init` 的调用改为：

```ts
  const conversion = await Conversion.init({
    input,
    output,
    video: plan.video,
    audio: plan.audio,
    ...(plan.crop ? { crop: plan.crop } : {}),
  });
```

mediabunny 的 `crop` 在 `Conversion.init` 的顶层选项上（不是 `video` 里），类型为 `CropRectangle`。

- [ ] **Step 5: 补 index.ts 重导出**

```ts
export type { CropRectangle } from "mediabunny";
```

- [ ] **Step 6: 运行测试确认通过**

Run: `bun vitest run packages/video-core/src/convert/plan.test.ts && bun --filter @repo/video-core typecheck`
Expected: 全部 PASS，typecheck 无错误

- [ ] **Step 7: 提交**

```bash
git add packages/video-core
git commit -m "feat(video-core): support an optional crop rectangle in conversions"
```

---

## Task 2: `crop-view.ts` 的求解核心

**Files:**
- Create: `plugins/video-resize/src/lib/crop-view.ts`
- Test: `plugins/video-resize/src/lib/crop-view.test.ts`

**Interfaces:**
- Consumes: `CropRectangle`（Task 1 从 `@repo/video-core` 导出）
- Produces:
  - `type CropView = { zoom: number; centerX: number; centerY: number }`
  - `type Size = { width: number; height: number }`
  - `type Layout = { width: number; height: number; left: number; top: number }`
  - `const DEFAULT_CROP_VIEW: CropView`
  - `const MIN_ZOOM = 1`、`const MAX_ZOOM = 8`
  - `clampView(view: CropView, frame: Size, source: Size): CropView`
  - `viewToCrop(view: CropView, frame: Size, source: Size): CropRectangle`
  - `viewToLayout(view: CropView, frame: Size, source: Size): Layout`

**这是本切片的正确性核心。** 预览与导出必须一致，而唯一能保证这点的是让 `viewToLayout` 从 `viewToCrop` 的结果反推，而不是各算各的。

- [ ] **Step 1: 写失败测试**

`plugins/video-resize/src/lib/crop-view.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import {
  DEFAULT_CROP_VIEW,
  MAX_ZOOM,
  clampView,
  viewToCrop,
  viewToLayout,
  type CropView,
  type Size,
} from "./crop-view";

const landscape: Size = { width: 1920, height: 1080 };
const portrait: Size = { width: 1080, height: 1920 };
const square: Size = { width: 1000, height: 1000 };

const portraitFrame: Size = { width: 1080, height: 1920 };
const landscapeFrame: Size = { width: 1920, height: 1080 };
const squareFrame: Size = { width: 1080, height: 1080 };

describe("viewToCrop: default view is centred cover", () => {
  it("crops the sides of a landscape source for a portrait frame", () => {
    // 1920x1080 into 9:16 at zoom 1: the height is the limiting side, so the
    // full height is kept and the width becomes 1080 * (1080/1920) = 607.5.
    const crop = viewToCrop(DEFAULT_CROP_VIEW, portraitFrame, landscape);
    expect(crop.height).toBe(1080);
    expect(crop.width).toBe(608);
    expect(crop.top).toBe(0);
    expect(crop.left).toBe(656); // (1920 - 608) / 2
  });

  it("crops the top and bottom of a portrait source for a landscape frame", () => {
    const crop = viewToCrop(DEFAULT_CROP_VIEW, landscapeFrame, portrait);
    expect(crop.width).toBe(1080);
    expect(crop.height).toBe(608);
    expect(crop.left).toBe(0);
    expect(crop.top).toBe(656);
  });

  it("keeps the whole frame when source and frame share an aspect ratio", () => {
    const crop = viewToCrop(DEFAULT_CROP_VIEW, squareFrame, square);
    expect(crop).toEqual({ left: 0, top: 0, width: 1000, height: 1000 });
  });
});

describe("viewToCrop: invariants", () => {
  const cases: Array<{ frame: Size; source: Size; label: string }> = [
    { frame: portraitFrame, source: landscape, label: "landscape -> portrait" },
    { frame: landscapeFrame, source: portrait, label: "portrait -> landscape" },
    { frame: squareFrame, source: landscape, label: "landscape -> square" },
    { frame: squareFrame, source: portrait, label: "portrait -> square" },
    { frame: portraitFrame, source: square, label: "square -> portrait" },
  ];

  for (const { frame, source, label } of cases) {
    for (const zoom of [1, 1.5, 3, MAX_ZOOM]) {
      for (const [cx, cy] of [
        [0.5, 0.5],
        [0, 0],
        [1, 1],
        [0.2, 0.8],
      ]) {
        it(`${label} @ zoom ${zoom} centre ${cx},${cy} stays inside the source`, () => {
          const view = clampView({ zoom, centerX: cx, centerY: cy }, frame, source);
          const crop = viewToCrop(view, frame, source);
          expect(crop.left).toBeGreaterThanOrEqual(0);
          expect(crop.top).toBeGreaterThanOrEqual(0);
          expect(crop.left + crop.width).toBeLessThanOrEqual(source.width);
          expect(crop.top + crop.height).toBeLessThanOrEqual(source.height);
          expect(crop.width).toBeGreaterThan(0);
          expect(crop.height).toBeGreaterThan(0);
        });

        it(`${label} @ zoom ${zoom} centre ${cx},${cy} keeps the frame aspect`, () => {
          const view = clampView({ zoom, centerX: cx, centerY: cy }, frame, source);
          const crop = viewToCrop(view, frame, source);
          const cropAspect = crop.width / crop.height;
          const frameAspect = frame.width / frame.height;
          // Rounding to integer pixels moves the ratio slightly; 1% is well
          // inside what a single-pixel rounding can cause at these sizes.
          expect(Math.abs(cropAspect - frameAspect) / frameAspect).toBeLessThan(0.01);
        });
      }
    }
  }
});

describe("clampView", () => {
  it("pins zoom to the [1, MAX_ZOOM] range", () => {
    expect(clampView({ zoom: 0.2, centerX: 0.5, centerY: 0.5 }, portraitFrame, landscape).zoom).toBe(1);
    expect(clampView({ zoom: 99, centerX: 0.5, centerY: 0.5 }, portraitFrame, landscape).zoom).toBe(MAX_ZOOM);
  });

  it("locks the centre on the axis that exactly fits at zoom 1", () => {
    // Landscape source into a portrait frame: the height fits exactly, so there
    // is no vertical freedom and centerY must stay at 0.5 whatever we ask for.
    const view = clampView({ zoom: 1, centerX: 0.9, centerY: 0.1 }, portraitFrame, landscape);
    expect(view.centerY).toBeCloseTo(0.5, 6);
    expect(view.centerX).toBeLessThan(0.9); // horizontal freedom exists, but bounded
  });

  it("allows movement on both axes once zoomed in", () => {
    const view = clampView({ zoom: 2, centerX: 0.9, centerY: 0.1 }, portraitFrame, landscape);
    expect(view.centerY).not.toBeCloseTo(0.5, 6);
  });
});

describe("viewToLayout", () => {
  it("sizes the video so the frame is exactly covered at zoom 1", () => {
    const layout = viewToLayout(DEFAULT_CROP_VIEW, portraitFrame, landscape);
    expect(layout.height).toBeCloseTo(1920, 4);
    expect(layout.width).toBeGreaterThanOrEqual(portraitFrame.width);
    expect(layout.top).toBeCloseTo(0, 4);
  });

  it("agrees with viewToCrop about which source pixels are visible", () => {
    // ★ This is the anti-drift guarantee: whatever the layout puts under the
    // frame must be exactly what the exported crop keeps.
    for (const zoom of [1, 1.7, 4]) {
      for (const [cx, cy] of [
        [0.5, 0.5],
        [0.15, 0.85],
      ]) {
        const view = clampView({ zoom, centerX: cx, centerY: cy }, portraitFrame, landscape);
        const crop = viewToCrop(view, portraitFrame, landscape);
        const layout = viewToLayout(view, portraitFrame, landscape);
        const scale = layout.width / landscape.width;
        expect(-layout.left / scale).toBeCloseTo(crop.left, 0);
        expect(-layout.top / scale).toBeCloseTo(crop.top, 0);
        expect(portraitFrame.width / scale).toBeCloseTo(crop.width, 0);
        expect(portraitFrame.height / scale).toBeCloseTo(crop.height, 0);
      }
    }
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run plugins/video-resize/src/lib/crop-view.test.ts`
Expected: FAIL — `Failed to resolve import "./crop-view"`

- [ ] **Step 3: 实现 crop-view.ts**

```ts
import type { CropRectangle } from "@repo/video-core";

// Framework-free framing math. No DOM, no React — everything the canvas can get
// wrong lives here so it can be pinned down by tests.

export type Size = {
  width: number;
  height: number;
};

// Framing state, deliberately independent of the output frame: `zoom` is
// relative to "exactly covers the frame" and the centre is normalised to the
// source. Switching the output ratio therefore re-solves rather than resets.
export type CropView = {
  zoom: number; // >= 1; 1 means the source exactly covers the frame
  centerX: number; // 0..1, normalised position in the source
  centerY: number;
};

export type Layout = {
  width: number; // CSS px for the <video> element
  height: number;
  left: number; // CSS px offset of the video's top-left from the frame's
  top: number;
};

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 8;

export const DEFAULT_CROP_VIEW: CropView = {
  zoom: MIN_ZOOM,
  centerX: 0.5,
  centerY: 0.5,
};

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

// Displayed pixels per source pixel at which the source exactly covers the
// frame. Zooming multiplies this.
function coverScale(frame: Size, source: Size): number {
  return Math.max(frame.width / source.width, frame.height / source.height);
}

function effectiveScale(view: CropView, frame: Size, source: Size): number {
  return coverScale(frame, source) * clamp(view.zoom, MIN_ZOOM, MAX_ZOOM);
}

export function clampView(view: CropView, frame: Size, source: Size): CropView {
  const zoom = clamp(view.zoom, MIN_ZOOM, MAX_ZOOM);
  const scale = coverScale(frame, source) * zoom;
  // Half the visible region, normalised — the centre cannot come closer to an
  // edge than this without the crop leaving the source.
  const halfX = frame.width / scale / 2 / source.width;
  const halfY = frame.height / scale / 2 / source.height;
  return {
    zoom,
    centerX: clamp(view.centerX, halfX, 1 - halfX),
    centerY: clamp(view.centerY, halfY, 1 - halfY),
  };
}

export function viewToCrop(
  view: CropView,
  frame: Size,
  source: Size,
): CropRectangle {
  const safe = clampView(view, frame, source);
  const scale = effectiveScale(safe, frame, source);
  const width = Math.min(source.width, Math.round(frame.width / scale));
  const height = Math.min(source.height, Math.round(frame.height / scale));
  const left = Math.round(
    clamp(safe.centerX * source.width - width / 2, 0, source.width - width),
  );
  const top = Math.round(
    clamp(safe.centerY * source.height - height / 2, 0, source.height - height),
  );
  return { left, top, width, height };
}

// Derived FROM viewToCrop rather than computed alongside it, so the preview and
// the export cannot drift apart.
export function viewToLayout(
  view: CropView,
  frame: Size,
  source: Size,
): Layout {
  const crop = viewToCrop(view, frame, source);
  const scale = frame.width / crop.width;
  return {
    width: source.width * scale,
    height: source.height * scale,
    left: -crop.left * scale,
    top: -crop.top * scale,
  };
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run plugins/video-resize/src/lib/crop-view.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add plugins/video-resize/src/lib/crop-view.ts plugins/video-resize/src/lib/crop-view.test.ts
git commit -m "feat(video-resize): add pure framing math for the crop canvas"
```

---

## Task 3: 手势换算 `panBy` / `zoomAt`

**Files:**
- Modify: `plugins/video-resize/src/lib/crop-view.ts`
- Modify: `plugins/video-resize/src/lib/crop-view.test.ts`

**Interfaces:**
- Consumes: Task 2 的全部导出
- Produces:
  - `panBy(view: CropView, dx: number, dy: number, frame: Size, source: Size): CropView`
  - `zoomAt(view: CropView, nextZoom: number, anchor: { x: number; y: number }, frame: Size, source: Size): CropView`

`dx`/`dy` 是指针在画布上的位移（CSS 像素，向右/向下为正）。`anchor` 是指针相对输出框左上角的位置。

- [ ] **Step 1: 写失败测试**

追加到 `crop-view.test.ts`：

```ts
import { panBy, zoomAt } from "./crop-view";

describe("panBy", () => {
  it("moves the visible region opposite to the drag direction", () => {
    // Dragging the video right reveals source pixels further LEFT.
    const start = clampView({ zoom: 2, centerX: 0.5, centerY: 0.5 }, portraitFrame, landscape);
    const moved = panBy(start, 100, 0, portraitFrame, landscape);
    expect(moved.centerX).toBeLessThan(start.centerX);
  });

  it("is reversible within the clamped range", () => {
    const start = clampView({ zoom: 3, centerX: 0.5, centerY: 0.5 }, portraitFrame, landscape);
    const there = panBy(start, 40, 25, portraitFrame, landscape);
    const back = panBy(there, -40, -25, portraitFrame, landscape);
    expect(back.centerX).toBeCloseTo(start.centerX, 6);
    expect(back.centerY).toBeCloseTo(start.centerY, 6);
  });

  it("cannot push the crop outside the source", () => {
    const start = clampView({ zoom: 1.2, centerX: 0.5, centerY: 0.5 }, portraitFrame, landscape);
    const shoved = panBy(start, -100000, -100000, portraitFrame, landscape);
    const crop = viewToCrop(shoved, portraitFrame, landscape);
    expect(crop.left + crop.width).toBeLessThanOrEqual(landscape.width);
    expect(crop.top + crop.height).toBeLessThanOrEqual(landscape.height);
  });

  it("does not move on an axis that has no freedom", () => {
    const start = clampView(DEFAULT_CROP_VIEW, portraitFrame, landscape);
    const moved = panBy(start, 0, 500, portraitFrame, landscape);
    expect(moved.centerY).toBeCloseTo(0.5, 6);
  });
});

describe("zoomAt", () => {
  it("keeps the source pixel under the anchor in place", () => {
    const frame = portraitFrame;
    const source = landscape;
    const start = clampView({ zoom: 1.5, centerX: 0.5, centerY: 0.5 }, frame, source);
    const anchor = { x: 200, y: 400 };

    const cropBefore = viewToCrop(start, frame, source);
    const scaleBefore = frame.width / cropBefore.width;
    const sourceUnderAnchor = {
      x: cropBefore.left + anchor.x / scaleBefore,
      y: cropBefore.top + anchor.y / scaleBefore,
    };

    const zoomed = zoomAt(start, 3, anchor, frame, source);
    const cropAfter = viewToCrop(zoomed, frame, source);
    const scaleAfter = frame.width / cropAfter.width;
    const sourceUnderAnchorAfter = {
      x: cropAfter.left + anchor.x / scaleAfter,
      y: cropAfter.top + anchor.y / scaleAfter,
    };

    // Within a source pixel — integer rounding of the crop rect moves it slightly.
    expect(sourceUnderAnchorAfter.x).toBeCloseTo(sourceUnderAnchor.x, 0);
    expect(sourceUnderAnchorAfter.y).toBeCloseTo(sourceUnderAnchor.y, 0);
  });

  it("clamps the requested zoom", () => {
    const start = clampView(DEFAULT_CROP_VIEW, portraitFrame, landscape);
    const anchor = { x: 0, y: 0 };
    expect(zoomAt(start, 0.1, anchor, portraitFrame, landscape).zoom).toBe(MIN_ZOOM);
    expect(zoomAt(start, 999, anchor, portraitFrame, landscape).zoom).toBe(MAX_ZOOM);
  });

  it("re-centres when zooming back out to 1", () => {
    const start = clampView({ zoom: 4, centerX: 0.2, centerY: 0.8 }, portraitFrame, landscape);
    const out = zoomAt(start, 1, { x: 540, y: 960 }, portraitFrame, landscape);
    // At zoom 1 the vertical axis has no freedom, so it must land back at 0.5.
    expect(out.centerY).toBeCloseTo(0.5, 6);
  });
});
```

需要在测试文件顶部的 import 里补上 `MIN_ZOOM`。

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run plugins/video-resize/src/lib/crop-view.test.ts`
Expected: FAIL — `panBy` / `zoomAt` 未导出

- [ ] **Step 3: 实现**

追加到 `crop-view.ts`：

```ts
// Dragging the video by (dx, dy) CSS px moves the visible source region the
// other way, by that many source pixels at the current scale.
export function panBy(
  view: CropView,
  dx: number,
  dy: number,
  frame: Size,
  source: Size,
): CropView {
  const scale = effectiveScale(view, frame, source);
  return clampView(
    {
      zoom: view.zoom,
      centerX: view.centerX - dx / scale / source.width,
      centerY: view.centerY - dy / scale / source.height,
    },
    frame,
    source,
  );
}

// Zoom about a point, keeping whatever source pixel sits under `anchor` under
// it afterwards. `anchor` is in CSS px relative to the frame's top-left.
export function zoomAt(
  view: CropView,
  nextZoom: number,
  anchor: { x: number; y: number },
  frame: Size,
  source: Size,
): CropView {
  const before = clampView(view, frame, source);
  const scaleBefore = effectiveScale(before, frame, source);
  const cropBefore = viewToCrop(before, frame, source);

  const sourceX = cropBefore.left + anchor.x / scaleBefore;
  const sourceY = cropBefore.top + anchor.y / scaleBefore;

  const zoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
  const scaleAfter = coverScale(frame, source) * zoom;
  const width = frame.width / scaleAfter;
  const height = frame.height / scaleAfter;
  const left = sourceX - anchor.x / scaleAfter;
  const top = sourceY - anchor.y / scaleAfter;

  return clampView(
    {
      zoom,
      centerX: (left + width / 2) / source.width,
      centerY: (top + height / 2) / source.height,
    },
    frame,
    source,
  );
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run plugins/video-resize/src/lib/crop-view.test.ts && bun --filter @repo/plugin-video-resize typecheck`
Expected: 全部 PASS

- [ ] **Step 5: 提交**

```bash
git add plugins/video-resize/src/lib
git commit -m "feat(video-resize): add pan and anchored-zoom gesture math"
```

---

## Task 4: `resize-plan.ts` → `frame-settings.ts`，去掉 `fit`

**Files:**
- Rename: `plugins/video-resize/src/lib/resize-plan.ts` → `frame-settings.ts`
- Rename: `plugins/video-resize/src/lib/resize-plan.test.ts` → `frame-settings.test.ts`
- Modify: `plugins/video-resize/src/VideoResizePlugin.tsx`（仅更新 import 与类型名，使其继续编译）

**Interfaces:**
- Consumes: `@repo/video-core` 的 `ratioDimensions` / `scaleDimensions` / `toEven` / `ConversionRequest` / `QualityLevel` / `SourceInfo`
- Produces:
  - `type FrameSettings`（由 `ResizeSettings` 改名，三个变体都去掉 `fit`）
  - `frameSettingsError(settings: FrameSettings, source?: SourceInfo): string | null`（由 `resizeSettingsError` 改名）
  - `resolveFrame(settings: FrameSettings, source: SourceInfo): { width: number; height: number }`（由 `resolveTarget` 改名，不再返回 `fit`）
  - `toConversionRequest(settings, output, quality, source, crop?): ConversionRequest`
  - `Ratio` / `OutputChoice` / `RATIO_OPTIONS` / `SHORT_SIDE_OPTIONS` / `MIN_DIMENSION` / `MAX_DIMENSION` / `MIN_PERCENT` / `MAX_PERCENT` 原样保留

**为什么改名：** 这个模块现在只决定输出框的尺寸，取景由 `crop-view.ts` 负责。叫 `resize-plan` 会让人以为它还管缩放策略。

- [ ] **Step 1: 用 git mv 改名，保留历史**

```bash
git mv plugins/video-resize/src/lib/resize-plan.ts plugins/video-resize/src/lib/frame-settings.ts
git mv plugins/video-resize/src/lib/resize-plan.test.ts plugins/video-resize/src/lib/frame-settings.test.ts
```

- [ ] **Step 2: 改测试文件（先红）**

在 `frame-settings.test.ts` 中：
- import 路径改为 `./frame-settings`，`resizeSettingsError` → `frameSettingsError`，`resolveTarget` → `resolveFrame`，`ResizeSettings` → `FrameSettings`
- 删除所有 fixture 里的 `fit: "cover"` / `fit: "contain"` / `fit: "fill"` 字段
- 删除断言 `fit` 的用例：「carries the chosen fit through」整个删掉；`resolveFrame` 的期望值从 `{ width, height, fit }` 改为 `{ width, height }`
- `toConversionRequest` 的两个用例：`request.target` 的期望从 `{ width: 960, height: 540, fit: "fill" }` 改为 `{ width: 960, height: 540, fit: "fill" }` —— **保持不变**，因为 `toConversionRequest` 仍要给 core 一个带 `fit` 的 target；`fit` 恒为 `"fill"`（spec FR-009）
- 追加一个新用例：

```ts
it("passes a crop rectangle through when given one", () => {
  const crop = { left: 10, top: 20, width: 300, height: 400 };
  const request = toConversionRequest(
    { mode: "scale", percent: 50 },
    "source",
    "medium",
    source,
    crop,
  );
  expect(request.crop).toEqual(crop);
});

it("omits crop when none is given", () => {
  const request = toConversionRequest(
    { mode: "scale", percent: 50 },
    "source",
    "medium",
    source,
  );
  expect(request.crop).toBeUndefined();
});
```

- [ ] **Step 3: 运行测试确认失败**

Run: `bun vitest run plugins/video-resize/src/lib/frame-settings.test.ts`
Expected: FAIL — 旧的导出名不存在

- [ ] **Step 4: 改实现**

在 `frame-settings.ts` 中：
- `ResizeSettings` → `FrameSettings`，三个变体删掉 `fit` 字段；顶部注释改为说明它只决定输出框尺寸
- 删掉 `FitMode` 的 import
- `resizeSettingsError` → `frameSettingsError`（逻辑完全不变）
- `resolveTarget` → `resolveFrame`，返回类型改为 `{ width: number; height: number }`，三个分支都不再带 `fit`
- `toConversionRequest` 增加第五个可选参数并组装 `fit: "fill"`：

```ts
export function toConversionRequest(
  settings: FrameSettings,
  output: OutputChoice,
  quality: QualityLevel,
  source: SourceInfo,
  crop?: CropRectangle,
): ConversionRequest {
  return {
    container: output,
    quality,
    // The crop already matches the frame's aspect ratio, so `fill` is exact.
    target: { ...resolveFrame(settings, source), fit: "fill" },
    ...(crop ? { crop } : {}),
  };
}
```

需要 `import type { CropRectangle } from "@repo/video-core";`。

- [ ] **Step 5: 让插件继续编译**

`VideoResizePlugin.tsx` 目前 import 的是旧名字。只做机械替换让它编译通过——真正的改造在 Task 6：
- import 路径 `./lib/resize-plan` → `./lib/frame-settings`
- `ResizeSettings` → `FrameSettings`、`resizeSettingsError` → `frameSettingsError`、`resolveTarget` → `resolveFrame`
- 删掉所有 `fit` 相关的 state、`FIT_OPTIONS` 常量、以及渲染 fit 选择器的那段 JSX
- `settings` 的 `useMemo` 里三个分支去掉 `fit`
- `renderSubline` 里用 `resolveFrame` 的地方去掉 `.fit` 的使用

- [ ] **Step 6: 全量验证**

Run: `bun run test && bun typecheck`
Expected: 全绿

- [ ] **Step 7: 提交**

```bash
git add plugins/video-resize
git commit -m "refactor(video-resize): rename resize-plan to frame-settings and drop fit"
```

---

## Task 5: `CropCanvas.tsx` 画布组件

**Files:**
- Create: `plugins/video-resize/src/CropCanvas.tsx`
- Modify: `plugins/video-resize/src/styles.css`

**Interfaces:**
- Consumes: Task 2/3 的 `CropView` / `Layout` / `viewToLayout` / `panBy` / `zoomAt` / `clampView` / `MIN_ZOOM` / `MAX_ZOOM`
- Produces:

```ts
export type CropCanvasProps = {
  file: File | null;              // null 时显示空态
  source: { width: number; height: number } | null; // 尚未探测完成时为 null
  frame: { width: number; height: number };
  view: CropView;
  disabled: boolean;              // scale 模式或不可交互状态
  disabledReason: string | null;  // 停用时显示的说明
  statusMessage: string | null;   // 「读取视频信息…」/ 错误文案
  onViewChange: (view: CropView) => void;  // 手势结束时调用一次
};

export function CropCanvas(props: CropCanvasProps): JSX.Element;
```

**性能约定（spec NFR-002）：** 手势进行中直接写 `<video>` 元素的 style，**不** 每次移动都调 `onViewChange`；手势结束（`pointerup` / `pointercancel` / 滚轮防抖 150ms）时调一次。组件内部用 ref 持有「当前正在拖的 view」，外部 prop 变化时同步回来。

- [ ] **Step 1: 写组件**

结构要点，按此实现：

1. 外层 `<div className="crop-frame">`，内联 `style={{ aspectRatio: `${frame.width} / ${frame.height}` }}`，`overflow: hidden`，`position: relative`。它的实际 CSS 宽度由 CSS 决定（见 Step 2），高度由 `aspect-ratio` 推出。
2. 内部 `<video className="crop-video" muted playsInline preload="metadata" />`，`position: absolute`，尺寸与偏移来自 `viewToLayout`。**注意 `viewToLayout` 的输出是以 `frame` 为单位的**，而 DOM 里的框是任意 CSS 宽度，所以要按 `renderedFrameWidth / frame.width` 再缩放一次。用 `ResizeObserver` 拿到实际宽度，存在 state 里。
3. `src` 用 `URL.createObjectURL(file)`，在 `useEffect` 里创建并在清理函数中 `revokeObjectURL`（spec NFR-004）。`file` 变化时重建。
4. 指针交互：`onPointerDown` 记录起点并 `setPointerCapture`；`onPointerMove` 累积位移，直接写 `videoRef.current.style`；`onPointerUp` 调 `onViewChange(finalView)` 并释放捕获。
5. 滚轮：`onWheel` 里 `event.preventDefault()`，把 `deltaY` 映射成 `nextZoom = view.zoom * (1 - deltaY / 500)`，用 `zoomAt` 求新 view，直接写样式，并用 150ms 防抖调一次 `onViewChange`。
6. 双指捏合：`pointerdown` 维护一个 `Map<pointerId, {x,y}>`；两指时按指距变化求 `nextZoom`，锚点取两指中点。
7. 键盘：容器 `tabIndex={0}`、`role="application"`、`aria-label="裁切取景区"`。方向键 `panBy(view, ±20, 0)` / `(0, ±20)`，`+`/`=` 与 `-` 调 `zoomAt(view, view.zoom * 1.2 或 / 1.2, 框中心)`。键盘每次按键都直接调 `onViewChange`（不需要防抖）。
8. 播放控制：一个按钮切换 `video.play()` / `video.pause()`，图标复用 `@repo/video-core` 的 `SparkIcon` 不合适，用一个本地的三角/双竖线 SVG。默认暂停在首帧（`preload="metadata"` + 不 autoplay）。
9. `disabled` 为真时：不绑定指针/滚轮/键盘处理，容器加 `is-disabled` class，底部显示 `disabledReason`。
10. `statusMessage` 非空时：不渲染 `<video>`，改渲染一个居中的说明块（`读取视频信息…` 或错误文案）。
11. `file === null`（队列为空或未选中）时：渲染空态提示「选择一个视频开始取景」。
12. 缩放超过源分辨率时提示：当 `viewToLayout` 算出的 `width > source.width` 时，在画布角落显示「已超过源分辨率，画质会下降」。

- [ ] **Step 2: 写样式**

追加到 `plugins/video-resize/src/styles.css` 的 `@scope (.video-tool)` 块内：

```css
  .crop-frame {
    position: relative;
    width: 100%;
    max-width: 420px;
    margin: 0 auto 16px;
    overflow: hidden;
    border-radius: 12px;
    background: #000;
    border: 1px solid var(--line);
    cursor: grab;
    touch-action: none;
  }

  .crop-frame:focus-visible {
    outline: 2px solid var(--green-dark);
    outline-offset: 2px;
  }

  .crop-frame.is-dragging {
    cursor: grabbing;
  }

  .crop-frame.is-disabled {
    cursor: default;
    opacity: 0.7;
  }

  .crop-video {
    position: absolute;
    top: 0;
    left: 0;
    transform-origin: top left;
    will-change: width, height, transform;
    pointer-events: none;
  }

  .crop-status,
  .crop-empty {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 16px;
    text-align: center;
    font-size: 13px;
    color: #fff;
    background: rgba(0, 0, 0, 0.55);
  }

  .crop-hint {
    position: absolute;
    left: 8px;
    bottom: 8px;
    padding: 4px 8px;
    font-size: 12px;
    color: #fff;
    background: rgba(0, 0, 0, 0.6);
    border-radius: 6px;
  }

  .crop-play {
    position: absolute;
    right: 8px;
    bottom: 8px;
    width: 32px;
    height: 32px;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 50%;
    color: #fff;
    background: rgba(0, 0, 0, 0.6);
    cursor: pointer;
  }

  .crop-play svg {
    width: 14px;
    height: 14px;
  }

  .queue-item.is-selected {
    border-color: var(--green-dark);
    background: var(--green-soft);
  }
```

`--line` / `--green-dark` / `--green-soft` 是 `packages/video-core/src/styles/video-core.css` 的 `:scope` 块已定义的变量；实现时对照确认，不要新造。

- [ ] **Step 3: 类型检查**

Run: `bun --filter @repo/plugin-video-resize typecheck`
Expected: 无错误

- [ ] **Step 4: 检查行数**

Run: `wc -l plugins/video-resize/src/CropCanvas.tsx`
Expected: <400 行。若逻辑函数超 50 行，抽出 helper（不要拆 JSX）。

- [ ] **Step 5: 提交**

```bash
git add plugins/video-resize/src/CropCanvas.tsx plugins/video-resize/src/styles.css
git commit -m "feat(video-resize): add the interactive crop canvas"
```

---

## Task 6: `VideoResizePlugin` 组装画布

**Files:**
- Modify: `plugins/video-resize/src/VideoResizePlugin.tsx`

**Interfaces:**
- Consumes: Task 2/3 的 `crop-view`、Task 4 的 `frame-settings`、Task 5 的 `CropCanvas`、`@repo/video-core` 的队列与 UI 组件
- Produces: 无新导出

- [ ] **Step 1: 加入选中态与逐项取景**

在组件里加两段 state：

```tsx
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [views, setViews] = useState<Record<string, CropView>>({});
```

规则：
- 队列从空变为非空时，自动选中第一项。当前选中项被移除时，选中转移到列表第一项，无项时置 `null`。
- `views[id]` 缺省即 `DEFAULT_CROP_VIEW`——不预先写入，未调整过的项永远读到默认值（spec FR-002）。
- `queue.clearAll` 时一并 `setViews({})`。
- 输出框尺寸变化时**不**重置 `views`（spec FR-003）；`viewToCrop` / `clampView` 会自动对新框重新求解并钳制。

- [ ] **Step 2: 接上画布**

```tsx
  const selected = queue.items.find((item) => item.id === selectedId) ?? null;
  const selectedSource = selected?.source ?? null;
  const frame = selectedSource && !frameSettingsError(settings, selectedSource)
    ? resolveFrame(settings, selectedSource)
    : null;

  const canvasView = selectedId ? (views[selectedId] ?? DEFAULT_CROP_VIEW) : DEFAULT_CROP_VIEW;

  const handleViewChange = useCallback((next: CropView) => {
    if (!selectedId) return;
    setViews((prev) => ({ ...prev, [selectedId]: next }));
  }, [selectedId]);
```

`CropCanvas` 的 props 按 Task 5 的类型填。`disabled` 为 `settings.mode === "scale"`，`disabledReason` 为「百分比模式按源比例整幅输出，无需取景」（spec FR-017）。`statusMessage`：`selected.status === "probing"` 时为「读取视频信息…」，`selected.status === "error"` 时为 `selected.error`，否则 `null`。

`frame` 为 `null`（源未知或设置非法）时把画布的 `frame` 传成一个占位的 `{ width: 1, height: 1 }` 并让 `statusMessage` 非空——画布在有 `statusMessage` 时不渲染 `<video>`，不会用到这个值。

- [ ] **Step 3: 导出时带上 crop**

`convert` 回调里，把该文件的取景换算成裁切矩形：

```tsx
  const convert = useCallback(
    async (file: File, callbacks: ConvertCallbacks): Promise<ConversionOutput> => {
      const source = await probeVideo(file);
      if (!source.canDecode) throw new Error(describeUndecodable(source));

      const item = queueRef.current.find((entry) => entry.file === file);
      const view = item ? (views[item.id] ?? DEFAULT_CROP_VIEW) : DEFAULT_CROP_VIEW;
      const frameSize = resolveFrame(settings, source);
      const crop = viewToCrop(view, frameSize, source);

      const request = toConversionRequest(settings, output, quality, source, crop);
      const { plan } = await pickOutputPlan(request, source, file.name);
      callbacks.onLog?.(
        `${file.name}：${source.width}×${source.height} → 裁切 ${crop.width}×${crop.height} → 输出 ${frameSize.width}×${frameSize.height}`,
      );
      return convertVideo(file, plan, callbacks);
    },
    [output, quality, settings, views],
  );
```

`queueRef` 是一个持有 `queue.items` 最新值的 ref（`useVideoQueue` 的 `convert` 只拿到 `file`，拿不到 item id）。在组件里加：

```tsx
  const queueRef = useRef(queue.items);
  queueRef.current = queue.items;
```

- [ ] **Step 4: 队列行可选中**

`VideoQueueList` 目前没有选中概念，且它的 `<li>` 不向外暴露 item id，所以选中无法从插件侧用事件委托实现——必须让组件自己提供入口。

给 `@repo/video-core` 的 `VideoQueueList` 增加两个可选 props：

```ts
  selectedId?: string | null;
  onSelect?: (id: string) => void;
```

有 `onSelect` 时，`<li>` 上加 `onClick={() => onSelect(item.id)}`、`className` 追加 `item.id === selectedId ? " is-selected" : ""`，并加 `tabIndex={0}` 与 `onKeyDown`（Enter/Space 触发选中）。没有这两个 prop 时行为与现在完全一致——`video-compress` 不传，零变化。

- [ ] **Step 5: 设置面板收缩**

删掉画布已经取代的部分：fit 选择器（Task 4 已删）。保留：模式分段控件、三种模式各自的字段、输出格式、画质、`fallbackNotice`、开始/清空按钮、本地性说明。hero 与三步说明的文案改为描述取景而非数值调整。

- [ ] **Step 6: 全量验证**

Run: `bun run test && bun typecheck && bun studio:build`
Expected: 全绿

- [ ] **Step 7: 检查行数**

Run: `wc -l plugins/video-resize/src/VideoResizePlugin.tsx`
Expected: <800 行（硬上限）。当前是 546 行，删掉 fit 相关、加上选中与取景接线后应在同一量级。

- [ ] **Step 8: 提交**

```bash
git add plugins/video-resize packages/video-core
git commit -m "feat(video-resize): drive cropping from the canvas"
```

---

## Task 7: 浏览器验证与 OQ-001

**Files:** 无代码改动（除非验证发现问题）

**这一任务不能由无浏览器的实现者完成。** 它属于人工验证，由人类伙伴执行。实现者若被派到本任务，应立即报告 BLOCKED。

- [ ] **Step 1: 人工冒烟**

`bun studio:dev` → `/video-resize`：

1. 拖入 1920×1080 MP4，选 9:16 / 1080。画布显示视频居中填满竖屏框，左右被裁。
2. 拖动视频，取景跟手，松手后不跳变。
3. 滚轮缩放，指针下的画面内容保持在指针位置。
4. 尝试缩小到 1 倍以下——应当缩不动，永远填满，四周不出现黑边。
5. 点播放，视频在框内播放，构图不变。
6. 拖入 3 个文件，点击队列不同行，画布切换且各自的取景独立保留。
7. 调整第 2 个的取景，导出全部，只有第 2 个构图不同。
8. 调好 9:16 的构图后切到 1:1，构图不重置、不越界。
9. 键盘：Tab 聚焦画布（焦点环可见），方向键平移，`+`/`-` 缩放。
10. 切到「百分比」模式，画布停用并显示原因。
11. 导出结果与画布所见一致（SC-002 / SC-003）。
12. 回到 `/video-compress` 确认未受影响。

- [ ] **Step 2: 解决 OQ-001**

分别拖入 MKV、AVI、MOV，确认 `<video>` 能否预览。若某格式能转换但不能预览，记录下来并判断降级提示是否足够显眼，把结论回写到 `specs/007-video-crop-canvas/spec.md` 的 OQ-001。

- [ ] **Step 3: 回报**

把不符项列出来，交由控制者派发修复。

---

## Self-Review 记录

- **Spec 覆盖：** FR-001/002→T6 Step 1；FR-003→T2 `clampView` + T6 Step 1 的「不重置」规则；FR-004→T2 `clampView`；FR-005→T2 `viewToCrop`；FR-006→T2 `viewToLayout`（从 crop 反推）+ 一致性测试；FR-007→T3；FR-008→T1；FR-009→T4 `toConversionRequest` 的 `fit: "fill"`；FR-010→T5 Step 1.2；FR-011→T5 Step 1.4-1.6；FR-012→T5 Step 1.8；FR-013→T6 Step 4；FR-014→T5 Step 1.7；FR-015→T5 Step 1.10 + T6 Step 2；FR-016→T4；FR-017→T6 Step 2 的 `disabled`；FR-018→T6 Step 5 的保留清单。NFR-001→T5 Step 1.3；NFR-002→T5 的性能约定；NFR-003→Global Constraints；NFR-004→T5 Step 1.3 的 revoke；NFR-005→T2 `MAX_ZOOM` + T5 Step 1.12。SC-001~005→T7 Step 1；SC-006→T7 Step 1.9；SC-007→T6 Step 6；SC-008→T5 Step 4 与 T6 Step 7。OQ-001→T7 Step 2。
- **类型一致性：** `CropView` / `Size` / `Layout` 在 T2 定义，T3、T5、T6 消费，字段名一致。`CropRectangle` 从 mediabunny 经 T1 的 core 重导出，T2 与 T4 都从 `@repo/video-core` import（不直接 import mediabunny）。`resolveFrame` 返回 `{width, height}`，T6 用它构造 `frame` 传给画布——与 `Size` 结构一致。
- **一处对 core 的扩展：** T6 Step 4 给 `VideoQueueList` 加了 `selectedId` / `onSelect` 两个可选 prop。这是本计划唯一触碰共享 UI 组件的地方，因此该步骤明确要求：两个 prop 都不传时行为与现状完全一致，`video-compress` 不传，零变化。评审时应重点确认这一点。
