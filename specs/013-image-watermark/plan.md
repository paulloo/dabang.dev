# Image Watermark Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `/image-watermark` 交付批量图片水印工具：文字与 Logo 两类水印，九宫格锚点 / 自由拖拽 / 满图平铺三种定位，一套参数应用到多张图并打包 ZIP，全程不联网。

**Architecture:** 所有几何量相对化——字号与 Logo 尺寸按图片**短边**的百分比、位置偏移按宽高百分比——渲染时逐图解析成像素，这样同一套参数在尺寸悬殊的一批图上视觉一致。水印绘制在 Worker 内经 `OffscreenCanvas` 完成；平铺先渲染一个单元再用 `createPattern` 一次性填充。队列、ZIP、拖放区全部复用 `@repo/image-core` 既有能力。

**Tech Stack:** Bun workspaces、TypeScript 5.8、React 19、Vitest + happy-dom。**不新增任何运行时依赖。**

**Spec:** `specs/013-image-watermark/spec.md`。人工验证清单见同目录 `browser-verification.md`。

## 执行顺序

本计划是 spec 012 §2.8 的**阶段 4**。前置：`specs/012-image-mosaic/plan.md` 的 Task 1–14
（阶段 1–3 共享底座）已完成并通过浏览器验证。完成本计划后回到 012 的 Task 15。

**为什么水印排在打码之前**：它不碰 ORT 也不碰遮罩光栅化，是验证共享底座是否好用的
最便宜方式。底座若有问题，在这里暴露的修复成本远低于在打码阶段暴露。

## Global Constraints

与 `specs/012-image-mosaic/plan.md` 的 Global Constraints 完全相同，逐条适用。
其中对本计划尤其关键的两条：

- **不新增运行时依赖。** 中文字体走系统字体栈，不内置字体文件。
- **Worker 内只能从 `@repo/image-core/io`、`/geometry`、`/pixels` 引入**，禁止用根 barrel。
- **新建包或插件时，必须把 `{ "path": "./<dir>" }` 加进仓库根 `tsconfig.json` 的 `references`。** 漏掉会让 `bun typecheck`（`tsc --build`）不独立构建该 project，只靠消费方传递引用带过，包内部无人 import 的类型错误因此不被发现。（Task 1 建 model-core 时漏了这一步，由 Task 6+7 补上。）
- 预览代理图最长边固定为 **1600**（`PREVIEW_MAX_SIDE`），对应 spec 的「预览跑在最长边 ≤ 1600px 的代理图上」。该常量定义在插件的 `protocol.ts` 并被外壳复用，不要在两处各写一个字面量。

## File Structure

| 文件 | 职责 |
|---|---|
| `plugins/image-watermark/manifest.json` | `network: false`，`capabilities: ["batch", "offline"]` |
| `plugins/image-watermark/src/lib/watermark-settings.ts` | ★ 参数类型、默认值、钳制与校验 |
| `plugins/image-watermark/src/lib/layout.ts` | ★ 锚点 / 偏移 / 相对尺寸 → 像素几何 |
| `plugins/image-watermark/src/lib/tile.ts` | ★ 平铺网格与旋转覆盖 |
| `plugins/image-watermark/src/lib/text-layer.ts` | 字体串、描边宽度、投影偏移 |
| `plugins/image-watermark/src/lib/presets.ts` | localStorage 存取 + 校验 |
| `plugins/image-watermark/src/protocol.ts` | `setLogo` / `preview` / `render` / `release` |
| `plugins/image-watermark/src/worker.ts` | 绘制与合成 |
| `plugins/image-watermark/src/WatermarkPreview.tsx` | 预览画布 + 自由拖拽定位 |
| `plugins/image-watermark/src/WatermarkControls.tsx` | 参数面板 |
| `plugins/image-watermark/src/ImageWatermarkPlugin.tsx` | 外壳、队列、批量编排 |
| `apps/studio/routes/image-watermark.tsx` | 路由 |

★ = 该文件的正确性决定验收，测试必须充分。

---

## Task 1: 插件骨架与路由注册

**Files:**
- Create: `plugins/image-watermark/{manifest.json,package.json,vite.config.ts,tsconfig.json}`
- Create: `plugins/image-watermark/src/{index.ts,manifest.ts,styles.css,ImageWatermarkPlugin.tsx}`
- Create: `apps/studio/routes/image-watermark.tsx`
- Modify: `apps/studio/lib/plugin-registry.ts`、`apps/studio/package.json`
- Test: `apps/studio/lib/plugin-registry.test.ts`

**Interfaces:**
- Produces: manifest id `dev.dabang.image.watermark`，路由 `/image-watermark`，
  导出 `ImageWatermarkPlugin`

- [ ] **Step 1: 写失败的测试**

`apps/studio/lib/plugin-registry.test.ts` 追加：

```ts
it("注册了 image-watermark 且路由可达", () => {
  const manifest = pluginRegistry.find((entry) => entry.id === "dev.dabang.image.watermark");
  expect(manifest).toBeDefined();
  expect(pluginRoutes["dev.dabang.image.watermark"]).toBe("/image-watermark");
});

it("image-watermark 全程不联网", () => {
  const manifest = pluginRegistry.find((entry) => entry.id === "dev.dabang.image.watermark");
  expect(manifest?.network).toBe(false);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run apps/studio/lib/plugin-registry.test.ts`
Expected: FAIL —— 找不到该 manifest

- [ ] **Step 3: 建包**

`plugins/image-watermark/manifest.json`：

```json
{
  "id": "dev.dabang.image.watermark",
  "name": "图片加水印",
  "version": "0.1.0",
  "description": "在浏览器内给图片批量添加文字或 Logo 水印，支持九宫格定位、自由拖拽与满图平铺，一套参数应用到多张图并打包下载，图片不出设备。",
  "entry": "./src/ImageWatermarkPlugin.tsx",
  "permissions": ["file:read"],
  "network": false,
  "inputs": ["image/jpeg", "image/png", "image/webp"],
  "outputs": ["image/png", "image/jpeg", "image/webp", "application/zip"],
  "capabilities": ["batch", "offline"]
}
```

`package.json` / `vite.config.ts` / `tsconfig.json` / `src/index.ts` / `src/manifest.ts`
照抄 `plugins/image-adjust` 的同名文件，包名改为 `@repo/plugin-image-watermark`。
`ImageWatermarkPlugin.tsx` 先是最小可渲染外壳（一个标题 + `ImageDropZone`）。

- [ ] **Step 4: 注册**

`apps/studio/routes/image-watermark.tsx`：

```tsx
import { createFileRoute } from "@tanstack/react-router";
import { ImageWatermarkPlugin } from "@repo/plugin-image-watermark";

export const Route = createFileRoute("/image-watermark")({
  component: ImageWatermarkPlugin,
});
```

`apps/studio/lib/plugin-registry.ts` 加 manifest 引入、放进 `buildRegistry` 数组、
`pluginRoutes` 加 `"dev.dabang.image.watermark": "/image-watermark",`。
`apps/studio/package.json` 加 `"@repo/plugin-image-watermark": "workspace:*"`。

- [ ] **Step 5: 运行测试确认通过**

Run: `bun install && bun run test && bun studio:build`
Expected: PASS；首页「Images」分组出现「图片加水印」卡片，标签含「Local-only」与「Batch」

- [ ] **Step 6: 提交**

```bash
git add -A plugins/image-watermark apps/studio bun.lock
git commit -m "feat: scaffold image-watermark plugin and register its route"
```

---

## Task 2: 参数模型

**Files:**
- Create: `plugins/image-watermark/src/lib/watermark-settings.ts`
- Test: `plugins/image-watermark/src/lib/watermark-settings.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Anchor = "tl"|"tc"|"tr"|"ml"|"mc"|"mr"|"bl"|"bc"|"br";
  export const ANCHORS: readonly Anchor[];
  export type Placement =
    | { mode: "anchor"; anchor: Anchor; offsetX: number; offsetY: number }
    | { mode: "free"; x: number; y: number }
    | { mode: "tile"; angle: number; gapX: number; gapY: number; stagger: boolean };
  export type Outline = "none" | "stroke" | "shadow";
  export type Source =
    | { kind: "text"; text: string; sizePct: number; color: string; weight: number; outline: Outline }
    | { kind: "logo"; widthPct: number };
  export type WatermarkSettings = {
    source: Source;
    placement: Placement;
    opacity: number;
    rotation: number;
  };
  export const DEFAULT_SETTINGS: WatermarkSettings;
  export function clampSettings(settings: WatermarkSettings): WatermarkSettings;
  export function isValidSettings(value: unknown): value is WatermarkSettings;
  ```

- [ ] **Step 1: 写失败的测试**

`plugins/image-watermark/src/lib/watermark-settings.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  clampSettings,
  isValidSettings,
  type WatermarkSettings,
} from "./watermark-settings";

describe("DEFAULT_SETTINGS", () => {
  it("本身合法且是钳制的不动点", () => {
    expect(isValidSettings(DEFAULT_SETTINGS)).toBe(true);
    expect(clampSettings(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  });
});

describe("clampSettings", () => {
  it("不透明度收进 0..1", () => {
    expect(clampSettings({ ...DEFAULT_SETTINGS, opacity: 5 }).opacity).toBe(1);
    expect(clampSettings({ ...DEFAULT_SETTINGS, opacity: -1 }).opacity).toBe(0);
  });

  it("字号百分比收进合理区间，不允许为 0", () => {
    const tiny = clampSettings({
      ...DEFAULT_SETTINGS,
      source: { kind: "text", text: "x", sizePct: 0, color: "#fff", weight: 600, outline: "none" },
    });
    if (tiny.source.kind === "text") expect(tiny.source.sizePct).toBeGreaterThan(0);
  });

  it("旋转角规约到 -180..180", () => {
    expect(clampSettings({ ...DEFAULT_SETTINGS, rotation: 370 }).rotation).toBeCloseTo(10, 6);
  });

  it("平铺间距不允许为 0——会导致无限次绘制", () => {
    const settings: WatermarkSettings = {
      ...DEFAULT_SETTINGS,
      placement: { mode: "tile", angle: 30, gapX: 0, gapY: 0, stagger: false },
    };
    const clamped = clampSettings(settings);
    if (clamped.placement.mode === "tile") {
      expect(clamped.placement.gapX).toBeGreaterThan(0);
      expect(clamped.placement.gapY).toBeGreaterThan(0);
    }
  });

  it("自由定位坐标收进 0..1", () => {
    const clamped = clampSettings({
      ...DEFAULT_SETTINGS,
      placement: { mode: "free", x: 1.5, y: -0.2 },
    });
    if (clamped.placement.mode === "free") {
      expect(clamped.placement.x).toBe(1);
      expect(clamped.placement.y).toBe(0);
    }
  });

  it("不改动输入", () => {
    const settings = { ...DEFAULT_SETTINGS, opacity: 5 };
    clampSettings(settings);
    expect(settings.opacity).toBe(5);
  });
});

describe("isValidSettings", () => {
  it("拒绝 null 与非对象", () => {
    expect(isValidSettings(null)).toBe(false);
    expect(isValidSettings("nope")).toBe(false);
  });

  it("拒绝未知的定位模式", () => {
    expect(isValidSettings({ ...DEFAULT_SETTINGS, placement: { mode: "spiral" } })).toBe(false);
  });

  it("拒绝未知的锚点", () => {
    expect(
      isValidSettings({
        ...DEFAULT_SETTINGS,
        placement: { mode: "anchor", anchor: "zz", offsetX: 0, offsetY: 0 },
      }),
    ).toBe(false);
  });

  it("拒绝缺字段的 source", () => {
    expect(isValidSettings({ ...DEFAULT_SETTINGS, source: { kind: "text" } })).toBe(false);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run plugins/image-watermark/src/lib/watermark-settings.test.ts`
Expected: FAIL —— 找不到模块 `./watermark-settings`

- [ ] **Step 3: 实现**

`watermark-settings.ts`。要点：

```ts
/**
 * @file 水印参数。
 *
 * 所有几何量都是**相对量**：字号与 Logo 宽度是图片短边的百分比，位置偏移是宽高的
 * 百分比。批量处理时同一套参数会落到尺寸悬殊的图上，存绝对像素会让 4000px 的图上
 * 水印小得像蚊子、800px 的图上盖满半张。
 */

export const ANCHORS = ["tl","tc","tr","ml","mc","mr","bl","bc","br"] as const;
export type Anchor = (typeof ANCHORS)[number];

export type Placement =
  | { mode: "anchor"; anchor: Anchor; offsetX: number; offsetY: number }
  | { mode: "free"; x: number; y: number }
  | { mode: "tile"; angle: number; gapX: number; gapY: number; stagger: boolean };

export type Outline = "none" | "stroke" | "shadow";

export type Source =
  | {
      kind: "text";
      text: string;
      /** 图片短边的百分比 */
      sizePct: number;
      color: string;
      weight: number;
      outline: Outline;
    }
  | {
      kind: "logo";
      /** 图片短边的百分比 */
      widthPct: number;
    };

export type WatermarkSettings = {
  source: Source;
  placement: Placement;
  opacity: number;
  /** 度。tile 模式下由 placement.angle 接管 */
  rotation: number;
};

export const DEFAULT_SETTINGS: WatermarkSettings = {
  source: {
    kind: "text",
    text: "仅供验证使用",
    sizePct: 5,
    color: "#ffffff",
    weight: 600,
    // 默认开描边：白字落在白底上就是隐形的，而批量处理时用户无法逐张检查底色。
    outline: "stroke",
  },
  placement: { mode: "anchor", anchor: "br", offsetX: 3, offsetY: 3 },
  opacity: 0.6,
  rotation: 0,
};

const LIMITS = {
  sizePct: { min: 0.5, max: 40 },
  widthPct: { min: 1, max: 100 },
  offset: { min: -50, max: 50 },
  // 间距下限不是审美问题：0 会让平铺的循环步长为 0，直接死循环。
  gap: { min: 1, max: 200 },
  weight: { min: 100, max: 900 },
} as const;
```

`clampSettings` 逐字段钳制并返回新对象；`rotation` 用
`((value + 180) % 360 + 360) % 360 - 180` 规约。
`isValidSettings` 是手写的结构校验（本包不引入 zod）：检查 `source.kind` 与
`placement.mode` 属于已知取值、各数值字段是有限数、`text` 是字符串。

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run plugins/image-watermark/src/lib/watermark-settings.test.ts`
Expected: PASS（11 项）

- [ ] **Step 5: 提交**

```bash
git add plugins/image-watermark
git commit -m "feat: add relative watermark settings model"
```

---

## Task 3: 相对量 → 像素几何（批量正确性的核心）

本任务的正确性直接对应验收标准第 1 条。

**Files:**
- Create: `plugins/image-watermark/src/lib/layout.ts`
- Test: `plugins/image-watermark/src/lib/layout.test.ts`

**Interfaces:**
- Consumes: `Anchor`、`Placement`（Task 2）；`Size` from `@repo/image-core/geometry`
- Produces:
  ```ts
  export type Point = { x: number; y: number };
  export function shortSide(size: Size): number;
  export function resolveSizePx(pct: number, canvas: Size): number;
  export function anchorPosition(
    anchor: Anchor, offsetXPct: number, offsetYPct: number, canvas: Size, mark: Size,
  ): Point;
  export function freePosition(x: number, y: number, canvas: Size, mark: Size): Point;
  ```
  返回的是水印外接盒**左上角**的像素坐标。

- [ ] **Step 1: 写失败的测试**

`plugins/image-watermark/src/lib/layout.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { anchorPosition, freePosition, resolveSizePx, shortSide } from "./layout";

const landscape = { width: 4000, height: 3000 };
const portrait = { width: 800, height: 1200 };
const mark = { width: 200, height: 60 };

describe("resolveSizePx", () => {
  it("按短边解析", () => {
    expect(resolveSizePx(5, landscape)).toBe(150); // 短边 3000
    expect(resolveSizePx(5, portrait)).toBe(40); // 短边 800
  });

  it("横竖构图下同一百分比得到同一视觉比例", () => {
    const square = { width: 1000, height: 1000 };
    expect(resolveSizePx(10, square) / shortSide(square)).toBeCloseTo(
      resolveSizePx(10, landscape) / shortSide(landscape),
      6,
    );
  });

  it("至少 1 像素", () => {
    expect(resolveSizePx(0.0001, { width: 10, height: 10 })).toBeGreaterThanOrEqual(1);
  });
});

describe("anchorPosition", () => {
  const canvas = { width: 1000, height: 1000 };

  it("左上锚点零偏移贴左上角", () => {
    expect(anchorPosition("tl", 0, 0, canvas, mark)).toEqual({ x: 0, y: 0 });
  });

  it("右下锚点零偏移贴右下角", () => {
    expect(anchorPosition("br", 0, 0, canvas, mark)).toEqual({
      x: canvas.width - mark.width,
      y: canvas.height - mark.height,
    });
  });

  it("居中锚点把水印摆在正中", () => {
    expect(anchorPosition("mc", 0, 0, canvas, mark)).toEqual({
      x: (canvas.width - mark.width) / 2,
      y: (canvas.height - mark.height) / 2,
    });
  });

  it("正偏移一律向图片内部收，右下角也不例外", () => {
    const topLeft = anchorPosition("tl", 5, 5, canvas, mark);
    const bottomRight = anchorPosition("br", 5, 5, canvas, mark);
    expect(topLeft.x).toBeGreaterThan(0);
    expect(bottomRight.x).toBeLessThan(canvas.width - mark.width);
  });

  it("偏移按各自的边长解析——宽用宽、高用高", () => {
    const wide = { width: 2000, height: 1000 };
    const position = anchorPosition("tl", 10, 10, wide, mark);
    expect(position.x).toBe(200);
    expect(position.y).toBe(100);
  });

  it("九个锚点各不相同", () => {
    const positions = new Set(
      (["tl","tc","tr","ml","mc","mr","bl","bc","br"] as const).map((anchor) =>
        JSON.stringify(anchorPosition(anchor, 0, 0, canvas, mark)),
      ),
    );
    expect(positions.size).toBe(9);
  });

  it("水印比画布还大时不产生正的越界坐标", () => {
    const huge = { width: 2000, height: 2000 };
    const position = anchorPosition("br", 0, 0, canvas, huge);
    expect(position.x).toBeLessThanOrEqual(0);
  });
});

describe("freePosition", () => {
  it("以水印中心对准归一化坐标", () => {
    const canvas = { width: 1000, height: 1000 };
    expect(freePosition(0.5, 0.5, canvas, mark)).toEqual({
      x: (canvas.width - mark.width) / 2,
      y: (canvas.height - mark.height) / 2,
    });
  });

  it("贴边时把水印收回画布内", () => {
    const canvas = { width: 1000, height: 1000 };
    const position = freePosition(1, 1, canvas, mark);
    expect(position.x + mark.width).toBeLessThanOrEqual(canvas.width);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run plugins/image-watermark/src/lib/layout.test.ts`
Expected: FAIL —— 找不到模块 `./layout`

- [ ] **Step 3: 实现**

```ts
import type { Size } from "@repo/image-core/geometry";
import type { Anchor } from "./watermark-settings";

export type Point = { x: number; y: number };

/**
 * 尺寸一律按**短边**解析。
 *
 * 按长边会让竖构图的水印偏小、横构图偏大；按面积开方在极端长条图上会失控。
 * 短边是「画面里最紧的那个方向」，按它解析的视觉比例最稳定。
 */
export function shortSide(size: Size): number {
  return Math.min(size.width, size.height);
}

export function resolveSizePx(pct: number, canvas: Size): number {
  return Math.max(1, Math.round((pct / 100) * shortSide(canvas)));
}

/** 各锚点在两个方向上的位置系数与偏移方向。 */
const ANCHOR_AXES: Record<Anchor, { fx: 0 | 0.5 | 1; fy: 0 | 0.5 | 1 }> = {
  tl: { fx: 0, fy: 0 },   tc: { fx: 0.5, fy: 0 },   tr: { fx: 1, fy: 0 },
  ml: { fx: 0, fy: 0.5 }, mc: { fx: 0.5, fy: 0.5 }, mr: { fx: 1, fy: 0.5 },
  bl: { fx: 0, fy: 1 },   bc: { fx: 0.5, fy: 1 },   br: { fx: 1, fy: 1 },
};

/** 正偏移**一律向图片内部收**。贴右边的锚点如果正偏移往外跑，会完全违反直觉。 */
function axisPosition(factor: number, span: number, markSpan: number, offsetPx: number): number {
  const base = (span - markSpan) * factor;
  const inward = factor === 1 ? -offsetPx : factor === 0 ? offsetPx : 0;
  return base + inward;
}

export function anchorPosition(
  anchor: Anchor,
  offsetXPct: number,
  offsetYPct: number,
  canvas: Size,
  mark: Size,
): Point {
  const { fx, fy } = ANCHOR_AXES[anchor];
  return {
    x: axisPosition(fx, canvas.width, mark.width, (offsetXPct / 100) * canvas.width),
    y: axisPosition(fy, canvas.height, mark.height, (offsetYPct / 100) * canvas.height),
  };
}

/** 归一化坐标对准的是水印**中心**——拖拽时手指按住的就是水印本身。 */
export function freePosition(x: number, y: number, canvas: Size, mark: Size): Point {
  const clamp = (value: number, max: number) => Math.min(Math.max(0, value), Math.max(0, max));
  return {
    x: clamp(x * canvas.width - mark.width / 2, canvas.width - mark.width),
    y: clamp(y * canvas.height - mark.height / 2, canvas.height - mark.height),
  };
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run plugins/image-watermark/src/lib/layout.test.ts`
Expected: PASS（12 项）

- [ ] **Step 5: 提交**

```bash
git add plugins/image-watermark
git commit -m "feat: resolve relative watermark geometry per image"
```

---

## Task 4: 平铺网格与旋转覆盖

四角留空在预览缩略图里几乎看不出来，只能靠测试保证。

**Files:**
- Create: `plugins/image-watermark/src/lib/tile.ts`
- Test: `plugins/image-watermark/src/lib/tile.test.ts`

**Interfaces:**
- Consumes: `Size` from `@repo/image-core/geometry`
- Produces:
  ```ts
  export type TileGrid = {
    /** 旋转坐标系里的起点（相对画布中心） */
    originX: number; originY: number;
    stepX: number; stepY: number;
    cols: number; rows: number;
  };
  export function rotatedExtent(canvas: Size, angleRad: number): Size;
  export function tileGrid(
    canvas: Size, cell: Size, gapXPct: number, gapYPct: number, angleRad: number,
  ): TileGrid;
  export function gridCovers(grid: TileGrid, canvas: Size, angleRad: number): boolean;
  ```

- [ ] **Step 1: 写失败的测试**

`plugins/image-watermark/src/lib/tile.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { gridCovers, rotatedExtent, tileGrid } from "./tile";

const canvas = { width: 1200, height: 800 };
const cell = { width: 200, height: 60 };

describe("rotatedExtent", () => {
  it("零角度时等于画布本身", () => {
    expect(rotatedExtent(canvas, 0)).toEqual(canvas);
  });

  it("旋转后的外接范围不小于画布", () => {
    const extent = rotatedExtent(canvas, Math.PI / 6);
    expect(extent.width).toBeGreaterThanOrEqual(canvas.width);
  });

  it("45 度时两个方向的范围相等（矩形对称性）", () => {
    const extent = rotatedExtent({ width: 1000, height: 1000 }, Math.PI / 4);
    expect(extent.width).toBeCloseTo(extent.height, 6);
  });
});

describe("tileGrid", () => {
  it("零角度下网格覆盖整张画布", () => {
    expect(gridCovers(tileGrid(canvas, cell, 10, 10, 0), canvas, 0)).toBe(true);
  });

  it.each([15, 30, 45, -60, 90])("旋转 %i 度后四角仍被覆盖", (degrees) => {
    const angle = (degrees * Math.PI) / 180;
    expect(gridCovers(tileGrid(canvas, cell, 10, 10, angle), canvas, angle)).toBe(true);
  });

  it("间距越大行列数越少", () => {
    const dense = tileGrid(canvas, cell, 5, 5, 0);
    const sparse = tileGrid(canvas, cell, 50, 50, 0);
    expect(sparse.cols * sparse.rows).toBeLessThan(dense.cols * dense.rows);
  });

  it("步长恒为正——步长为 0 会让绘制循环不终止", () => {
    const grid = tileGrid(canvas, cell, 0, 0, Math.PI / 4);
    expect(grid.stepX).toBeGreaterThan(0);
    expect(grid.stepY).toBeGreaterThan(0);
  });

  it("极端长条图上也不产生荒谬的行列数", () => {
    const grid = tileGrid({ width: 6000, height: 200 }, cell, 10, 10, Math.PI / 6);
    expect(grid.cols * grid.rows).toBeLessThan(100000);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run plugins/image-watermark/src/lib/tile.test.ts`
Expected: FAIL —— 找不到模块 `./tile`

- [ ] **Step 3: 实现**

```ts
import type { Size } from "@repo/image-core/geometry";
import { shortSide } from "./layout";

export type TileGrid = {
  originX: number;
  originY: number;
  stepX: number;
  stepY: number;
  cols: number;
  rows: number;
};

/**
 * 画布在旋转坐标系里的外接范围。
 *
 * 平铺在旋转后的坐标系里排布，如果只按画布原始宽高铺，旋转之后四个角会露出来。
 * 这一步是「四角不留空」的全部依据。
 */
export function rotatedExtent(canvas: Size, angleRad: number): Size {
  const cos = Math.abs(Math.cos(angleRad));
  const sin = Math.abs(Math.sin(angleRad));
  return {
    width: canvas.width * cos + canvas.height * sin,
    height: canvas.width * sin + canvas.height * cos,
  };
}

export function tileGrid(
  canvas: Size,
  cell: Size,
  gapXPct: number,
  gapYPct: number,
  angleRad: number,
): TileGrid {
  const gapUnit = shortSide(canvas) / 100;
  // 步长恒为正：为 0 会让绘制循环不终止。
  const stepX = Math.max(1, cell.width + Math.max(0, gapXPct) * gapUnit);
  const stepY = Math.max(1, cell.height + Math.max(0, gapYPct) * gapUnit);

  const extent = rotatedExtent(canvas, angleRad);
  // 多铺一圈：单元自身有尺寸，正好卡在边界上的那一个仍需绘制。
  const cols = Math.ceil(extent.width / stepX) + 2;
  const rows = Math.ceil(extent.height / stepY) + 2;

  return {
    // 以画布中心为原点向外对称铺开，旋转中心与铺开中心因此重合。
    originX: -(cols * stepX) / 2,
    originY: -(rows * stepY) / 2,
    stepX,
    stepY,
    cols,
    rows,
  };
}

/** 测试用断言：网格在旋转坐标系里是否覆盖画布的四个角。 */
export function gridCovers(grid: TileGrid, canvas: Size, angleRad: number): boolean {
  const cos = Math.cos(-angleRad);
  const sin = Math.sin(-angleRad);
  const corners = [
    [-canvas.width / 2, -canvas.height / 2],
    [canvas.width / 2, -canvas.height / 2],
    [-canvas.width / 2, canvas.height / 2],
    [canvas.width / 2, canvas.height / 2],
  ];

  return corners.every(([x, y]) => {
    const rx = x * cos - y * sin;
    const ry = x * sin + y * cos;
    return (
      rx >= grid.originX &&
      rx <= grid.originX + grid.cols * grid.stepX &&
      ry >= grid.originY &&
      ry <= grid.originY + grid.rows * grid.stepY
    );
  });
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run plugins/image-watermark/src/lib/tile.test.ts`
Expected: PASS（11 项，其中旋转覆盖是参数化的 5 条）

- [ ] **Step 5: 提交**

```bash
git add plugins/image-watermark
git commit -m "feat: compute tile grid that covers canvas after rotation"
```

---

## Task 5: 文本图层参数

字体度量必须在真实 canvas 上做，无法单测；但**决定可读性的那些参数是纯函数**，
可以也应当测。

**Files:**
- Create: `plugins/image-watermark/src/lib/text-layer.ts`
- Test: `plugins/image-watermark/src/lib/text-layer.test.ts`

**Interfaces:**
- Consumes: `Outline`（Task 2）
- Produces:
  ```ts
  export const FONT_STACK: string;
  export function fontString(sizePx: number, weight: number): string;
  export function strokeWidthFor(sizePx: number): number;
  export function shadowFor(sizePx: number): { offsetX: number; offsetY: number; blur: number };
  export function outlineColorFor(fillColor: string): string;
  export function drawTextMark(
    ctx: OffscreenCanvasRenderingContext2D,
    text: string, sizePx: number, weight: number, color: string, outline: Outline,
  ): void;
  ```

- [ ] **Step 1: 写失败的测试**

```ts
import { describe, expect, it } from "vitest";
import { FONT_STACK, fontString, outlineColorFor, shadowFor, strokeWidthFor } from "./text-layer";

describe("FONT_STACK", () => {
  it("以 sans-serif 收尾，保证任何系统都有回退", () => {
    expect(FONT_STACK.trim().endsWith("sans-serif")).toBe(true);
  });
});

describe("fontString", () => {
  it("产出 canvas 认得的 font 值", () => {
    expect(fontString(48, 600)).toBe(`600 48px ${FONT_STACK}`);
  });

  it("字号取整——小数字号在部分浏览器上度量不稳", () => {
    expect(fontString(48.6, 400)).toContain("49px");
  });
});

describe("strokeWidthFor", () => {
  it("随字号等比放大", () => {
    expect(strokeWidthFor(100)).toBeGreaterThan(strokeWidthFor(20));
  });

  it("小字号下仍不小于 1px——否则描边等于没有", () => {
    expect(strokeWidthFor(8)).toBeGreaterThanOrEqual(1);
  });
});

describe("shadowFor", () => {
  it("偏移与模糊都随字号等比放大", () => {
    const small = shadowFor(20);
    const large = shadowFor(200);
    expect(large.blur).toBeGreaterThan(small.blur);
    expect(large.offsetY).toBeGreaterThan(small.offsetY);
  });
});

describe("outlineColorFor", () => {
  it("浅色字配深色描边", () => {
    expect(outlineColorFor("#ffffff")).toBe("#000000");
  });

  it("深色字配浅色描边", () => {
    expect(outlineColorFor("#000000")).toBe("#ffffff");
  });

  it("无法解析的颜色退回黑色描边", () => {
    expect(outlineColorFor("nope")).toBe("#000000");
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run plugins/image-watermark/src/lib/text-layer.test.ts`
Expected: FAIL —— 找不到模块 `./text-layer`

- [ ] **Step 3: 实现**

```ts
/**
 * 系统字体栈，不内置字体文件。
 *
 * 一套中文字体是 3–8 MB 起且需要子集化，对水印这个用途不划算。代价是同一份参数在不同
 * 操作系统上字形不完全一致，可接受。
 *
 * **Worker 内 OffscreenCanvas 的 CJK 渲染必须真机验证**，见
 * `specs/013-image-watermark/browser-verification.md` 第一组。验证失败则改走
 * 主线程绘制 + ImageBitmap 转移的备案，改动范围限于本文件与 worker.ts 的边界。
 */
export const FONT_STACK =
  '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';

export function fontString(sizePx: number, weight: number): string {
  return `${weight} ${Math.round(sizePx)}px ${FONT_STACK}`;
}

/** 描边宽度按字号等比；下限 1px，否则小字号上的描边等于没有。 */
export function strokeWidthFor(sizePx: number): number {
  return Math.max(1, sizePx * 0.06);
}

export function shadowFor(sizePx: number): { offsetX: number; offsetY: number; blur: number } {
  return { offsetX: sizePx * 0.03, offsetY: sizePx * 0.03, blur: sizePx * 0.08 };
}

/** 按亮度取反色描边：白字配黑边、黑字配白边，两种底色下都读得出来。 */
export function outlineColorFor(fillColor: string): string {
  const match = /^#([0-9a-f]{6})$/i.exec(fillColor.trim());
  if (!match) return "#000000";
  const value = Number.parseInt(match[1], 16);
  const luminance =
    0.299 * ((value >> 16) & 255) + 0.587 * ((value >> 8) & 255) + 0.114 * (value & 255);
  return luminance > 140 ? "#000000" : "#ffffff";
}
```

`drawTextMark` 设置 `ctx.font = fontString(...)`、`textBaseline = "top"`，
按 `outline` 分别走 `strokeText` 后 `fillText`（描边在下）或设置 `ctx.shadow*` 后 `fillText`。

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run plugins/image-watermark/src/lib/text-layer.test.ts`
Expected: PASS（9 项）

- [ ] **Step 5: 提交**

```bash
git add plugins/image-watermark
git commit -m "feat: add text watermark layer parameters"
```

---

## Task 6: 预设存取

localStorage 是外部数据：用户改过、旧版本写过、别的站点同名键——都可能。

**Files:**
- Create: `plugins/image-watermark/src/lib/presets.ts`
- Test: `plugins/image-watermark/src/lib/presets.test.ts`

**Interfaces:**
- Consumes: `WatermarkSettings` / `clampSettings` / `isValidSettings` / `DEFAULT_SETTINGS`（Task 2）
- Produces:
  ```ts
  export const PRESET_KEY = "dabang.watermark.preset.v1";
  export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
  export function loadPreset(storage?: StorageLike): WatermarkSettings | null;
  export function savePreset(settings: WatermarkSettings, storage?: StorageLike): void;
  ```

- [ ] **Step 1: 写失败的测试**

```ts
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "./watermark-settings";
import { PRESET_KEY, loadPreset, savePreset, type StorageLike } from "./presets";

function fakeStorage(seed: Record<string, string> = {}): StorageLike & { map: Map<string, string> } {
  const map = new Map(Object.entries(seed));
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

describe("presets", () => {
  it("存进去再读出来是同一份参数", () => {
    const storage = fakeStorage();
    savePreset(DEFAULT_SETTINGS, storage);
    expect(loadPreset(storage)).toEqual(DEFAULT_SETTINGS);
  });

  it("没存过时返回 null", () => {
    expect(loadPreset(fakeStorage())).toBeNull();
  });

  it("非 JSON 内容返回 null 而不是抛错", () => {
    expect(loadPreset(fakeStorage({ [PRESET_KEY]: "{{{" }))).toBeNull();
  });

  it("结构不合法的 JSON 返回 null", () => {
    expect(loadPreset(fakeStorage({ [PRESET_KEY]: '{"source":{"kind":"spiral"}}' }))).toBeNull();
  });

  it("越界数值被钳制而不是原样返回", () => {
    const storage = fakeStorage({
      [PRESET_KEY]: JSON.stringify({ ...DEFAULT_SETTINGS, opacity: 99 }),
    });
    expect(loadPreset(storage)?.opacity).toBe(1);
  });

  it("坏数据被清掉，不会每次进页面都再解析一遍", () => {
    const storage = fakeStorage({ [PRESET_KEY]: "{{{" });
    loadPreset(storage);
    expect(storage.map.has(PRESET_KEY)).toBe(false);
  });

  it("storage 抛异常时安静返回 null——无痕模式下 setItem 会抛", () => {
    const throwing: StorageLike = {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); },
      removeItem: () => { throw new Error("blocked"); },
    };
    expect(loadPreset(throwing)).toBeNull();
    expect(() => savePreset(DEFAULT_SETTINGS, throwing)).not.toThrow();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run plugins/image-watermark/src/lib/presets.test.ts`
Expected: FAIL —— 找不到模块 `./presets`

- [ ] **Step 3: 实现**

按上述测试实现：`loadPreset` 包在 `try/catch` 内，解析后先 `isValidSettings` 再
`clampSettings`；任何一步失败都 `removeItem` 并返回 `null`。
`savePreset` 整体包 `try/catch`，静默失败（无痕模式下 `setItem` 会抛，
但存不下预设不该打断用户加水印）。

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run plugins/image-watermark/src/lib/presets.test.ts`
Expected: PASS（7 项）

- [ ] **Step 5: 提交**

```bash
git add plugins/image-watermark
git commit -m "feat: persist watermark presets with validation"
```

---

## Task 7: Worker 协议与绘制

**Files:**
- Create: `plugins/image-watermark/src/protocol.ts`
- Create: `plugins/image-watermark/src/worker.ts`

**Interfaces:**
- Consumes: Task 2–5 的全部产出；`decodeToImageData` / `encodeImageDataToBytes` /
  `IMAGE_FORMATS` / `resolveBackground` / `ImageFormat` from `@repo/image-core/io`
- Produces:
  ```ts
  export type SetLogoPayload = { blob: Blob | null };
  export type PreviewPayload = { file: Blob; settings: WatermarkSettings; maxSide: number };
  export type PreviewResult = { bytes: Uint8Array; width: number; height: number };
  export type RenderPayload = {
    file: Blob; settings: WatermarkSettings; format: ImageFormat; quality: number;
  };
  export type RenderResult = { bytes: Uint8Array; width: number; height: number; clamped: boolean };
  ```
  Worker 接受 `setLogo` / `preview` / `render` / `release` 四种请求。

> 与 image-mosaic 不同，这里是「一份参数 × N 张图」，所以 `render` 是无状态的
> 单张调用；只有预览图的解码结果和 Logo 位图值得缓存。

- [ ] **Step 1: 写 protocol.ts**

按上面的 Interfaces 逐个定义，每个类型带一行说明其存在理由。
`setLogo` 传 `null` 表示清除已缓存的 Logo。

- [ ] **Step 2: 写 worker.ts**

结构与 `plugins/image-mosaic/src/worker.ts`（012 Task 21）一致：同样的
`self.onmessage` 分派骨架、同样的 `respond` / `errorMessage`、同样的
「未处理类型必须抛错，否则调用方的 promise 永远挂着」。

绘制核心是一个函数：

```ts
function drawWatermark(
  canvas: OffscreenCanvas,
  settings: WatermarkSettings,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("当前浏览器不支持离屏画布，无法添加水印。");

  const size = { width: canvas.width, height: canvas.height };
  ctx.globalAlpha = settings.opacity;

  const cell = renderMarkCell(settings, size); // OffscreenCanvas，含文字或 Logo

  if (settings.placement.mode === "tile") {
    drawTiled(ctx, cell, settings.placement, size);
    return;
  }

  const position =
    settings.placement.mode === "anchor"
      ? anchorPosition(
          settings.placement.anchor,
          settings.placement.offsetX,
          settings.placement.offsetY,
          size,
          cell,
        )
      : freePosition(settings.placement.x, settings.placement.y, size, cell);

  ctx.save();
  ctx.translate(position.x + cell.width / 2, position.y + cell.height / 2);
  ctx.rotate((settings.rotation * Math.PI) / 180);
  ctx.drawImage(cell, -cell.width / 2, -cell.height / 2);
  ctx.restore();
}
```

平铺必须走 pattern，不能逐个 `fillText`：

```ts
function drawTiled(
  ctx: OffscreenCanvasRenderingContext2D,
  cell: OffscreenCanvas,
  placement: { angle: number; gapX: number; gapY: number; stagger: boolean },
  size: Size,
): void {
  const angle = (placement.angle * Math.PI) / 180;
  const grid = tileGrid(size, cell, placement.gapX, placement.gapY, angle);

  // 4000×3000 的图密集平铺会产生上千次文本排版。先把一个平铺单元连同其间距
  // 渲染成一张小图，再交给 createPattern 一次性填充，把上千次排版降成一次。
  const tile = new OffscreenCanvas(Math.ceil(grid.stepX), Math.ceil(grid.stepY));
  const tileCtx = tile.getContext("2d");
  if (!tileCtx) throw new Error("当前浏览器不支持离屏画布，无法添加水印。");
  tileCtx.drawImage(cell, 0, 0);
  if (placement.stagger) {
    // 错位排布：把单元再画一次到下半格的水平中点，视觉上不成规整的行列。
    tileCtx.drawImage(cell, grid.stepX / 2 - cell.width / 2, grid.stepY / 2);
  }

  const pattern = ctx.createPattern(tile, "repeat");
  if (!pattern) throw new Error("水印平铺失败，请调整间距后重试。");

  ctx.save();
  ctx.translate(size.width / 2, size.height / 2);
  ctx.rotate(angle);
  ctx.fillStyle = pattern;
  // 按旋转坐标系里的外接范围填充，否则旋转后四角会露出来。
  ctx.fillRect(grid.originX, grid.originY, grid.cols * grid.stepX, grid.rows * grid.stepY);
  ctx.restore();
}
```

`renderMarkCell` 对文字用 `ctx.measureText` 求外接盒后绘制，对 Logo 用缓存的
`ImageBitmap` 按 `widthPct` 等比缩放。

- [ ] **Step 3: 类型检查**

Run: `bun typecheck`
Expected: 干净

- [ ] **Step 4: 提交**

```bash
git add plugins/image-watermark
git commit -m "feat: add watermark worker with pattern-based tiling"
```

---

## Task 8: 预览与自由拖拽

**Files:**
- Create: `plugins/image-watermark/src/WatermarkPreview.tsx`
- Test: `plugins/image-watermark/src/WatermarkPreview.test.tsx`
- Modify: `plugins/image-watermark/src/styles.css`

**Interfaces:**
- Produces:
  ```ts
  export type WatermarkPreviewProps = {
    bitmap: ImageData | null;
    source: { width: number; height: number } | null;
    placement: Placement;
    statusMessage: string | null;
    onFreeMove: (x: number, y: number) => void;
  };
  ```

- [ ] **Step 1: 写失败的测试**

`plugins/image-watermark/src/WatermarkPreview.test.tsx`：

```tsx
// @vitest-environment happy-dom
//
// 显式逐文件覆盖：仓库根的 vitest.workspace.ts 不能可靠地把每个 project 自己的
// environment 传下来，这里再钉一次。
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WatermarkPreview, type WatermarkPreviewProps } from "./WatermarkPreview";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  // happy-dom 没有实现指针捕获；组件在 pointerdown 里会调它。
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
});

afterEach(() => {
  if (root && container) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

const baseProps: WatermarkPreviewProps = {
  bitmap: null,
  source: { width: 400, height: 400 },
  placement: { mode: "free", x: 0.5, y: 0.5 },
  statusMessage: null,
  onFreeMove: () => {},
};

function mount(props: Partial<WatermarkPreviewProps>): HTMLElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(<WatermarkPreview {...baseProps} {...props} />);
  });
  const canvas = container.querySelector(".watermark-preview");
  if (!(canvas instanceof HTMLElement)) throw new Error("预览未渲染");
  // 画布固定成 400×400 且原点在 (0,0)，clientX 因此等于像素坐标。
  Object.defineProperty(canvas, "getBoundingClientRect", {
    value: () => ({
      x: 0, y: 0, left: 0, top: 0, right: 400, bottom: 400,
      width: 400, height: 400, toJSON: () => ({}),
    }),
  });
  return canvas;
}

function drag(target: Element, from: [number, number], to: [number, number]): void {
  for (const [type, [x, y]] of [
    ["pointerdown", from], ["pointermove", to], ["pointerup", to],
  ] as const) {
    const event = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1 });
    Object.defineProperties(event, { clientX: { value: x }, clientY: { value: y } });
    act(() => void target.dispatchEvent(event));
  }
}

describe("WatermarkPreview", () => {
  it("free 模式下拖拽上报归一化坐标", () => {
    const onFreeMove = vi.fn();
    const canvas = mount({ onFreeMove });

    drag(canvas, [200, 200], [300, 100]);

    expect(onFreeMove).toHaveBeenCalled();
    const [x, y] = onFreeMove.mock.calls.at(-1)!;
    expect(x).toBeCloseTo(0.75, 5);
    expect(y).toBeCloseTo(0.25, 5);
  });

  it("anchor 模式下拖拽不上报——位置由锚点决定", () => {
    const onFreeMove = vi.fn();
    const canvas = mount({
      onFreeMove,
      placement: { mode: "anchor", anchor: "br", offsetX: 3, offsetY: 3 },
    });

    drag(canvas, [200, 200], [300, 100]);

    expect(onFreeMove).not.toHaveBeenCalled();
  });

  it("tile 模式下拖拽不上报", () => {
    const onFreeMove = vi.fn();
    const canvas = mount({
      onFreeMove,
      placement: { mode: "tile", angle: 30, gapX: 10, gapY: 10, stagger: false },
    });

    drag(canvas, [200, 200], [300, 100]);

    expect(onFreeMove).not.toHaveBeenCalled();
  });

  it("拖到画布外时坐标被钳制在 0..1", () => {
    const onFreeMove = vi.fn();
    const canvas = mount({ onFreeMove });

    drag(canvas, [200, 200], [900, -400]);

    const [x, y] = onFreeMove.mock.calls.at(-1)!;
    expect(x).toBeLessThanOrEqual(1);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(y).toBeLessThanOrEqual(1);
    expect(y).toBeGreaterThanOrEqual(0);
  });

  it("source 为 null 时渲染空态且不崩溃", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(<WatermarkPreview {...baseProps} source={null} />);
    });
    expect(container.textContent).toContain("选择");
  });

  it("statusMessage 非空时把它显示出来", () => {
    mount({ statusMessage: "正在读取图片…" });
    expect(container?.textContent).toContain("正在读取图片…");
  });
});
```

> 「空态显示」那条断言的文案以实现为准——组件里的空态提示若不含「选择」二字，
> 就把断言改成实际文案，不要反过来为了迁就测试改 UI 文案。

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run plugins/image-watermark/src/WatermarkPreview.test.tsx`
Expected: FAIL —— 找不到模块 `./WatermarkPreview`

- [ ] **Step 3: 实现**

一个 `<canvas>` 用 `useEffect` `putImageData` 显示 worker 返回的预览位图；
容器上绑 `onPointerDown` / `onPointerMove` / `onPointerUp`，仅当
`placement.mode === "free"` 时把指针位置换算成归一化坐标并 `onFreeMove`。
坐标换算与 012 Task 22 的 `toNormPoint` 相同：`getBoundingClientRect` 后按宽高归一。
`onPointerDown` 里调 `setPointerCapture`；容器 `touch-action: none`。

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run plugins/image-watermark/src/WatermarkPreview.test.tsx`
Expected: PASS（6 项）

- [ ] **Step 5: 提交**

```bash
git add plugins/image-watermark
git commit -m "feat: add watermark preview with free drag positioning"
```

---

## Task 9: 参数面板、批量与 ZIP 导出

**Files:**
- Create: `plugins/image-watermark/src/WatermarkControls.tsx`
- Modify: `plugins/image-watermark/src/ImageWatermarkPlugin.tsx`
- Modify: `plugins/image-watermark/src/styles.css`

**Interfaces:**
- Consumes: `usePluginWorker` from `@repo/plugin-sdk`；
  `ImageDropZone` / `BatchSummaryPanel` / `buildZip` / `downloadZip` / `downloadBlob` /
  `buildOutputName` / `uniqueName` / `formatBytes` / `QueueItem` / `useObjectUrls`
  from `@repo/image-core`；Task 2–8 的全部产出

- [ ] **Step 1: 实现 WatermarkControls.tsx**

分四组：
1. **水印内容** —— 文字 / Logo 切换；文字组有输入框、字号、颜色、字重、描边方式；
   Logo 组有文件选择与宽度百分比
2. **定位** —— 三种模式切换；锚点模式给九宫格按钮与两个偏移滑杆；
   自由模式提示「在预览上拖动」；平铺模式给角度、横纵间距、错位开关
3. **通用** —— 不透明度、旋转角
4. **预设** —— 「保存为默认」按钮，调 `savePreset`

- [ ] **Step 2: 实现外壳**

`ImageWatermarkPlugin.tsx` 负责：

- 队列：`QueueItem<RenderResult>` 数组，复用 `ImageDropZone` 与 `BatchSummaryPanel`
- 预览：始终针对**当前选中的队列项**（默认第一项），参数变更去抖 80ms 后发 `preview`
- Logo：选择文件后立即发一次 `setLogo`，切换或清除时再发
- 启动时 `loadPreset()`，有则用它初始化，无则用 `DEFAULT_SETTINGS`
- 批量导出：**串行**遍历队列逐个发 `render`，每完成一项更新该项状态；
  全部完成后 `buildZip` + `downloadZip`；单张时直接 `downloadBlob`
- 输出格式下拉包含「保持原格式」，选中时逐图按 `item.file.type` 决定格式；
  该类型不在支持列表内则退回 PNG
- 文件名用 `buildOutputName` + `uniqueName`，保证 ZIP 内不冲突
- 卸载时发 `release`

- [ ] **Step 3: 手动端到端验证**

Run: `bun studio:dev`，打开 `/image-watermark`

1. 丢一张图 → 预览出现默认文字水印
2. 改文字、字号、颜色 → 预览跟随
3. 切九个锚点 → 位置正确
4. 切自由模式 → 能在预览上拖动
5. 切平铺 → 满图铺开，改角度与间距生效
6. 丢多张图 → 批量导出 ZIP，逐张都带水印

- [ ] **Step 4: 全量测试与构建**

Run: `bun run test && bun typecheck && bun lint && bun studio:build`
Expected: 全绿

- [ ] **Step 5: 提交**

```bash
git add plugins/image-watermark
git commit -m "feat: assemble image-watermark with batch export"
```

---

## Task 10: 字体验证关卡与收尾

**这一步的结果可能改变实现，必须真做，不能跳过。**

- [ ] **Step 1: 执行字体渲染验证**

按 `specs/013-image-watermark/browser-verification.md` 的「一、字体渲染（决策项）」，
在 Chrome / Firefox / Safari 上各跑一遍，用例文本含简体、繁体、英文、数字、emoji、生僻字。

- [ ] **Step 2: 若任一浏览器失败，启用备案**

把 `renderMarkCell` 的文字分支从 worker 移到主线程：在
`ImageWatermarkPlugin.tsx` 里用 DOM `<canvas>` 绘制文字层，
`transferToImageBitmap()` 后随 `preview` / `render` 请求一并转移给 worker，
worker 端改为直接 `drawImage` 该位图。

`protocol.ts` 的两个 payload 相应增加可选字段：

```ts
/** 主线程绘制备案：worker 内 CJK 渲染不可用时，文字层由主线程渲染后转移进来。 */
textLayer?: ImageBitmap;
```

**在 `text-layer.ts` 顶部的注释里记录是哪个浏览器、什么现象导致启用了备案。**

- [ ] **Step 3: 执行其余浏览器验证**

`browser-verification.md` 的第二至四组全部条目。其中**「尺寸悬殊的一批图」**
与**「平铺四角不留空」**是最高优先级：前者不过回看 `lib/layout.ts`，
后者不过回看 `lib/tile.ts`。

- [ ] **Step 4: 逐条核对验收标准**

对照 `specs/013-image-watermark/spec.md` 的七条验收标准逐项确认。

- [ ] **Step 5: 提交并回到 012**

```bash
git add -A plugins/image-watermark specs/013-image-watermark
git commit -m "docs: record watermark browser verification results"
```

本计划完成。回到 `specs/012-image-mosaic/plan.md` 的 **Task 15**（阶段 5）。
