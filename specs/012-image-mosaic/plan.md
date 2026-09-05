# Image Mosaic 与共享资产底座 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 建立全站模型资产层与共享几何模块，并在 `/image-mosaic` 交付区域级打码工具（矩形 + 笔刷，马赛克 / 模糊 / 纯色块，可选人脸自动识别）。

**Architecture:** 三层。底层 `@repo/model-core` 负责模型的多镜像下载、SHA-256 校验与缓存（键与镜像解耦）；中层 `@repo/image-core` 新增 `geometry`（归一化矩形、命中测试、手柄缩放、遮罩光栅化）与 `pixels`（自 image-adjust 上移的模糊原语）；上层 image-mosaic 插件把每个形状归约为「包围盒 + 覆盖遮罩」，由单一合成函数施加三种效果。像素运算在无 ORT 依赖的 `worker.ts`，人脸检测在按需创建的 `face.worker.ts`。

**Tech Stack:** Bun workspaces、TypeScript 5.8、React 19、onnxruntime-web 1.23（仅 face worker）、Vitest + happy-dom。

**Spec:** `specs/012-image-mosaic/spec.md`（含第 1 部分共享底座）。人工验证清单见同目录 `browser-verification.md`。

## 执行顺序

本计划覆盖 spec §2.8 的阶段 **1、2、3、5、6、7**。阶段 4（image-watermark）在
`specs/013-image-watermark/plan.md`，**必须在本计划的 Task 14 完成之后、Task 15 开始之前执行**。
理由见 spec §2.8：水印不碰 ORT 也不碰遮罩光栅化，用它先验证底座最便宜。

## Global Constraints

- 单文件 <800 行；逻辑函数 <50 行（JSX render body 豁免，但不得为凑数字把 JSX 拆成微组件）；无深嵌套（>4 层）。
- 不可变更新：一律返回新对象，禁止原地改。
- 避免 `any`；组件 props 用具名 `type`，不用 `React.FC`。
- 不引入 `@testing-library/*`；React hook/组件测试用 `createRoot` + `act` + Harness，范式见 `packages/plugin-sdk/src/use-plugin-worker.test.tsx` 与 `plugins/video-resize/src/CropCanvas.test.tsx`。
- 除 `onnxruntime-web`（已在仓库内，仅 face worker 使用）外，不新增运行时依赖。
- 所有面向用户的文案为简体中文。
- **测试命令是 `bun run test`，不是 `bun test`**——后者被 Bun 内建 runner 遮蔽，会绕过 happy-dom 报假失败。聚焦运行用 `bun vitest run <path>`。
- 提交信息格式 `<type>: <description>`，**不加署名**。
- 预览代理图最长边固定为 **1600**（`PREVIEW_MAX_SIDE`），对应 spec 的「预览跑在最长边 ≤ 1600px 的代理图上」。该常量定义在插件的 `protocol.ts` 并被外壳复用，不要在两处各写一个字面量。
- 新包只要带 `vite.config.ts`（`defineProject({ test: { environment: "happy-dom" } })`）即被根 `vitest.workspace.ts` 的 `packages/*` / `plugins/*` 通配自动纳入，**不要改工作区配置**。
- **新建包或插件时，必须把 `{ "path": "./<dir>" }` 加进仓库根 `tsconfig.json` 的 `references`。** 漏掉会让 `bun typecheck`（`tsc --build`）不独立构建该 project，只靠消费方传递引用带过，包内部无人 import 的类型错误因此不被发现。（Task 1 建 model-core 时漏了这一步，由 Task 6+7 补上。）
- Worker 内**只能**从 `@repo/image-core/io`、`@repo/image-core/geometry`、`@repo/image-core/pixels`、`@repo/model-core` 引入，**禁止**从 `@repo/image-core` 根 barrel 引入（根 barrel 导出 `.tsx`，Vite 的 React Refresh preamble 会在 Worker 里解引用 `window` 并杀死 worker）。

## File Structure

| 文件 | 职责 |
|---|---|
| `packages/model-core/index.ts` | 唯一入口。无 React、无 DOM 组件 |
| `packages/model-core/src/registry.ts` | ★ `ModelAsset` 类型与 `parseModelAsset` 校验 |
| `packages/model-core/src/cache-key.ts` | ★ `modelCacheKey`：与镜像解耦的稳定键 |
| `packages/model-core/src/fetch.ts` | ★ `fetchModel`：多镜像降级 + 流式进度 + SHA-256 |
| `packages/model-core/src/cache.ts` | `getCacheStatus` / `clearModel` / `listCachedModels` |
| `packages/model-core/src/migrate.ts` | ★ `migrateLegacyKeys`：旧 URL 键 → 稳定键 |
| `packages/model-core/src/ort/capability.ts` | 自 background-remover 原样搬移 |
| `packages/model-core/src/ort/runtime-paths.ts` | 自 background-remover 原样搬移（保留 jsep 26.8MB 警告注释） |
| `packages/image-core/geometry.ts` | 新增 worker 安全子路径 barrel |
| `packages/image-core/src/geometry/rect.ts` | ★ `NormRect` ↔ 像素矩形、钳制、拖拽归一化 |
| `packages/image-core/src/geometry/hit-test.ts` | 命中矩形 / 命中手柄 |
| `packages/image-core/src/geometry/resize.ts` | 八向手柄缩放 |
| `packages/image-core/src/geometry/mask.ts` | ★ `CoverageMask`；矩形与描点连线光栅化 |
| `packages/image-core/pixels.ts` | 新增 worker 安全子路径 barrel |
| `packages/image-core/src/pixels/{blur,pixels}.ts` | 自 `plugins/image-adjust/src/lib/` 原样上移 |
| `packages/plugin-sdk/src/manifest.ts` | `network` 联合类型增加 `optional-model-download` |
| `apps/studio/lib/tool-catalog.ts` | `deriveTags` 处理新取值 |
| `apps/studio/lib/plugin-registry.ts` | `describeNetwork` 处理新取值；注册新插件 |
| `apps/studio/routes/models.tsx` | 模型管理面板（不属于任何插件） |
| `plugins/image-mosaic/src/lib/regions.ts` | ★ `Region` 模型与不可变增删改 |
| `plugins/image-mosaic/src/lib/regions-proxy.ts` | ★ 全分辨率参数 → 代理图参数 |
| `plugins/image-mosaic/src/lib/shape-mask.ts` | `Shape` → `CoverageMask` |
| `plugins/image-mosaic/src/lib/composite.ts` | ★ 按遮罩施加效果 |
| `plugins/image-mosaic/src/lib/pixelate.ts` | 马赛克原语 |
| `plugins/image-mosaic/src/lib/history.ts` | 撤销栈 |
| `plugins/image-mosaic/src/lib/yunet.ts` | YuNet 前后处理 + NMS |
| `plugins/image-mosaic/src/worker.ts` | 像素运算，**不依赖 onnxruntime** |
| `plugins/image-mosaic/src/face.worker.ts` | 懒加载 ORT + YuNet |
| `plugins/image-mosaic/src/RegionCanvas.tsx` | 指针 / 键盘交互覆盖层 |
| `plugins/image-mosaic/src/RegionList.tsx` | 区域列表与逐区域参数 |
| `plugins/image-mosaic/src/ImageMosaicPlugin.tsx` | 外壳与状态编排 |

★ = 该文件的正确性决定验收，测试必须充分。

---

# 阶段 1：packages/model-core

## Task 1: model-core 包骨架与 ModelAsset 注册表

**Files:**
- Create: `packages/model-core/package.json`
- Create: `packages/model-core/tsconfig.json`
- Create: `packages/model-core/vite.config.ts`
- Create: `packages/model-core/index.ts`
- Create: `packages/model-core/src/registry.ts`
- Test: `packages/model-core/src/registry.test.ts`

**Interfaces:**
- Consumes: 无
- Produces:
  ```ts
  export type ModelAsset = {
    id: string;
    label: string;
    sizeBytes: number;
    sha256: string;
    mirrors: readonly string[];
    /** 旧版本用过的缓存键（下载 URL 本身）。见 Task 5，可在若干版本后删除。 */
    legacyCacheKeys?: readonly string[];
  };
  export function parseModelAsset(data: unknown): ModelAsset;
  ```

- [ ] **Step 1: 创建包骨架**

`packages/model-core/package.json`：

```json
{
  "name": "@repo/model-core",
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
  "devDependencies": {
    "@repo/typescript-config": "workspace:*",
    "happy-dom": "^20.0.11",
    "typescript": "~6.0.2",
    "vitest": "~4.0.16"
  }
}
```

`packages/model-core/vite.config.ts`：

```ts
import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    environment: "happy-dom",
  },
});
```

`packages/model-core/tsconfig.json`：复制 `packages/image-core/tsconfig.json` 的内容。

- [ ] **Step 2: 写失败的测试**

`packages/model-core/src/registry.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { parseModelAsset } from "./registry";

const valid = {
  id: "yunet-face-2023mar",
  label: "YuNet 人脸检测",
  sizeBytes: 232589,
  sha256: "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4",
  mirrors: ["https://example.com/a.onnx", "https://example.org/a.onnx"],
};

describe("parseModelAsset", () => {
  it("接受合法条目并原样返回", () => {
    expect(parseModelAsset(valid)).toEqual(valid);
  });

  it("拒绝空镜像列表", () => {
    expect(() => parseModelAsset({ ...valid, mirrors: [] })).toThrow();
  });

  it("拒绝非 64 位十六进制的 sha256", () => {
    expect(() => parseModelAsset({ ...valid, sha256: "abc" })).toThrow();
  });

  it("拒绝非正整数的 sizeBytes", () => {
    expect(() => parseModelAsset({ ...valid, sizeBytes: 0 })).toThrow();
  });

  it("id 不得含斜杠——它要进缓存键的路径段", () => {
    expect(() => parseModelAsset({ ...valid, id: "a/b" })).toThrow();
  });

  it("legacyCacheKeys 可省略", () => {
    expect(parseModelAsset(valid).legacyCacheKeys).toBeUndefined();
  });
});
```

- [ ] **Step 3: 运行测试确认失败**

Run: `bun vitest run packages/model-core/src/registry.test.ts`
Expected: FAIL —— 找不到模块 `./registry`

- [ ] **Step 4: 实现**

`packages/model-core/src/registry.ts`：

```ts
/**
 * @file 模型资产的声明式描述。
 *
 * 下载源是可替换的（镜像），身份不是。因此 `id` + `sha256` 才是这条资产的标识，
 * `mirrors` 只是拿到同一份字节的若干条路。缓存键由前者派生，见 `cache-key.ts`。
 */

export type ModelAsset = {
  /** 稳定标识，进缓存键的路径段，因此不得含斜杠 */
  id: string;
  label: string;
  sizeBytes: number;
  /** 小写十六进制，64 位 */
  sha256: string;
  /** 有序，逐个降级 */
  mirrors: readonly string[];
  /**
   * 旧版本以「下载 URL 本身」为缓存键留下的记录。命中后迁移到稳定键，见 `migrate.ts`。
   * 迁移窗口过后可以连同 `migrate.ts` 一并删除。
   */
  legacyCacheKeys?: readonly string[];
};

const SHA256_PATTERN = /^[0-9a-f]{64}$/;

function requireString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`模型资产字段 ${field} 必须是非空字符串。`);
  }
  return value;
}

export function parseModelAsset(data: unknown): ModelAsset {
  if (typeof data !== "object" || data === null) {
    throw new Error("模型资产必须是对象。");
  }
  const raw = data as Record<string, unknown>;

  const id = requireString(raw.id, "id");
  if (id.includes("/")) {
    throw new Error("模型资产 id 不得包含斜杠——它是缓存键的一个路径段。");
  }

  const sha256 = requireString(raw.sha256, "sha256");
  if (!SHA256_PATTERN.test(sha256)) {
    throw new Error("模型资产 sha256 必须是 64 位小写十六进制。");
  }

  const sizeBytes = raw.sizeBytes;
  if (typeof sizeBytes !== "number" || !Number.isInteger(sizeBytes) || sizeBytes <= 0) {
    throw new Error("模型资产 sizeBytes 必须是正整数。");
  }

  const mirrors = raw.mirrors;
  if (!Array.isArray(mirrors) || mirrors.length === 0) {
    throw new Error("模型资产至少需要一个镜像。");
  }
  const parsedMirrors = mirrors.map((entry, index) =>
    requireString(entry, `mirrors[${index}]`),
  );

  const legacy = raw.legacyCacheKeys;
  const legacyCacheKeys =
    legacy === undefined
      ? undefined
      : (legacy as unknown[]).map((entry, index) =>
          requireString(entry, `legacyCacheKeys[${index}]`),
        );

  return {
    id,
    label: requireString(raw.label, "label"),
    sizeBytes,
    sha256,
    mirrors: parsedMirrors,
    ...(legacyCacheKeys ? { legacyCacheKeys } : {}),
  };
}
```

`packages/model-core/index.ts`：

```ts
export type { ModelAsset } from "./src/registry";
export { parseModelAsset } from "./src/registry";
```

- [ ] **Step 5: 运行测试确认通过**

Run: `bun vitest run packages/model-core/src/registry.test.ts`
Expected: PASS（6 项）

- [ ] **Step 6: 提交**

```bash
git add packages/model-core
git commit -m "feat: add @repo/model-core with ModelAsset registry"
```

---

## Task 2: 与镜像解耦的稳定缓存键

**Files:**
- Create: `packages/model-core/src/cache-key.ts`
- Test: `packages/model-core/src/cache-key.test.ts`
- Modify: `packages/model-core/index.ts`

**Interfaces:**
- Consumes: `ModelAsset`（Task 1）
- Produces:
  ```ts
  export const MODEL_CACHE_NAME = "dabang-models-v1";
  export function modelCacheKey(asset: ModelAsset): string;
  ```

- [ ] **Step 1: 写失败的测试**

`packages/model-core/src/cache-key.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { modelCacheKey } from "./cache-key";
import type { ModelAsset } from "./registry";

const asset: ModelAsset = {
  id: "yunet-face-2023mar",
  label: "YuNet 人脸检测",
  sizeBytes: 232589,
  sha256: "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4",
  mirrors: ["https://huggingface.co/a.onnx", "https://hf-mirror.com/a.onnx"],
};

describe("modelCacheKey", () => {
  it("由 id 与 sha256 派生", () => {
    expect(modelCacheKey(asset)).toBe(
      "https://models.dabang.dev/yunet-face-2023mar/8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4",
    );
  });

  it("换镜像顺序不改变键——这正是它存在的理由", () => {
    const swapped: ModelAsset = { ...asset, mirrors: [...asset.mirrors].reverse() };
    expect(modelCacheKey(swapped)).toBe(modelCacheKey(asset));
  });

  it("换 sha256 就是另一份资产", () => {
    const other: ModelAsset = { ...asset, sha256: "0".repeat(64) };
    expect(modelCacheKey(other)).not.toBe(modelCacheKey(asset));
  });

  it("产出的键是合法 URL——Cache API 要求键能构造成 Request", () => {
    expect(() => new URL(modelCacheKey(asset))).not.toThrow();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run packages/model-core/src/cache-key.test.ts`
Expected: FAIL —— 找不到模块 `./cache-key`

- [ ] **Step 3: 实现**

`packages/model-core/src/cache-key.ts`：

```ts
import type { ModelAsset } from "./registry";

export const MODEL_CACHE_NAME = "dabang-models-v1";

/**
 * 该域名不需要真实存在，也永远不会被请求——Cache API 只要求键能构造成 Request，
 * 所以它必须是个合法 URL。
 */
const KEY_ORIGIN = "https://models.dabang.dev";

/**
 * 缓存键必须与下载源无关。
 *
 * 早先的实现用下载 URL 本身作键；引入镜像后，同一份模型从主源命中与从备源命中会写成
 * 两条记录，用户换个网络环境就要重下一遍（ISNet 是 176 MB）。由 id + sha256 派生则
 * 天然免疫：同样的字节永远同一个键。
 */
export function modelCacheKey(asset: ModelAsset): string {
  return `${KEY_ORIGIN}/${asset.id}/${asset.sha256}`;
}
```

`packages/model-core/index.ts` 追加：

```ts
export { MODEL_CACHE_NAME, modelCacheKey } from "./src/cache-key";
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run packages/model-core/src/cache-key.test.ts`
Expected: PASS（4 项）

- [ ] **Step 5: 提交**

```bash
git add packages/model-core
git commit -m "feat: derive model cache key from id and hash, not mirror url"
```

---

## Task 3: 多镜像下载与校验（本阶段最关键）

下载被拆成两层：`downloadModel` 只管「拿到经校验的字节」，不碰 Cache API，因此可以用
假 fetch 完整单测；`fetchModel`（Task 4）在其外面包一层缓存。

**Files:**
- Create: `packages/model-core/src/fetch.ts`
- Test: `packages/model-core/src/fetch.test.ts`
- Modify: `packages/model-core/index.ts`

**Interfaces:**
- Consumes: `ModelAsset`（Task 1）
- Produces:
  ```ts
  export type ProgressFn = (received: number, total: number | null) => void;
  export type DownloadOptions = {
    signal?: AbortSignal;
    fetchImpl?: typeof fetch;
  };
  export async function downloadModel(
    asset: ModelAsset,
    onProgress: ProgressFn,
    options?: DownloadOptions,
  ): Promise<ArrayBuffer>;
  export async function sha256Hex(buffer: ArrayBuffer): Promise<string>;
  ```

- [ ] **Step 1: 写失败的测试**

`packages/model-core/src/fetch.test.ts`：

```ts
import { describe, expect, it, vi } from "vitest";
import { downloadModel, sha256Hex } from "./fetch";
import type { ModelAsset } from "./registry";

const PAYLOAD = new TextEncoder().encode("pretend this is a 232589-byte onnx file");
// git-lfs 指针：HTTP 200，内容是文本。jsDelivr 经 GitHub 取 opencv_zoo 就是这个结果。
const LFS_POINTER = new TextEncoder().encode(
  "version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 232589\n",
);

function streamed(bytes: Uint8Array): Response {
  // 切成两块，好让进度回调被调用不止一次
  const mid = Math.floor(bytes.length / 2);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes.slice(0, mid));
      controller.enqueue(bytes.slice(mid));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "Content-Length": String(bytes.length) },
  });
}

async function assetFor(bytes: Uint8Array, mirrors: string[]): Promise<ModelAsset> {
  return {
    id: "test-model",
    label: "测试模型",
    sizeBytes: bytes.length,
    sha256: await sha256Hex(bytes.slice().buffer),
    mirrors,
  };
}

describe("downloadModel", () => {
  it("首个镜像成功时返回字节并回报进度", async () => {
    const asset = await assetFor(PAYLOAD, ["https://a.test/m"]);
    const fetchImpl = vi.fn(async () => streamed(PAYLOAD));
    const progress: number[] = [];

    const buffer = await downloadModel(asset, (received) => progress.push(received), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(new Uint8Array(buffer)).toEqual(PAYLOAD);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(progress.at(-1)).toBe(PAYLOAD.length);
    expect(progress.length).toBeGreaterThan(1);
  });

  it("首个镜像网络错误时降级到下一个", async () => {
    const asset = await assetFor(PAYLOAD, ["https://a.test/m", "https://b.test/m"]);
    const fetchImpl = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(streamed(PAYLOAD));

    const buffer = await downloadModel(asset, () => {}, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(new Uint8Array(buffer)).toEqual(PAYLOAD);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("HTTP 200 但校验失败（LFS 指针）也必须降级，而不是报错", async () => {
    const asset = await assetFor(PAYLOAD, ["https://a.test/m", "https://b.test/m"]);
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(streamed(LFS_POINTER))
      .mockResolvedValueOnce(streamed(PAYLOAD));

    const buffer = await downloadModel(asset, () => {}, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(new Uint8Array(buffer)).toEqual(PAYLOAD);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("非 2xx 响应也降级", async () => {
    const asset = await assetFor(PAYLOAD, ["https://a.test/m", "https://b.test/m"]);
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response("nope", { status: 503 }))
      .mockResolvedValueOnce(streamed(PAYLOAD));

    const buffer = await downloadModel(asset, () => {}, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(new Uint8Array(buffer)).toEqual(PAYLOAD);
  });

  it("全部镜像耗尽后抛出中文错误", async () => {
    const asset = await assetFor(PAYLOAD, ["https://a.test/m", "https://b.test/m"]);
    const fetchImpl = vi.fn(async () => streamed(LFS_POINTER));

    await expect(
      downloadModel(asset, () => {}, { fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).rejects.toThrow(/模型/);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("每次尝试的进度从 0 重新开始", async () => {
    const asset = await assetFor(PAYLOAD, ["https://a.test/m", "https://b.test/m"]);
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(streamed(LFS_POINTER))
      .mockResolvedValueOnce(streamed(PAYLOAD));
    const progress: number[] = [];

    await downloadModel(asset, (received) => progress.push(received), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    // 第二次尝试的首个回调必须回到一个小于上一次累计值的数，而不是接着往上加
    const restartIndex = progress.findIndex((value, index) => index > 0 && value < progress[index - 1]);
    expect(restartIndex).toBeGreaterThan(0);
  });

  it("已 abort 的 signal 直接抛 AbortError，不发请求", async () => {
    const asset = await assetFor(PAYLOAD, ["https://a.test/m"]);
    const controller = new AbortController();
    controller.abort();
    const fetchImpl = vi.fn(async () => streamed(PAYLOAD));

    await expect(
      downloadModel(asset, () => {}, {
        signal: controller.signal,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/Abort/i);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run packages/model-core/src/fetch.test.ts`
Expected: FAIL —— 找不到模块 `./fetch`

- [ ] **Step 3: 实现**

`packages/model-core/src/fetch.ts`：

```ts
import type { ModelAsset } from "./registry";

export type ProgressFn = (received: number, total: number | null) => void;

export type DownloadOptions = {
  signal?: AbortSignal;
  /** 注入点，仅供测试；生产走全局 fetch。 */
  fetchImpl?: typeof fetch;
};

export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

async function readBody(
  response: Response,
  onProgress: ProgressFn,
): Promise<ArrayBuffer> {
  const totalHeader = response.headers.get("Content-Length");
  const total = totalHeader ? Number(totalHeader) : null;

  if (!response.body) {
    const buffer = await response.arrayBuffer();
    onProgress(buffer.byteLength, total);
    return buffer;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    onProgress(received, total);
  }

  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes.buffer;
}

/**
 * 逐个镜像尝试，直到拿到校验通过的字节。
 *
 * 校验失败之所以也降级而非直接失败：CDN 返回错误页、或仓库用 git-lfs 时返回 131 字节的
 * 指针文本，HTTP 状态码同样是 200，内容却不是模型。把这种情况当作「这个镜像不可用」，
 * 比让整个下载失败更贴近现实。（实测：cdn.jsdelivr.net 经 GitHub 取 opencv_zoo 即如此。）
 */
export async function downloadModel(
  asset: ModelAsset,
  onProgress: ProgressFn,
  options: DownloadOptions = {},
): Promise<ArrayBuffer> {
  const { signal, fetchImpl = fetch } = options;
  const expected = asset.sha256.toLowerCase();

  for (const url of asset.mirrors) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    // 每个镜像自己从 0 开始报进度，否则界面会看到进度条倒退或超过 100%。
    onProgress(0, asset.sizeBytes);

    try {
      const response = await fetchImpl(url, { signal });
      if (!response.ok) continue;

      const buffer = await readBody(response, onProgress);
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      if ((await sha256Hex(buffer)) !== expected) continue;

      return buffer;
    } catch (error) {
      // 用户主动取消不是「这个镜像不行」，不能吞掉去试下一个。
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      continue;
    }
  }

  throw new Error("模型下载失败：所有下载源均不可用，请检查网络后重试。");
}
```

`packages/model-core/index.ts` 追加：

```ts
export type { DownloadOptions, ProgressFn } from "./src/fetch";
export { downloadModel, sha256Hex } from "./src/fetch";
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run packages/model-core/src/fetch.test.ts`
Expected: PASS（7 项）

- [ ] **Step 5: 提交**

```bash
git add packages/model-core
git commit -m "feat: download models across ordered mirrors with checksum fallback"
```

---

## Task 4: 缓存读写与列举

**Files:**
- Create: `packages/model-core/src/cache.ts`
- Test: `packages/model-core/src/cache.test.ts`
- Modify: `packages/model-core/index.ts`

**Interfaces:**
- Consumes: `ModelAsset`、`modelCacheKey`、`MODEL_CACHE_NAME`、`downloadModel`、`ProgressFn`
- Produces:
  ```ts
  export type CacheStatus = "checking" | "cached" | "missing" | "unknown";
  export type CacheLike = {
    match(key: string): Promise<Response | undefined>;
    put(key: string, response: Response): Promise<void>;
    delete(key: string): Promise<boolean>;
  };
  export type CacheOpener = (name: string) => Promise<CacheLike>;
  export type CachedModel = { asset: ModelAsset; bytes: number };

  export function getCacheStatus(asset: ModelAsset, opener?: CacheOpener): Promise<CacheStatus>;
  export function clearModel(asset: ModelAsset, opener?: CacheOpener): Promise<void>;
  export function listCachedModels(
    assets: readonly ModelAsset[],
    opener?: CacheOpener,
  ): Promise<CachedModel[]>;
  export function fetchModel(
    asset: ModelAsset,
    onProgress: ProgressFn,
    options?: { signal?: AbortSignal; fetchImpl?: typeof fetch; opener?: CacheOpener },
  ): Promise<ArrayBuffer>;
  ```

> `CacheOpener` 这个注入点是为了可测：happy-dom 不提供 `caches`。生产代码一律省略该参数。

- [ ] **Step 1: 写失败的测试**

`packages/model-core/src/cache.test.ts`：

```ts
import { describe, expect, it, vi } from "vitest";
import {
  clearModel,
  fetchModel,
  getCacheStatus,
  listCachedModels,
  type CacheLike,
  type CacheOpener,
} from "./cache";
import { modelCacheKey } from "./cache-key";
import { sha256Hex } from "./fetch";
import type { ModelAsset } from "./registry";

const PAYLOAD = new TextEncoder().encode("model bytes");

function fakeCache(): { cache: CacheLike; opener: CacheOpener; store: Map<string, ArrayBuffer> } {
  const store = new Map<string, ArrayBuffer>();
  const cache: CacheLike = {
    async match(key) {
      const hit = store.get(key);
      return hit ? new Response(hit) : undefined;
    },
    async put(key, response) {
      store.set(key, await response.arrayBuffer());
    },
    async delete(key) {
      return store.delete(key);
    },
  };
  return { cache, opener: async () => cache, store };
}

async function makeAsset(): Promise<ModelAsset> {
  return {
    id: "test-model",
    label: "测试模型",
    sizeBytes: PAYLOAD.length,
    sha256: await sha256Hex(PAYLOAD.slice().buffer),
    mirrors: ["https://a.test/m"],
  };
}

describe("缓存", () => {
  it("未缓存时状态为 missing", async () => {
    const asset = await makeAsset();
    const { opener } = fakeCache();
    expect(await getCacheStatus(asset, opener)).toBe("missing");
  });

  it("缓存后状态为 cached", async () => {
    const asset = await makeAsset();
    const { opener, store } = fakeCache();
    store.set(modelCacheKey(asset), PAYLOAD.slice().buffer);
    expect(await getCacheStatus(asset, opener)).toBe("cached");
  });

  it("Cache API 不可用时状态为 unknown 而不是抛错", async () => {
    const asset = await makeAsset();
    const opener: CacheOpener = async () => {
      throw new Error("no caches here");
    };
    expect(await getCacheStatus(asset, opener)).toBe("unknown");
  });

  it("fetchModel 命中缓存则不发请求", async () => {
    const asset = await makeAsset();
    const { opener, store } = fakeCache();
    store.set(modelCacheKey(asset), PAYLOAD.slice().buffer);
    const fetchImpl = vi.fn();

    const buffer = await fetchModel(asset, () => {}, {
      opener,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(new Uint8Array(buffer)).toEqual(PAYLOAD);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("fetchModel 未命中则下载并写入缓存", async () => {
    const asset = await makeAsset();
    const { opener, store } = fakeCache();
    const fetchImpl = vi.fn(async () => new Response(PAYLOAD.slice()));

    await fetchModel(asset, () => {}, {
      opener,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(store.has(modelCacheKey(asset))).toBe(true);
  });

  it("clearModel 删除该资产的缓存", async () => {
    const asset = await makeAsset();
    const { opener, store } = fakeCache();
    store.set(modelCacheKey(asset), PAYLOAD.slice().buffer);

    await clearModel(asset, opener);

    expect(store.has(modelCacheKey(asset))).toBe(false);
  });

  it("listCachedModels 只列出已缓存的，并给出真实字节数", async () => {
    const cached = await makeAsset();
    const absent: ModelAsset = { ...cached, id: "other-model" };
    const { opener, store } = fakeCache();
    store.set(modelCacheKey(cached), PAYLOAD.slice().buffer);

    const list = await listCachedModels([cached, absent], opener);

    expect(list).toHaveLength(1);
    expect(list[0].asset.id).toBe("test-model");
    expect(list[0].bytes).toBe(PAYLOAD.length);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run packages/model-core/src/cache.test.ts`
Expected: FAIL —— 找不到模块 `./cache`

- [ ] **Step 3: 实现**

`packages/model-core/src/cache.ts`：

```ts
import { MODEL_CACHE_NAME, modelCacheKey } from "./cache-key";
import { downloadModel, type ProgressFn } from "./fetch";
import type { ModelAsset } from "./registry";

export type CacheStatus = "checking" | "cached" | "missing" | "unknown";

/** Cache API 的最小可用面。抽出来是为了在无 `caches` 的测试环境里注入假实现。 */
export type CacheLike = {
  match(key: string): Promise<Response | undefined>;
  put(key: string, response: Response): Promise<void>;
  delete(key: string): Promise<boolean>;
};

export type CacheOpener = (name: string) => Promise<CacheLike>;

export type CachedModel = { asset: ModelAsset; bytes: number };

const defaultOpener: CacheOpener = (name) =>
  caches.open(name) as unknown as Promise<CacheLike>;

export async function getCacheStatus(
  asset: ModelAsset,
  opener: CacheOpener = defaultOpener,
): Promise<CacheStatus> {
  try {
    const cache = await opener(MODEL_CACHE_NAME);
    return (await cache.match(modelCacheKey(asset))) ? "cached" : "missing";
  } catch {
    // 隐私模式或被策略禁用时 caches 会抛。这不是错误，只是无从得知。
    return "unknown";
  }
}

export async function clearModel(
  asset: ModelAsset,
  opener: CacheOpener = defaultOpener,
): Promise<void> {
  const cache = await opener(MODEL_CACHE_NAME);
  await cache.delete(modelCacheKey(asset));
}

export async function listCachedModels(
  assets: readonly ModelAsset[],
  opener: CacheOpener = defaultOpener,
): Promise<CachedModel[]> {
  const cache = await opener(MODEL_CACHE_NAME);
  const found: CachedModel[] = [];
  for (const asset of assets) {
    const hit = await cache.match(modelCacheKey(asset));
    if (!hit) continue;
    // 报真实字节数而不是 asset.sizeBytes：面板要告诉用户设备上实际占了多少。
    found.push({ asset, bytes: (await hit.arrayBuffer()).byteLength });
  }
  return found;
}

export type FetchModelOptions = {
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  opener?: CacheOpener;
};

export async function fetchModel(
  asset: ModelAsset,
  onProgress: ProgressFn,
  options: FetchModelOptions = {},
): Promise<ArrayBuffer> {
  const { signal, fetchImpl, opener = defaultOpener } = options;
  const key = modelCacheKey(asset);
  const cache = await opener(MODEL_CACHE_NAME);

  const cached = await cache.match(key);
  if (cached) return cached.arrayBuffer();

  const buffer = await downloadModel(asset, onProgress, { signal, fetchImpl });
  await cache.put(key, new Response(buffer));
  return buffer;
}
```

`packages/model-core/index.ts` 追加：

```ts
export type {
  CacheLike,
  CacheOpener,
  CacheStatus,
  CachedModel,
  FetchModelOptions,
} from "./src/cache";
export {
  clearModel,
  fetchModel,
  getCacheStatus,
  listCachedModels,
} from "./src/cache";
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run packages/model-core/src/cache.test.ts`
Expected: PASS（7 项）

- [ ] **Step 5: 提交**

```bash
git add packages/model-core
git commit -m "feat: add model cache read, clear and listing"
```

---

## Task 5: 旧缓存键迁移

没有这一步，background-remover 的既有用户升级后要重下 176 MB。

**Files:**
- Create: `packages/model-core/src/migrate.ts`
- Test: `packages/model-core/src/migrate.test.ts`
- Modify: `packages/model-core/src/cache.ts`（`fetchModel` 与 `getCacheStatus` 先尝试迁移）
- Modify: `packages/model-core/index.ts`

**Interfaces:**
- Consumes: `ModelAsset`、`modelCacheKey`、`CacheLike`
- Produces:
  ```ts
  export async function migrateLegacyKeys(
    asset: ModelAsset,
    cache: CacheLike,
  ): Promise<boolean>;
  ```
  返回是否发生了迁移。

- [ ] **Step 1: 写失败的测试**

`packages/model-core/src/migrate.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import type { CacheLike } from "./cache";
import { modelCacheKey } from "./cache-key";
import { migrateLegacyKeys } from "./migrate";
import type { ModelAsset } from "./registry";

const LEGACY = "https://huggingface.co/x/model.onnx";
const PAYLOAD = new TextEncoder().encode("old cached bytes");

const asset: ModelAsset = {
  id: "isnet-general-use",
  label: "ISNet General Use",
  sizeBytes: PAYLOAD.length,
  sha256: "4c56bbc21588459dda11efba5a4a8ee163969da109ae170fb1988c1c2ea4a90a",
  mirrors: [LEGACY, "https://hf-mirror.com/x/model.onnx"],
  legacyCacheKeys: [LEGACY],
};

function fakeCache(seed: Record<string, Uint8Array> = {}) {
  const store = new Map<string, ArrayBuffer>();
  for (const [key, value] of Object.entries(seed)) store.set(key, value.slice().buffer);
  const cache: CacheLike = {
    async match(key) {
      const hit = store.get(key);
      return hit ? new Response(hit) : undefined;
    },
    async put(key, response) {
      store.set(key, await response.arrayBuffer());
    },
    async delete(key) {
      return store.delete(key);
    },
  };
  return { cache, store };
}

describe("migrateLegacyKeys", () => {
  it("把旧 URL 键下的内容搬到稳定键并删除旧键", async () => {
    const { cache, store } = fakeCache({ [LEGACY]: PAYLOAD });

    expect(await migrateLegacyKeys(asset, cache)).toBe(true);

    expect(store.has(LEGACY)).toBe(false);
    expect(store.has(modelCacheKey(asset))).toBe(true);
    expect(new Uint8Array(store.get(modelCacheKey(asset))!)).toEqual(PAYLOAD);
  });

  it("新键已存在时不覆盖，只清掉旧键", async () => {
    const fresh = new TextEncoder().encode("already migrated");
    const { cache, store } = fakeCache({
      [LEGACY]: PAYLOAD,
      [modelCacheKey(asset)]: fresh,
    });

    await migrateLegacyKeys(asset, cache);

    expect(new Uint8Array(store.get(modelCacheKey(asset))!)).toEqual(fresh);
    expect(store.has(LEGACY)).toBe(false);
  });

  it("没有旧键时是空操作", async () => {
    const { cache, store } = fakeCache();
    expect(await migrateLegacyKeys(asset, cache)).toBe(false);
    expect(store.size).toBe(0);
  });

  it("资产未声明 legacyCacheKeys 时是空操作", async () => {
    const noLegacy: ModelAsset = { ...asset, legacyCacheKeys: undefined };
    const { cache } = fakeCache({ [LEGACY]: PAYLOAD });
    expect(await migrateLegacyKeys(noLegacy, cache)).toBe(false);
  });

  it("迁移是幂等的——第二次调用不再报告迁移", async () => {
    const { cache } = fakeCache({ [LEGACY]: PAYLOAD });
    expect(await migrateLegacyKeys(asset, cache)).toBe(true);
    expect(await migrateLegacyKeys(asset, cache)).toBe(false);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run packages/model-core/src/migrate.test.ts`
Expected: FAIL —— 找不到模块 `./migrate`

- [ ] **Step 3: 实现**

`packages/model-core/src/migrate.ts`：

```ts
import type { CacheLike } from "./cache";
import { modelCacheKey } from "./cache-key";
import type { ModelAsset } from "./registry";

/**
 * @file 一次性迁移：把以「下载 URL」为键的旧缓存搬到与镜像解耦的稳定键。
 *
 * 没有它，background-remover 的既有用户升级后会重下 176 MB。
 * 待绝大多数用户完成迁移后，本文件连同 `ModelAsset.legacyCacheKeys` 一并删除即可。
 */
export async function migrateLegacyKeys(
  asset: ModelAsset,
  cache: CacheLike,
): Promise<boolean> {
  const legacyKeys = asset.legacyCacheKeys;
  if (!legacyKeys || legacyKeys.length === 0) return false;

  const target = modelCacheKey(asset);
  let migrated = false;

  for (const legacyKey of legacyKeys) {
    const hit = await cache.match(legacyKey);
    if (!hit) continue;

    // 新键已有内容时不覆盖：它要么就是同一份字节，要么是更可信的一份。
    if (!(await cache.match(target))) {
      await cache.put(target, new Response(await hit.arrayBuffer()));
    }
    await cache.delete(legacyKey);
    migrated = true;
  }

  return migrated;
}
```

- [ ] **Step 4: 接入 `cache.ts`**

在 `getCacheStatus` 与 `fetchModel` 里，取到 `cache` 之后、`match` 之前各插入一行：

```ts
await migrateLegacyKeys(asset, cache);
```

`getCacheStatus` 的调用包在既有的 `try` 内即可（迁移失败等同于状态未知）。
`fetchModel` 顶部加 `import { migrateLegacyKeys } from "./migrate";`。

- [ ] **Step 5: 补一条接入测试**

在 `packages/model-core/src/cache.test.ts` 末尾追加：

```ts
it("fetchModel 会先迁移旧键，因此不重新下载", async () => {
  const asset = await makeAsset();
  const withLegacy: ModelAsset = { ...asset, legacyCacheKeys: ["https://old.test/m"] };
  const { opener, store } = fakeCache();
  store.set("https://old.test/m", PAYLOAD.slice().buffer);
  const fetchImpl = vi.fn();

  const buffer = await fetchModel(withLegacy, () => {}, {
    opener,
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });

  expect(new Uint8Array(buffer)).toEqual(PAYLOAD);
  expect(fetchImpl).not.toHaveBeenCalled();
  expect(store.has("https://old.test/m")).toBe(false);
});
```

`packages/model-core/index.ts` 追加：

```ts
export { migrateLegacyKeys } from "./src/migrate";
```

- [ ] **Step 6: 运行测试确认通过**

Run: `bun vitest run packages/model-core`
Expected: PASS（全部）

- [ ] **Step 7: 提交**

```bash
git add packages/model-core
git commit -m "feat: migrate legacy url-keyed model cache to stable keys"
```

---

## Task 6: ORT 运行时辅助搬移

纯搬移，**不改任何逻辑**。改动了就不叫搬移，回归风险会藏在这里。

**Files:**
- Create: `packages/model-core/src/ort/capability.ts`（自 `plugins/background-remover/src/lib/capability.ts`）
- Create: `packages/model-core/src/ort/runtime-paths.ts`（自 `plugins/background-remover/src/lib/runtime-paths.ts`）
- Create: `packages/model-core/src/ort/runtime-paths.test.ts`（自 `plugins/background-remover/src/lib/runtime-paths.test.ts`）
- Create: `packages/model-core/src/ort/capability.test.ts`（自 `plugins/background-remover/src/lib/capability.test.ts`）
- Delete: 上述四个原文件
- Modify: `packages/model-core/index.ts`

**Interfaces:**
- Produces:
  ```ts
  export type { Backend, CapabilityReport } from "./src/ort/capability";
  export { detectBackend } from "./src/ort/capability";
  export type { ArtifactSet, WasmArtifacts } from "./src/ort/runtime-paths";
  export { detectJspi, resolveWasmPaths } from "./src/ort/runtime-paths";
  ```

- [ ] **Step 1: 搬移文件**

```bash
mkdir -p packages/model-core/src/ort
git mv plugins/background-remover/src/lib/capability.ts packages/model-core/src/ort/capability.ts
git mv plugins/background-remover/src/lib/capability.test.ts packages/model-core/src/ort/capability.test.ts
git mv plugins/background-remover/src/lib/runtime-paths.ts packages/model-core/src/ort/runtime-paths.ts
git mv plugins/background-remover/src/lib/runtime-paths.test.ts packages/model-core/src/ort/runtime-paths.test.ts
```

> `runtime-paths.ts` 里那段说明「jsep 的 wasm 有 26.8 MB，超过 Cloudflare Workers 单个静态
> 资源 25 MiB 上限，打包进去会让部署直接失败」的注释**必须原样保留**。它是仓库付过代价才
> 得到的知识，丢了就会有人把 jsep 接回来。

- [ ] **Step 2: 修正搬移后的测试 import 路径**

两个测试文件里的 `from "./capability"` / `from "./runtime-paths"` 路径不变（同目录），
无需改动。若原测试从 `../` 引入了插件内的东西，删掉该引用——这两个模块不依赖插件。

- [ ] **Step 3: 追加导出**

`packages/model-core/index.ts` 追加：

```ts
export type { Backend, CapabilityReport } from "./src/ort/capability";
export { detectBackend } from "./src/ort/capability";
export type { ArtifactSet, WasmArtifacts } from "./src/ort/runtime-paths";
export { detectJspi, resolveWasmPaths } from "./src/ort/runtime-paths";
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run packages/model-core`
Expected: PASS —— 搬移过来的测试全绿，行为与搬移前一致

- [ ] **Step 5: 提交**

```bash
git add -A packages/model-core plugins/background-remover
git commit -m "refactor: move ort runtime helpers into @repo/model-core"
```

---

## Task 7: background-remover 迁移到 model-core

**Files:**
- Modify: `plugins/background-remover/package.json`（加 `@repo/model-core` 依赖）
- Modify: `plugins/background-remover/src/config.ts`（常量 → `ModelAsset`）
- Modify: `plugins/background-remover/src/BackgroundRemoverPlugin.tsx:5-21,134,187-193,308,323,376`
- Modify: `plugins/background-remover/src/segment.worker.ts:17-21`
- Modify: `plugins/background-remover/src/protocol.ts:1`（`Backend` 改从 model-core 引入）
- Delete: `plugins/background-remover/src/lib/model-cache.ts` 及其测试（能力已由 model-core 覆盖）

**Interfaces:**
- Consumes: `@repo/model-core` 的全部导出（Task 1–6）
- Produces: `export const ISNET_ASSET: ModelAsset`（供 Task 14 的模型管理面板列举）

- [ ] **Step 1: 改写 config.ts**

`plugins/background-remover/src/config.ts`：

```ts
import { parseModelAsset, type ModelAsset } from "@repo/model-core";

const ISNET_PATH = "x-Liola-x/isnet-general-use-onnx/resolve/main/isnet-general-use.onnx";

export const ISNET_ASSET: ModelAsset = parseModelAsset({
  id: "isnet-general-use",
  label: "ISNet General Use",
  sizeBytes: 176_213_804,
  sha256: "4c56bbc21588459dda11efba5a4a8ee163969da109ae170fb1988c1c2ea4a90a",
  mirrors: [
    `https://huggingface.co/${ISNET_PATH}`,
    // 国内直连 huggingface.co 经常失败，这条不是可有可无的备份。
    `https://hf-mirror.com/${ISNET_PATH}`,
  ],
  // 0.1.0 用下载 URL 本身作缓存键。留着这条，老用户不必重下 176 MB。
  legacyCacheKeys: [`https://huggingface.co/${ISNET_PATH}`],
});

export const PREPROCESS_CONFIG = {
  size: 1024,
  mean: [0.5, 0.5, 0.5],
  std: [1, 1, 1],
} as const;
```

- [ ] **Step 2: 更新调用点**

`BackgroundRemoverPlugin.tsx`：
- 删掉 `MODEL_LABEL` / `MODEL_SHA256` / `MODEL_SIZE_BYTES` / `MODEL_URL` 的引入，改引入 `ISNET_ASSET`。
- 把 `./lib/capability` 与 `./lib/model-cache` 的引入合并为：

```ts
import {
  clearModel,
  detectBackend,
  fetchModel,
  getCacheStatus,
  type CacheStatus,
  type CapabilityReport,
} from "@repo/model-core";
```

- 调用点逐个替换：

| 原 | 新 |
|---|---|
| `getCacheStatus(MODEL_URL)` | `getCacheStatus(ISNET_ASSET)` |
| `fetchModel(MODEL_URL, MODEL_SHA256, onProgress, signal)` | `fetchModel(ISNET_ASSET, onProgress, { signal })` |
| `clearModelCache(MODEL_URL)` | `clearModel(ISNET_ASSET)` |
| `MODEL_SIZE_BYTES` | `ISNET_ASSET.sizeBytes` |
| `MODEL_LABEL` | `ISNET_ASSET.label` |

`segment.worker.ts`：把 `from "./lib/runtime-paths"` 改为 `from "@repo/model-core"`。
`protocol.ts`：把 `import type { Backend } from "./lib/capability"` 改为 `from "@repo/model-core"`。

`plugins/background-remover/package.json` 的 `dependencies` 加一行：

```json
"@repo/model-core": "workspace:*",
```

- [ ] **Step 3: 删除已被取代的文件**

```bash
git rm plugins/background-remover/src/lib/model-cache.ts \
       plugins/background-remover/src/lib/model-cache.test.ts
```

- [ ] **Step 4: 安装依赖并跑全量测试**

Run: `bun install && bun run test`
Expected: PASS —— 全仓库测试绿；background-remover 剩余测试（preprocess / postprocess / batch）不受影响

- [ ] **Step 5: 类型检查与构建**

Run: `bun typecheck && bun studio:build`
Expected: 均干净。构建产物里**不得**出现 `ort-wasm-simd-threaded.jsep.wasm`

- [ ] **Step 6: 提交**

```bash
git add -A plugins/background-remover packages/model-core bun.lock
git commit -m "refactor: migrate background-remover onto @repo/model-core"
```

- [ ] **Step 7: 执行阶段 1 的浏览器验证**

打开 `specs/012-image-mosaic/browser-verification.md` 的「阶段 1–3 收尾（共享底座）」一节，
**逐条执行前四项**（既有缓存不被作废、抠图无回归、镜像降级、下载中断重试）。
第一项若失败，说明 Task 5 的迁移没接进 `fetchModel`，**不要继续往下做**。

---

# 阶段 2：image-core 的 geometry 与 pixels

## Task 8: 把模糊原语上移到 image-core

纯搬移 + 改引用。image-mosaic 的「模糊」效果需要同一份实现，而跨插件 import 不可接受。

**Files:**
- Create: `packages/image-core/pixels.ts`（worker 安全 barrel）
- Create: `packages/image-core/src/pixels/{blur,pixels}.ts`（自 `plugins/image-adjust/src/lib/`）
- Create: `packages/image-core/src/pixels/blur.test.ts`（自同处）
- Delete: `plugins/image-adjust/src/lib/{blur,pixels}.ts` 与 `blur.test.ts`
- Modify: `plugins/image-adjust/src/lib/sharpen.ts`、`plugins/image-adjust/src/worker.ts`、`plugins/image-adjust/package.json`

**Interfaces:**
- Produces（`@repo/image-core/pixels`）：
  ```ts
  export type { Pixels } from "./src/pixels/pixels";
  export { assertPixels, clonePixels } from "./src/pixels/pixels";
  export { boxSizesForGauss, gaussianBlur } from "./src/pixels/blur";
  ```

- [ ] **Step 1: 搬移**

```bash
mkdir -p packages/image-core/src/pixels
git mv plugins/image-adjust/src/lib/pixels.ts packages/image-core/src/pixels/pixels.ts
git mv plugins/image-adjust/src/lib/blur.ts packages/image-core/src/pixels/blur.ts
git mv plugins/image-adjust/src/lib/blur.test.ts packages/image-core/src/pixels/blur.test.ts
```

`blur.ts` 内 `from "./pixels"` 的相对引用不变（仍在同目录）。
**`blur.ts` 里预乘 / 反预乘 alpha 的实现与注释必须原样保留**——去掉它，抠图 PNG 的半透明
边缘会出现黑边光晕（spec 011 已记录该教训）。

- [ ] **Step 2: 建 barrel**

`packages/image-core/pixels.ts`：

```ts
/**
 * Worker 安全入口：纯像素运算，模块图里没有 React、没有 `document`。
 * 理由同 `io.ts` —— 根 barrel 会导出 `.tsx`，Vite 的 React Refresh preamble
 * 在 Worker 里解引用 `window` 会直接杀死 worker。
 */
export type { Pixels } from "./src/pixels/pixels";
export { assertPixels, clonePixels } from "./src/pixels/pixels";
export { boxSizesForGauss, gaussianBlur } from "./src/pixels/blur";
```

`packages/image-core/package.json` 的 `exports` 增加一条：

```json
"./pixels": "./pixels.ts",
```

- [ ] **Step 3: 改 image-adjust 的引用**

- `plugins/image-adjust/src/lib/sharpen.ts`：`from "./pixels"` → `from "@repo/image-core/pixels"`
- `plugins/image-adjust/src/lib/sharpen.test.ts`：同上
- `plugins/image-adjust/src/worker.ts`：删掉 `import { gaussianBlur } from "./lib/blur";` 与
  `import type { Pixels } from "./lib/pixels";`，合并为
  `import { gaussianBlur, type Pixels } from "@repo/image-core/pixels";`
- `plugins/image-adjust/src/lib/preview.ts` 若引用了 `Pixels`，同样改为该路径

- [ ] **Step 4: 跑测试**

Run: `bun run test`
Expected: PASS —— 上移过来的 blur 测试全绿；image-adjust 的 sharpen / preview / adjust-options 测试不受影响

- [ ] **Step 5: 提交**

```bash
git add -A packages/image-core plugins/image-adjust
git commit -m "refactor: move blur primitives into @repo/image-core/pixels"
```

---

## Task 9: 归一化矩形几何

**Files:**
- Create: `packages/image-core/geometry.ts`
- Create: `packages/image-core/src/geometry/rect.ts`
- Test: `packages/image-core/src/geometry/rect.test.ts`
- Modify: `packages/image-core/package.json`（`exports` 增加 `"./geometry": "./geometry.ts"`）

**Interfaces:**
- Produces:
  ```ts
  export type Size = { width: number; height: number };
  export type NormPoint = { x: number; y: number };
  export type NormRect = { x: number; y: number; width: number; height: number };
  export type PixelRect = { x: number; y: number; width: number; height: number };

  export function normalizeRect(rect: NormRect): NormRect;
  export function clampRect(rect: NormRect): NormRect;
  export function toPixelRect(rect: NormRect, size: Size): PixelRect;
  export function toNormRect(rect: PixelRect, size: Size): NormRect;
  export function clipToCanvas(rect: PixelRect, size: Size): PixelRect;
  export function rectFromDrag(start: NormPoint, end: NormPoint): NormRect;
  ```

- [ ] **Step 1: 写失败的测试**

`packages/image-core/src/geometry/rect.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import {
  clampRect,
  clipToCanvas,
  normalizeRect,
  rectFromDrag,
  toNormRect,
  toPixelRect,
} from "./rect";

describe("normalizeRect", () => {
  it("把负宽高翻正", () => {
    expect(normalizeRect({ x: 0.8, y: 0.6, width: -0.3, height: -0.2 })).toEqual({
      x: 0.5,
      y: 0.4,
      width: 0.3,
      height: 0.2,
    });
  });

  it("正宽高原样返回", () => {
    const rect = { x: 0.1, y: 0.2, width: 0.3, height: 0.4 };
    expect(normalizeRect(rect)).toEqual(rect);
  });
});

describe("clampRect", () => {
  it("把越界的矩形收进 0..1", () => {
    expect(clampRect({ x: -0.2, y: 0.9, width: 0.5, height: 0.5 })).toEqual({
      x: 0,
      y: 0.9,
      width: 0.3,
      height: 0.1,
    });
  });

  it("已在界内的原样返回", () => {
    const rect = { x: 0.1, y: 0.1, width: 0.2, height: 0.2 };
    expect(clampRect(rect)).toEqual(rect);
  });
});

describe("toPixelRect / toNormRect", () => {
  const size = { width: 1000, height: 500 };

  it("按各自的边长换算", () => {
    expect(toPixelRect({ x: 0.1, y: 0.2, width: 0.5, height: 0.4 }, size)).toEqual({
      x: 100,
      y: 100,
      width: 500,
      height: 200,
    });
  });

  it("输出整数——像素索引不能是小数", () => {
    const pixel = toPixelRect({ x: 0.1234, y: 0.5678, width: 0.3333, height: 0.1111 }, size);
    for (const value of Object.values(pixel)) {
      expect(Number.isInteger(value)).toBe(true);
    }
  });

  it("往返换算在像素精度内无损", () => {
    const original = { x: 0.1, y: 0.2, width: 0.5, height: 0.4 };
    const back = toNormRect(toPixelRect(original, size), size);
    expect(back.x).toBeCloseTo(original.x, 5);
    expect(back.width).toBeCloseTo(original.width, 5);
  });

  it("宽高至少为 1 像素——零宽区域会让后续除法炸掉", () => {
    const tiny = toPixelRect({ x: 0.5, y: 0.5, width: 0.0000001, height: 0.0000001 }, size);
    expect(tiny.width).toBeGreaterThanOrEqual(1);
    expect(tiny.height).toBeGreaterThanOrEqual(1);
  });
});

describe("clipToCanvas", () => {
  it("裁掉画布外的部分", () => {
    expect(clipToCanvas({ x: -10, y: 480, width: 50, height: 50 }, { width: 100, height: 500 })).toEqual({
      x: 0,
      y: 480,
      width: 40,
      height: 20,
    });
  });
});

describe("rectFromDrag", () => {
  it("反向拖拽也得到正矩形", () => {
    expect(rectFromDrag({ x: 0.8, y: 0.7 }, { x: 0.2, y: 0.1 })).toEqual({
      x: 0.2,
      y: 0.1,
      width: 0.6,
      height: 0.6,
    });
  });

  it("拖出画布的部分被收回界内", () => {
    const rect = rectFromDrag({ x: 0.5, y: 0.5 }, { x: 1.8, y: -0.5 });
    expect(rect.x + rect.width).toBeLessThanOrEqual(1);
    expect(rect.y).toBeGreaterThanOrEqual(0);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run packages/image-core/src/geometry/rect.test.ts`
Expected: FAIL —— 找不到模块 `./rect`

- [ ] **Step 3: 实现**

`packages/image-core/src/geometry/rect.ts`：

```ts
/**
 * @file 归一化矩形几何。无 DOM、无 React，可在 worker 内直接使用。
 *
 * 区域坐标一律存 0..1 而非像素：预览跑在下采样的代理图上、导出跑全分辨率，
 * 存像素坐标的话预览里框住的位置在导出时必然错位。两端各自乘自己的尺寸才不会漂。
 */

export type Size = { width: number; height: number };
export type NormPoint = { x: number; y: number };
/** 归一化矩形，四个分量均在 0..1 */
export type NormRect = { x: number; y: number; width: number; height: number };
/** 像素矩形，四个分量均为整数 */
export type PixelRect = { x: number; y: number; width: number; height: number };

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** 把拖拽产生的负宽高翻正。 */
export function normalizeRect(rect: NormRect): NormRect {
  const x = rect.width < 0 ? rect.x + rect.width : rect.x;
  const y = rect.height < 0 ? rect.y + rect.height : rect.y;
  return { x, y, width: Math.abs(rect.width), height: Math.abs(rect.height) };
}

/** 把矩形收进 0..1，必要时缩小宽高而不是平移。 */
export function clampRect(rect: NormRect): NormRect {
  const normalized = normalizeRect(rect);
  const x = clamp01(normalized.x);
  const y = clamp01(normalized.y);
  return {
    x,
    y,
    width: Math.min(normalized.width - (x - normalized.x), 1 - x),
    height: Math.min(normalized.height - (y - normalized.y), 1 - y),
  };
}

export function toPixelRect(rect: NormRect, size: Size): PixelRect {
  const safe = clampRect(rect);
  const x = Math.round(safe.x * size.width);
  const y = Math.round(safe.y * size.height);
  return {
    x,
    y,
    // 至少 1 像素：零宽区域会让后续的「按块遍历」除零，也让遮罩数组长度为 0。
    width: Math.max(1, Math.min(Math.round(safe.width * size.width), size.width - x)),
    height: Math.max(1, Math.min(Math.round(safe.height * size.height), size.height - y)),
  };
}

export function toNormRect(rect: PixelRect, size: Size): NormRect {
  return {
    x: rect.x / size.width,
    y: rect.y / size.height,
    width: rect.width / size.width,
    height: rect.height / size.height,
  };
}

/** 与画布求交，用于遮罩包围盒。 */
export function clipToCanvas(rect: PixelRect, size: Size): PixelRect {
  const x = Math.max(0, rect.x);
  const y = Math.max(0, rect.y);
  return {
    x,
    y,
    width: Math.max(0, Math.min(rect.x + rect.width, size.width) - x),
    height: Math.max(0, Math.min(rect.y + rect.height, size.height) - y),
  };
}

/** 由拖拽的起止点构造矩形，方向任意。 */
export function rectFromDrag(start: NormPoint, end: NormPoint): NormRect {
  return clampRect({
    x: start.x,
    y: start.y,
    width: end.x - start.x,
    height: end.y - start.y,
  });
}
```

`packages/image-core/geometry.ts`：

```ts
/**
 * Worker 安全入口：纯几何，模块图里没有 React、没有 `document`。理由同 `io.ts`。
 */
export type { NormPoint, NormRect, PixelRect, Size } from "./src/geometry/rect";
export {
  clampRect,
  clipToCanvas,
  normalizeRect,
  rectFromDrag,
  toNormRect,
  toPixelRect,
} from "./src/geometry/rect";
```

`packages/image-core/package.json` 的 `exports` 增加：

```json
"./geometry": "./geometry.ts",
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run packages/image-core/src/geometry/rect.test.ts`
Expected: PASS（11 项）

- [ ] **Step 5: 提交**

```bash
git add packages/image-core
git commit -m "feat: add normalized rect geometry to image-core"
```

---

## Task 10: 命中测试

**Files:**
- Create: `packages/image-core/src/geometry/hit-test.ts`
- Test: `packages/image-core/src/geometry/hit-test.test.ts`
- Modify: `packages/image-core/geometry.ts`

**Interfaces:**
- Consumes: `NormPoint`、`NormRect`、`Size`（Task 9）
- Produces:
  ```ts
  export type Handle = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";
  export const HANDLES: readonly Handle[];
  export function hitTestHandle(
    point: NormPoint, rect: NormRect, size: Size, tolerancePx: number,
  ): Handle | null;
  export function hitTestRects(
    point: NormPoint, entries: readonly { id: string; rect: NormRect }[],
  ): string | null;
  ```

- [ ] **Step 1: 写失败的测试**

`packages/image-core/src/geometry/hit-test.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { HANDLES, hitTestHandle, hitTestRects } from "./hit-test";

const size = { width: 1000, height: 1000 };
const rect = { x: 0.2, y: 0.2, width: 0.4, height: 0.4 }; // 像素上是 200,200 → 600,600

describe("hitTestHandle", () => {
  it("八个手柄都能命中", () => {
    const points: Record<string, { x: number; y: number }> = {
      nw: { x: 0.2, y: 0.2 },
      n: { x: 0.4, y: 0.2 },
      ne: { x: 0.6, y: 0.2 },
      e: { x: 0.6, y: 0.4 },
      se: { x: 0.6, y: 0.6 },
      s: { x: 0.4, y: 0.6 },
      sw: { x: 0.2, y: 0.6 },
      w: { x: 0.2, y: 0.4 },
    };
    for (const handle of HANDLES) {
      expect(hitTestHandle(points[handle], rect, size, 10)).toBe(handle);
    }
  });

  it("角优先于边——两者在角上都满足容差", () => {
    expect(hitTestHandle({ x: 0.2005, y: 0.2005 }, rect, size, 10)).toBe("nw");
  });

  it("矩形正中不命中任何手柄", () => {
    expect(hitTestHandle({ x: 0.4, y: 0.4 }, rect, size, 10)).toBeNull();
  });

  it("超出容差不命中", () => {
    expect(hitTestHandle({ x: 0.15, y: 0.15 }, rect, size, 10)).toBeNull();
  });

  it("容差按像素判定，因此小图上的手柄同样好点", () => {
    const small = { width: 100, height: 100 };
    // 归一化上距离 0.05，在 100px 的图上只有 5px，10px 容差内应命中
    expect(hitTestHandle({ x: 0.25, y: 0.25 }, rect, small, 10)).toBe("nw");
  });
});

describe("hitTestRects", () => {
  const entries = [
    { id: "a", rect: { x: 0, y: 0, width: 0.5, height: 0.5 } },
    { id: "b", rect: { x: 0.2, y: 0.2, width: 0.5, height: 0.5 } },
  ];

  it("重叠处后来居上", () => {
    expect(hitTestRects({ x: 0.3, y: 0.3 }, entries)).toBe("b");
  });

  it("只落在前者范围内时命中前者", () => {
    expect(hitTestRects({ x: 0.05, y: 0.05 }, entries)).toBe("a");
  });

  it("都不命中返回 null", () => {
    expect(hitTestRects({ x: 0.9, y: 0.9 }, entries)).toBeNull();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run packages/image-core/src/geometry/hit-test.test.ts`
Expected: FAIL —— 找不到模块 `./hit-test`

- [ ] **Step 3: 实现**

`packages/image-core/src/geometry/hit-test.ts`：

```ts
import type { NormPoint, NormRect, Size } from "./rect";

export type Handle = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";

export const HANDLES: readonly Handle[] = [
  "nw", "ne", "se", "sw", // 角在前：角上两条边都满足容差，先匹配到的应当是角
  "n", "e", "s", "w",
];

/** 各手柄相对矩形的位置，0 = 左/上，0.5 = 中，1 = 右/下 */
const HANDLE_ANCHORS: Record<Handle, { fx: number; fy: number }> = {
  nw: { fx: 0, fy: 0 },
  n: { fx: 0.5, fy: 0 },
  ne: { fx: 1, fy: 0 },
  e: { fx: 1, fy: 0.5 },
  se: { fx: 1, fy: 1 },
  s: { fx: 0.5, fy: 1 },
  sw: { fx: 0, fy: 1 },
  w: { fx: 0, fy: 0.5 },
};

/**
 * 容差以**像素**为单位而不是归一化单位：同样的 0.01 在 4000px 的图上是 40px、
 * 在 300px 的图上只有 3px，用归一化容差会让小图上的手柄几乎点不中。
 */
export function hitTestHandle(
  point: NormPoint,
  rect: NormRect,
  size: Size,
  tolerancePx: number,
): Handle | null {
  for (const handle of HANDLES) {
    const { fx, fy } = HANDLE_ANCHORS[handle];
    const dx = (point.x - (rect.x + rect.width * fx)) * size.width;
    const dy = (point.y - (rect.y + rect.height * fy)) * size.height;
    if (Math.abs(dx) <= tolerancePx && Math.abs(dy) <= tolerancePx) return handle;
  }
  return null;
}

/** 后来居上：列表末尾的区域画在最上层，点击也应当先命中它。 */
export function hitTestRects(
  point: NormPoint,
  entries: readonly { id: string; rect: NormRect }[],
): string | null {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const { id, rect } = entries[index];
    if (
      point.x >= rect.x &&
      point.x <= rect.x + rect.width &&
      point.y >= rect.y &&
      point.y <= rect.y + rect.height
    ) {
      return id;
    }
  }
  return null;
}
```

`packages/image-core/geometry.ts` 追加：

```ts
export type { Handle } from "./src/geometry/hit-test";
export { HANDLES, hitTestHandle, hitTestRects } from "./src/geometry/hit-test";
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run packages/image-core/src/geometry/hit-test.test.ts`
Expected: PASS（8 项）

- [ ] **Step 5: 提交**

```bash
git add packages/image-core
git commit -m "feat: add rect and handle hit testing to image-core geometry"
```

---

## Task 11: 手柄缩放与平移

**Files:**
- Create: `packages/image-core/src/geometry/resize.ts`
- Test: `packages/image-core/src/geometry/resize.test.ts`
- Modify: `packages/image-core/geometry.ts`

**Interfaces:**
- Consumes: `NormRect`、`Handle`、`clampRect`、`normalizeRect`
- Produces:
  ```ts
  export function resizeRect(rect: NormRect, handle: Handle, dx: number, dy: number): NormRect;
  export function moveRect(rect: NormRect, dx: number, dy: number): NormRect;
  ```
  `dx` / `dy` 为归一化位移。

- [ ] **Step 1: 写失败的测试**

`packages/image-core/src/geometry/resize.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { moveRect, resizeRect } from "./resize";

const rect = { x: 0.2, y: 0.2, width: 0.4, height: 0.4 };

describe("resizeRect", () => {
  it("拖右下角只改宽高", () => {
    expect(resizeRect(rect, "se", 0.1, 0.1)).toEqual({
      x: 0.2, y: 0.2, width: 0.5, height: 0.5,
    });
  });

  it("拖左上角同时改位置与宽高", () => {
    expect(resizeRect(rect, "nw", 0.1, 0.1)).toEqual({
      x: 0.3, y: 0.3, width: 0.3, height: 0.3,
    });
  });

  it("拖上边只改 y 与高，宽不变", () => {
    const result = resizeRect(rect, "n", 0.1, 0.1);
    expect(result.width).toBe(0.4);
    expect(result.x).toBe(0.2);
    expect(result.y).toBeCloseTo(0.3, 6);
  });

  it("拖过对边时翻转成正矩形而不是负宽", () => {
    const result = resizeRect(rect, "e", -0.6, 0);
    expect(result.width).toBeGreaterThan(0);
    expect(result.x).toBeLessThan(0.2);
  });

  it("结果始终留在 0..1 内", () => {
    const result = resizeRect(rect, "se", 5, 5);
    expect(result.x + result.width).toBeLessThanOrEqual(1);
    expect(result.y + result.height).toBeLessThanOrEqual(1);
  });

  it("不会缩到零——零宽区域会让下游除零", () => {
    const result = resizeRect(rect, "se", -0.4, -0.4);
    expect(result.width).toBeGreaterThan(0);
    expect(result.height).toBeGreaterThan(0);
  });
});

describe("moveRect", () => {
  it("平移不改变宽高", () => {
    const result = moveRect(rect, 0.1, -0.1);
    expect(result).toEqual({ x: 0.3, y: 0.1, width: 0.4, height: 0.4 });
  });

  it("撞到边界时贴边而不是被裁小", () => {
    const result = moveRect(rect, 5, 5);
    expect(result.width).toBe(0.4);
    expect(result.height).toBe(0.4);
    expect(result.x + result.width).toBeCloseTo(1, 6);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run packages/image-core/src/geometry/resize.test.ts`
Expected: FAIL —— 找不到模块 `./resize`

- [ ] **Step 3: 实现**

`packages/image-core/src/geometry/resize.ts`：

```ts
import type { Handle } from "./hit-test";
import { clampRect, normalizeRect, type NormRect } from "./rect";

/** 归一化下的最小边长。低于此值下游的按块遍历会除零。 */
const MIN_SIDE = 0.002;

/** 各手柄影响哪几条边：1 表示该边跟随指针移动。 */
const EDGES: Record<Handle, { left: number; top: number; right: number; bottom: number }> = {
  nw: { left: 1, top: 1, right: 0, bottom: 0 },
  n:  { left: 0, top: 1, right: 0, bottom: 0 },
  ne: { left: 0, top: 1, right: 1, bottom: 0 },
  e:  { left: 0, top: 0, right: 1, bottom: 0 },
  se: { left: 0, top: 0, right: 1, bottom: 1 },
  s:  { left: 0, top: 0, right: 0, bottom: 1 },
  sw: { left: 1, top: 0, right: 0, bottom: 1 },
  w:  { left: 1, top: 0, right: 0, bottom: 0 },
};

/**
 * 按边而不是按角计算：把矩形拆成四条边，手柄决定哪几条边跟随指针。
 * 拖过对边时宽高变负，交给 `normalizeRect` 翻正——这正是「拖过头会翻转」的直觉行为。
 */
export function resizeRect(
  rect: NormRect,
  handle: Handle,
  dx: number,
  dy: number,
): NormRect {
  const edges = EDGES[handle];
  const left = rect.x + dx * edges.left;
  const top = rect.y + dy * edges.top;
  const right = rect.x + rect.width + dx * edges.right;
  const bottom = rect.y + rect.height + dy * edges.bottom;

  const flipped = normalizeRect({
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  });

  const clamped = clampRect(flipped);
  return {
    ...clamped,
    width: Math.max(MIN_SIDE, clamped.width),
    height: Math.max(MIN_SIDE, clamped.height),
  };
}

/** 平移：撞到边界时贴边，宽高不变——被裁小是缩放的语义，不是拖动的。 */
export function moveRect(rect: NormRect, dx: number, dy: number): NormRect {
  return {
    ...rect,
    x: Math.min(Math.max(0, rect.x + dx), 1 - rect.width),
    y: Math.min(Math.max(0, rect.y + dy), 1 - rect.height),
  };
}
```

`packages/image-core/geometry.ts` 追加：

```ts
export { moveRect, resizeRect } from "./src/geometry/resize";
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run packages/image-core/src/geometry/resize.test.ts`
Expected: PASS（8 项）

- [ ] **Step 5: 提交**

```bash
git add packages/image-core
git commit -m "feat: add handle resize and move to image-core geometry"
```

---

## Task 12: 覆盖遮罩光栅化

**Files:**
- Create: `packages/image-core/src/geometry/mask.ts`
- Test: `packages/image-core/src/geometry/mask.test.ts`
- Modify: `packages/image-core/geometry.ts`

**Interfaces:**
- Consumes: `NormPoint`、`PixelRect`、`Size`、`clipToCanvas`
- Produces:
  ```ts
  /** `data.length === bbox.width * bbox.height`，逐像素覆盖度 0..255 */
  export type CoverageMask = { bbox: PixelRect; data: Uint8Array };
  export function rectMask(bbox: PixelRect): CoverageMask;
  export function strokeMask(
    points: readonly NormPoint[], radiusPx: number, size: Size,
  ): CoverageMask;
  ```

- [ ] **Step 1: 写失败的测试**

`packages/image-core/src/geometry/mask.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { rectMask, strokeMask } from "./mask";

describe("rectMask", () => {
  it("整块满覆盖", () => {
    const mask = rectMask({ x: 2, y: 3, width: 4, height: 5 });
    expect(mask.data.length).toBe(20);
    expect(mask.data.every((value) => value === 255)).toBe(true);
    expect(mask.bbox).toEqual({ x: 2, y: 3, width: 4, height: 5 });
  });
});

describe("strokeMask", () => {
  const size = { width: 100, height: 100 };

  it("单点得到一个圆", () => {
    const mask = strokeMask([{ x: 0.5, y: 0.5 }], 10, size);
    const centerIndex =
      (50 - mask.bbox.y) * mask.bbox.width + (50 - mask.bbox.x);
    expect(mask.data[centerIndex]).toBe(255);
    // 圆外的角上应当没有覆盖
    expect(mask.data[0]).toBe(0);
  });

  it("包围盒按半径外扩，且不超出画布", () => {
    const mask = strokeMask([{ x: 0.02, y: 0.02 }], 10, size);
    expect(mask.bbox.x).toBe(0);
    expect(mask.bbox.y).toBe(0);
  });

  it("两点之间连成实心笔画，中点被覆盖", () => {
    const mask = strokeMask([{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }], 5, size);
    const midIndex = (50 - mask.bbox.y) * mask.bbox.width + (50 - mask.bbox.x);
    expect(mask.data[midIndex]).toBe(255);
  });

  it("笔画之外没有覆盖", () => {
    const mask = strokeMask([{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }], 5, size);
    // 笔画在 y=50 附近，取包围盒顶行远离中心的一点
    expect(mask.data[0]).toBe(0);
  });

  it("空点列表得到零面积遮罩而不是抛错", () => {
    const mask = strokeMask([], 5, size);
    expect(mask.data.length).toBe(0);
  });

  it("边缘有抗锯齿——存在既非 0 也非 255 的像素", () => {
    const mask = strokeMask([{ x: 0.5, y: 0.5 }], 10, size);
    expect(mask.data.some((value) => value > 0 && value < 255)).toBe(true);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run packages/image-core/src/geometry/mask.test.ts`
Expected: FAIL —— 找不到模块 `./mask`

- [ ] **Step 3: 实现**

`packages/image-core/src/geometry/mask.ts`：

```ts
import { clipToCanvas, type NormPoint, type PixelRect, type Size } from "./rect";

/**
 * 逐像素覆盖度，`data.length === bbox.width * bbox.height`。
 *
 * 把形状统一归约成「包围盒 + 覆盖度」之后，矩形与笔刷就不必走两条像素路径：
 * 合成函数只需要在包围盒内算效果、按覆盖度混合。
 */
export type CoverageMask = { bbox: PixelRect; data: Uint8Array };

export function rectMask(bbox: PixelRect): CoverageMask {
  const data = new Uint8Array(bbox.width * bbox.height);
  data.fill(255);
  return { bbox, data };
}

/** 点到线段的距离平方。单点笔画退化成点到点。 */
function distanceToSegment(
  px: number, py: number,
  ax: number, ay: number,
  bx: number, by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / lengthSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * 把描点序列光栅化成圆头笔画。
 *
 * 逐段只遍历该段自己的子包围盒，而不是整个笔画的包围盒——长笔画的整体包围盒可能是全图，
 * 逐段限制把复杂度从 O(全图 × 段数) 降到 O(笔画面积)。
 */
export function strokeMask(
  points: readonly NormPoint[],
  radiusPx: number,
  size: Size,
): CoverageMask {
  if (points.length === 0) {
    return { bbox: { x: 0, y: 0, width: 0, height: 0 }, data: new Uint8Array(0) };
  }

  const radius = Math.max(0.5, radiusPx);
  const pixels = points.map((point) => ({
    x: point.x * size.width,
    y: point.y * size.height,
  }));

  const xs = pixels.map((point) => point.x);
  const ys = pixels.map((point) => point.y);
  const bbox = clipToCanvas(
    {
      x: Math.floor(Math.min(...xs) - radius),
      y: Math.floor(Math.min(...ys) - radius),
      width: Math.ceil(Math.max(...xs) - Math.min(...xs) + radius * 2) + 1,
      height: Math.ceil(Math.max(...ys) - Math.min(...ys) + radius * 2) + 1,
    },
    size,
  );

  const data = new Uint8Array(bbox.width * bbox.height);
  const segments = pixels.length === 1 ? [[pixels[0], pixels[0]] as const] :
    pixels.slice(0, -1).map((point, index) => [point, pixels[index + 1]] as const);

  for (const [a, b] of segments) {
    const minX = Math.max(bbox.x, Math.floor(Math.min(a.x, b.x) - radius));
    const maxX = Math.min(bbox.x + bbox.width - 1, Math.ceil(Math.max(a.x, b.x) + radius));
    const minY = Math.max(bbox.y, Math.floor(Math.min(a.y, b.y) - radius));
    const maxY = Math.min(bbox.y + bbox.height - 1, Math.ceil(Math.max(a.y, b.y) + radius));

    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const distance = distanceToSegment(x + 0.5, y + 0.5, a.x, a.y, b.x, b.y);
        // 半像素过渡带做抗锯齿：硬边在斜笔画上会明显锯齿。
        const coverage = Math.round(
          255 * Math.min(1, Math.max(0, radius + 0.5 - distance)),
        );
        if (coverage === 0) continue;
        const index = (y - bbox.y) * bbox.width + (x - bbox.x);
        // 取最大值而非累加：重叠的段不应当叠出超过满覆盖的值。
        if (coverage > data[index]) data[index] = coverage;
      }
    }
  }

  return { bbox, data };
}
```

`packages/image-core/geometry.ts` 追加：

```ts
export type { CoverageMask } from "./src/geometry/mask";
export { rectMask, strokeMask } from "./src/geometry/mask";
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run packages/image-core/src/geometry/mask.test.ts`
Expected: PASS（7 项）

- [ ] **Step 5: 全量测试与类型检查**

Run: `bun run test && bun typecheck`
Expected: 全绿

- [ ] **Step 6: 提交**

```bash
git add packages/image-core
git commit -m "feat: add coverage mask rasterization to image-core geometry"
```

---

# 阶段 3：manifest 新状态与模型管理面板

## Task 13: `optional-model-download` 网络状态

**Files:**
- Modify: `packages/plugin-sdk/src/manifest.ts:12`
- Test: `packages/plugin-sdk/src/manifest.test.ts`
- Modify: `apps/studio/lib/tool-catalog.ts:74-84`（`deriveTags`）
- Test: `apps/studio/lib/tool-catalog.test.ts`
- Modify: `apps/studio/lib/plugin-registry.ts`（`describeNetwork`）

**Interfaces:**
- Produces: `PluginManifest["network"]` 多一个取值 `"optional-model-download"`

- [ ] **Step 1: 写失败的测试**

`packages/plugin-sdk/src/manifest.test.ts` 追加：

```ts
it("接受 optional-model-download 网络状态", () => {
  const manifest = parsePluginManifest({
    ...validManifest,
    network: "optional-model-download",
  });
  expect(manifest.network).toBe("optional-model-download");
});

it("仍然拒绝无法识别的网络状态", () => {
  expect(() =>
    parsePluginManifest({ ...validManifest, network: "sometimes" }),
  ).toThrow();
});
```

> `validManifest` 用该文件里已有的合法 fixture；若没有具名 fixture，就地内联一份完整 manifest。

`apps/studio/lib/tool-catalog.test.ts` 追加：

```ts
it("optional-model-download 标为「本地优先·可选模型」", () => {
  const manifest = { ...baseManifest, network: "optional-model-download" as const };
  expect(deriveTags(manifest)).toContain("本地优先·可选模型");
});

it("optional-model-download 不得被标成 Local-only——它确实会联网", () => {
  const manifest = { ...baseManifest, network: "optional-model-download" as const };
  expect(deriveTags(manifest)).not.toContain("Local-only");
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run packages/plugin-sdk apps/studio/lib/tool-catalog.test.ts`
Expected: FAIL —— zod 拒绝新取值；`deriveTags` 未产出新标签

- [ ] **Step 3: 实现**

`packages/plugin-sdk/src/manifest.ts` 的 `network` 字段改为：

```ts
  network: z.union([
    z.boolean(),
    z.literal("model-download-only"),
    // 核心功能运行期零网络请求；仅当用户主动触发某个可选功能时才一次性下载模型。
    z.literal("optional-model-download"),
  ]),
```

`apps/studio/lib/tool-catalog.ts` 的 `deriveTags` 中，把网络分支改为：

```ts
  if (manifest.network === false) tags.push("Local-only");
  else if (manifest.network === "model-download-only")
    tags.push("One-time download");
  else if (manifest.network === "optional-model-download")
    tags.push("本地优先·可选模型");
```

`apps/studio/lib/plugin-registry.ts` 的 `describeNetwork` 增加分支：

```ts
  if (network === "optional-model-download")
    return "核心功能不联网；仅在使用可选的模型功能时一次性下载。";
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run packages/plugin-sdk apps/studio`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/plugin-sdk apps/studio
git commit -m "feat: add optional-model-download network state to plugin manifest"
```

---

## Task 14: 模型管理面板

**Files:**
- Create: `apps/studio/lib/model-registry.ts`
- Test: `apps/studio/lib/model-registry.test.ts`
- Create: `apps/studio/routes/models.tsx`
- Modify: `apps/studio/routes/index.tsx:241-246`（页脚加入口）
- Modify: `apps/studio/package.json`（加 `@repo/model-core` 依赖）

**Interfaces:**
- Consumes: `@repo/model-core` 的 `listCachedModels` / `clearModel` / `ModelAsset`；
  `@repo/plugin-background-remover` 的 `ISNET_ASSET`（Task 7）
- Produces:
  ```ts
  export const modelRegistry: readonly ModelAsset[];
  export function totalCachedBytes(models: readonly { bytes: number }[]): number;
  ```

> Task 28 会把 YuNet 的资产加进 `modelRegistry`。本任务先只放 ISNet。

- [ ] **Step 1: 写失败的测试**

`apps/studio/lib/model-registry.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { modelRegistry, totalCachedBytes } from "./model-registry";

describe("modelRegistry", () => {
  it("每个条目的 id 唯一", () => {
    const ids = modelRegistry.map((asset) => asset.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("包含 background-remover 的 ISNet", () => {
    expect(modelRegistry.some((asset) => asset.id === "isnet-general-use")).toBe(true);
  });

  it("每个条目至少两个镜像——单点源在国内经常不可达", () => {
    for (const asset of modelRegistry) {
      expect(asset.mirrors.length).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("totalCachedBytes", () => {
  it("求和", () => {
    expect(totalCachedBytes([{ bytes: 10 }, { bytes: 32 }])).toBe(42);
  });

  it("空列表为 0", () => {
    expect(totalCachedBytes([])).toBe(0);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run apps/studio/lib/model-registry.test.ts`
Expected: FAIL —— 找不到模块 `./model-registry`

- [ ] **Step 3: 实现注册表**

`apps/studio/lib/model-registry.ts`：

```ts
import type { ModelAsset } from "@repo/model-core";
import { ISNET_ASSET } from "@repo/plugin-background-remover/config";

/**
 * 全站模型清单。模型管理面板据此查询本机缓存。
 * 插件各自声明自己的资产，这里只做汇总——避免面板反过来成为插件的依赖。
 */
export const modelRegistry: readonly ModelAsset[] = [ISNET_ASSET];

export function totalCachedBytes(models: readonly { bytes: number }[]): number {
  return models.reduce((sum, model) => sum + model.bytes, 0);
}
```

`plugins/background-remover/package.json` 的 `exports` 增加：

```json
"./config": "./src/config.ts",
```

`apps/studio/package.json` 的 `dependencies` 增加：

```json
"@repo/model-core": "workspace:*",
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun install && bun vitest run apps/studio/lib/model-registry.test.ts`
Expected: PASS（5 项）

- [ ] **Step 5: 实现面板路由**

`apps/studio/routes/models.tsx`：

```tsx
import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { clearModel, listCachedModels, type CachedModel } from "@repo/model-core";
import { formatBytes } from "@repo/image-core";
import { modelRegistry, totalCachedBytes } from "../lib/model-registry";

export const Route = createFileRoute("/models")({
  component: ModelsPage,
});

type LoadState = "loading" | "ready" | "unavailable";

function ModelsPage() {
  const [state, setState] = useState<LoadState>("loading");
  const [cached, setCached] = useState<CachedModel[]>([]);

  const refresh = useCallback(() => {
    setState("loading");
    listCachedModels(modelRegistry)
      .then((models) => {
        setCached(models);
        setState("ready");
      })
      // 隐私模式或被策略禁用时 Cache API 会抛。这不是错误，只是无从得知。
      .catch(() => setState("unavailable"));
  }, []);

  useEffect(refresh, [refresh]);

  const handleClear = useCallback(
    (model: CachedModel) => {
      void clearModel(model.asset).then(refresh);
    },
    [refresh],
  );

  return (
    <main className="studio-models" id="studio-content">
      <h1>已下载的模型</h1>
      <p>
        模型只存在这台设备的浏览器缓存里，从不上传。清除后再次使用相关功能会重新下载。
      </p>

      {state === "loading" && <p>正在读取本机缓存…</p>}
      {state === "unavailable" && (
        <p>当前浏览器不允许读取缓存（无痕模式下常见），无法列出已下载的模型。</p>
      )}

      {state === "ready" && cached.length === 0 && (
        <p>本机还没有下载过任何模型。</p>
      )}

      {state === "ready" && cached.length > 0 && (
        <>
          <p>共占用 {formatBytes(totalCachedBytes(cached))}。</p>
          <ul className="studio-model-list">
            {cached.map((model) => (
              <li key={model.asset.id}>
                <b>{model.asset.label}</b>
                <span>{formatBytes(model.bytes)}</span>
                <button type="button" onClick={() => handleClear(model)}>
                  清除
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
```

- [ ] **Step 6: 加首页入口**

`apps/studio/routes/index.tsx` 的 `<footer className="studio-home-footer">` 内，
在既有 `<a href="https://dabang.dev">` 之前插入：

```tsx
        <Link to="/models">已下载的模型</Link>
```

（`Link` 已在该文件第 1 行引入，无需新增 import。）

- [ ] **Step 7: 补样式**

在 `apps/studio/styles/globals.css` 末尾追加 `.studio-models` 与 `.studio-model-list`
的基础样式，沿用该文件既有的间距与颜色变量。列表项用 flex 横向排布，
按钮复用文件里已有的次要按钮样式类。

- [ ] **Step 8: 构建验证**

Run: `bun run test && bun typecheck && bun studio:build`
Expected: 全绿。`/models` 路由出现在生成的 `apps/studio/lib/routeTree.gen.ts` 中

- [ ] **Step 9: 提交**

```bash
git add apps/studio plugins/background-remover bun.lock
git commit -m "feat: add cached model management page to studio"
```

- [ ] **Step 10: 执行阶段 1–3 的浏览器验证**

`specs/012-image-mosaic/browser-verification.md` 的「阶段 1–3 收尾」一节**全部六项**，
逐条执行。全部通过后，**转去执行 `specs/013-image-watermark/plan.md`（阶段 4）**，
完成后再回到本计划的 Task 15。

---

# 阶段 5：image-mosaic 的矩形、三效果与导出

> **前置**：`specs/013-image-watermark/plan.md`（阶段 4）已完成。

## Task 15: 插件骨架与路由注册

先让一个空壳跑起来并出现在首页目录里，后续任务只往里填。

**Files:**
- Create: `plugins/image-mosaic/{manifest.json,package.json,vite.config.ts,tsconfig.json}`
- Create: `plugins/image-mosaic/src/{index.ts,manifest.ts,styles.css,ImageMosaicPlugin.tsx}`
- Create: `apps/studio/routes/image-mosaic.tsx`
- Modify: `apps/studio/lib/plugin-registry.ts`
- Modify: `apps/studio/package.json`
- Test: `apps/studio/lib/plugin-registry.test.ts`

**Interfaces:**
- Produces: `export { ImageMosaicPlugin } from "@repo/plugin-image-mosaic"`；
  manifest id `dev.dabang.image.mosaic`，路由 `/image-mosaic`

- [ ] **Step 1: 写失败的测试**

`apps/studio/lib/plugin-registry.test.ts` 追加：

```ts
it("注册了 image-mosaic 且路由可达", () => {
  const manifest = pluginRegistry.find((entry) => entry.id === "dev.dabang.image.mosaic");
  expect(manifest).toBeDefined();
  expect(pluginRoutes["dev.dabang.image.mosaic"]).toBe("/image-mosaic");
});

it("image-mosaic 声明为可选模型下载", () => {
  const manifest = pluginRegistry.find((entry) => entry.id === "dev.dabang.image.mosaic");
  expect(manifest?.network).toBe("optional-model-download");
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run apps/studio/lib/plugin-registry.test.ts`
Expected: FAIL —— 找不到该 manifest

- [ ] **Step 3: 建包**

`plugins/image-mosaic/manifest.json`：

```json
{
  "id": "dev.dabang.image.mosaic",
  "name": "图片打码",
  "version": "0.1.0",
  "description": "在浏览器内对图片局部打马赛克、模糊或纯色遮盖，支持矩形框选与笔刷涂抹，可选一次性下载模型自动识别人脸，图片不出设备。",
  "entry": "./src/ImageMosaicPlugin.tsx",
  "permissions": ["file:read"],
  "network": "optional-model-download",
  "inputs": ["image/jpeg", "image/png", "image/webp"],
  "outputs": ["image/png", "image/jpeg", "image/webp"],
  "capabilities": ["offline"]
}
```

`plugins/image-mosaic/package.json`：照抄 `plugins/image-adjust/package.json`，改 `name` 为
`@repo/plugin-image-mosaic`。**此时不要加 `"./config"` 导出**——`src/config.ts` 到
Task 26 才创建，提前写进 `exports` 会指向一个不存在的文件。
依赖与 image-adjust 相同（`@repo/image-core`、`@repo/plugin-sdk`、react、react-dom），
**此时不要加 `onnxruntime-web`**——阶段 7 才需要。

`vite.config.ts` 与 `tsconfig.json` 照抄 image-adjust 的同名文件。

`plugins/image-mosaic/src/index.ts`：

```ts
import "@repo/image-core/styles.css";
import "./styles.css";

export { ImageMosaicPlugin } from "./ImageMosaicPlugin";
```

`plugins/image-mosaic/src/manifest.ts`：照抄 `plugins/image-privacy/src/manifest.ts`。

`plugins/image-mosaic/src/ImageMosaicPlugin.tsx` 暂时是最小可渲染外壳：

```tsx
import { ImageDropZone } from "@repo/image-core";

export function ImageMosaicPlugin() {
  return (
    <main className="mosaic-shell" id="studio-content">
      <h1>图片打码</h1>
      <p>框选或涂抹要遮住的区域，处理全程在本机完成，图片不会上传。</p>
      <ImageDropZone accept="image/jpeg,image/png,image/webp" multiple={false} onFiles={() => {}} />
    </main>
  );
}
```

> `ImageDropZone` 的真实 props 以 `packages/image-core/src/ui/ImageDropZone.tsx` 的
> `ImageDropZoneProps` 为准，按其签名调整上面的调用。

`plugins/image-mosaic/src/styles.css`：先只放 `.mosaic-shell` 的基础布局。

- [ ] **Step 4: 注册**

`apps/studio/routes/image-mosaic.tsx`：

```tsx
import { createFileRoute } from "@tanstack/react-router";
import { ImageMosaicPlugin } from "@repo/plugin-image-mosaic";

export const Route = createFileRoute("/image-mosaic")({
  component: ImageMosaicPlugin,
});
```

`apps/studio/lib/plugin-registry.ts`：
- 加 `import imageMosaicManifestRaw from "@repo/plugin-image-mosaic/manifest.json";`
- `buildRegistry([...])` 数组里，在 `imagePrivacyManifestRaw` 之后插入 `imageMosaicManifestRaw`
- `pluginRoutes` 加 `"dev.dabang.image.mosaic": "/image-mosaic",`

`apps/studio/package.json` 的 `dependencies` 加 `"@repo/plugin-image-mosaic": "workspace:*"`。

- [ ] **Step 5: 运行测试确认通过**

Run: `bun install && bun run test && bun studio:build`
Expected: PASS；首页目录「Images」分组下出现「图片打码」卡片，标签为「本地优先·可选模型」

- [ ] **Step 6: 提交**

```bash
git add -A plugins/image-mosaic apps/studio bun.lock
git commit -m "feat: scaffold image-mosaic plugin and register its route"
```

---

## Task 16: Region 数据模型

**Files:**
- Create: `plugins/image-mosaic/src/lib/regions.ts`
- Test: `plugins/image-mosaic/src/lib/regions.test.ts`

**Interfaces:**
- Consumes: `NormPoint`、`NormRect` from `@repo/image-core/geometry`
- Produces:
  ```ts
  export type Effect = "mosaic" | "blur" | "solid";
  export type Shape =
    | { kind: "rect"; rect: NormRect }
    | { kind: "stroke"; points: readonly NormPoint[]; radius: number };
  export type Region = {
    id: string;
    shape: Shape;
    effect: Effect;
    /** 全分辨率像素。mosaic = 格子边长，blur = sigma，solid 忽略 */
    strength: number;
    /** 仅 solid 使用，#rrggbb */
    color: string;
  };
  export const DEFAULT_STRENGTH: Readonly<Record<Effect, number>>;
  export const STRENGTH_RANGE: Readonly<Record<Effect, { min: number; max: number }>>;
  export const DEFAULT_COLOR = "#000000";
  export function createRegion(shape: Shape, effect?: Effect, id?: string): Region;
  export function addRegion(regions: readonly Region[], region: Region): Region[];
  export function updateRegion(
    regions: readonly Region[], id: string, patch: Partial<Omit<Region, "id">>,
  ): Region[];
  export function removeRegion(regions: readonly Region[], id: string): Region[];
  export function rectEntries(
    regions: readonly Region[],
  ): { id: string; rect: NormRect }[];
  ```

- [ ] **Step 1: 写失败的测试**

`plugins/image-mosaic/src/lib/regions.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import {
  DEFAULT_STRENGTH,
  addRegion,
  createRegion,
  rectEntries,
  removeRegion,
  updateRegion,
  type Region,
} from "./regions";

const rectShape = { kind: "rect" as const, rect: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 } };

function seed(): Region[] {
  return [createRegion(rectShape, "mosaic", "a"), createRegion(rectShape, "blur", "b")];
}

describe("createRegion", () => {
  it("按效果给出默认强度", () => {
    expect(createRegion(rectShape, "mosaic", "x").strength).toBe(DEFAULT_STRENGTH.mosaic);
    expect(createRegion(rectShape, "blur", "x").strength).toBe(DEFAULT_STRENGTH.blur);
  });

  it("未指定 id 时自动生成且互不相同", () => {
    expect(createRegion(rectShape).id).not.toBe(createRegion(rectShape).id);
  });
});

describe("不可变操作", () => {
  it("addRegion 返回新数组，不改原数组", () => {
    const regions = seed();
    const next = addRegion(regions, createRegion(rectShape, "solid", "c"));
    expect(next).toHaveLength(3);
    expect(regions).toHaveLength(2);
  });

  it("updateRegion 只改目标项且返回新对象", () => {
    const regions = seed();
    const next = updateRegion(regions, "a", { effect: "solid" });
    expect(next[0].effect).toBe("solid");
    expect(next[0]).not.toBe(regions[0]);
    expect(next[1]).toBe(regions[1]);
    expect(regions[0].effect).toBe("mosaic");
  });

  it("切换效果时强度重置为该效果的默认值", () => {
    const regions = [createRegion(rectShape, "mosaic", "a")];
    const next = updateRegion(regions, "a", { effect: "blur" });
    expect(next[0].strength).toBe(DEFAULT_STRENGTH.blur);
  });

  it("显式给出的强度优先于效果默认值", () => {
    const regions = [createRegion(rectShape, "mosaic", "a")];
    const next = updateRegion(regions, "a", { effect: "blur", strength: 7 });
    expect(next[0].strength).toBe(7);
  });

  it("updateRegion 对不存在的 id 是空操作", () => {
    const regions = seed();
    expect(updateRegion(regions, "zzz", { effect: "solid" })).toEqual(regions);
  });

  it("removeRegion 删掉目标项", () => {
    expect(removeRegion(seed(), "a").map((region) => region.id)).toEqual(["b"]);
  });
});

describe("rectEntries", () => {
  it("只返回矩形区域，供命中测试使用", () => {
    const regions = [
      createRegion(rectShape, "mosaic", "a"),
      createRegion({ kind: "stroke", points: [{ x: 0.5, y: 0.5 }], radius: 8 }, "mosaic", "b"),
    ];
    expect(rectEntries(regions).map((entry) => entry.id)).toEqual(["a"]);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run plugins/image-mosaic/src/lib/regions.test.ts`
Expected: FAIL —— 找不到模块 `./regions`

- [ ] **Step 3: 实现**

`plugins/image-mosaic/src/lib/regions.ts`：

```ts
import type { NormPoint, NormRect } from "@repo/image-core/geometry";

export type Effect = "mosaic" | "blur" | "solid";

export type Shape =
  | { kind: "rect"; rect: NormRect }
  | { kind: "stroke"; points: readonly NormPoint[]; radius: number };

export type Region = {
  id: string;
  shape: Shape;
  effect: Effect;
  /**
   * 全分辨率像素：mosaic 是格子边长，blur 是 sigma，solid 忽略。
   * 存全分辨率而非归一化，是为了与 image-adjust 的 `settingsForProxy` 用同一套做法；
   * 渲染代理图时由 `regions-proxy.ts` 按 ratio 缩小。
   */
  strength: number;
  /** 仅 solid 使用，#rrggbb */
  color: string;
};

export const DEFAULT_COLOR = "#000000";

export const DEFAULT_STRENGTH: Readonly<Record<Effect, number>> = {
  mosaic: 16,
  blur: 12,
  solid: 0,
};

export const STRENGTH_RANGE: Readonly<Record<Effect, { min: number; max: number }>> = {
  mosaic: { min: 2, max: 120 },
  blur: { min: 1, max: 100 },
  solid: { min: 0, max: 0 },
};

export function createRegion(
  shape: Shape,
  effect: Effect = "mosaic",
  id: string = crypto.randomUUID(),
): Region {
  return { id, shape, effect, strength: DEFAULT_STRENGTH[effect], color: DEFAULT_COLOR };
}

export function addRegion(regions: readonly Region[], region: Region): Region[] {
  return [...regions, region];
}

export function updateRegion(
  regions: readonly Region[],
  id: string,
  patch: Partial<Omit<Region, "id">>,
): Region[] {
  return regions.map((region) => {
    if (region.id !== id) return region;
    // 换效果时强度单位也换了（格子边长 vs sigma），沿用旧值会得到荒谬的结果。
    const strength =
      patch.strength ??
      (patch.effect && patch.effect !== region.effect
        ? DEFAULT_STRENGTH[patch.effect]
        : region.strength);
    return { ...region, ...patch, strength };
  });
}

export function removeRegion(regions: readonly Region[], id: string): Region[] {
  return regions.filter((region) => region.id !== id);
}

/** 供 `hitTestRects` 使用。笔画不参与画布命中，只能在列表里选中与删除。 */
export function rectEntries(
  regions: readonly Region[],
): { id: string; rect: NormRect }[] {
  return regions.flatMap((region) =>
    region.shape.kind === "rect" ? [{ id: region.id, rect: region.shape.rect }] : [],
  );
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run plugins/image-mosaic/src/lib/regions.test.ts`
Expected: PASS（9 项）

- [ ] **Step 5: 提交**

```bash
git add plugins/image-mosaic
git commit -m "feat: add immutable region model to image-mosaic"
```

---

## Task 17: 代理图参数换算（预览与导出一致性的关键）

本任务的正确性直接对应验收标准第 1 条。

**Files:**
- Create: `plugins/image-mosaic/src/lib/regions-proxy.ts`
- Test: `plugins/image-mosaic/src/lib/regions-proxy.test.ts`

**Interfaces:**
- Consumes: `Region`、`Effect`（Task 16）
- Produces:
  ```ts
  export function scaleStrengthToProxy(strength: number, ratio: number, effect: Effect): number;
  export function regionsForProxy(regions: readonly Region[], ratio: number): Region[];
  ```

- [ ] **Step 1: 写失败的测试**

`plugins/image-mosaic/src/lib/regions-proxy.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { createRegion, type Region } from "./regions";
import { regionsForProxy, scaleStrengthToProxy } from "./regions-proxy";

const rectShape = { kind: "rect" as const, rect: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 } };

describe("scaleStrengthToProxy", () => {
  it("ratio 为 1 时原样返回", () => {
    expect(scaleStrengthToProxy(16, 1, "mosaic")).toBe(16);
  });

  it("马赛克格子按 ratio 缩小并取整", () => {
    expect(scaleStrengthToProxy(16, 0.5, "mosaic")).toBe(8);
  });

  it("马赛克格子下限为 1px——否则重度缩放的预览会显示成完全没打码", () => {
    expect(scaleStrengthToProxy(3, 0.1, "mosaic")).toBe(1);
  });

  it("模糊 sigma 按 ratio 缩小，下限 0.3", () => {
    expect(scaleStrengthToProxy(20, 0.5, "blur")).toBeCloseTo(10, 6);
    expect(scaleStrengthToProxy(1, 0.05, "blur")).toBe(0.3);
  });

  it("纯色块与强度无关，原样返回", () => {
    expect(scaleStrengthToProxy(0, 0.25, "solid")).toBe(0);
  });
});

describe("regionsForProxy", () => {
  it("ratio 为 1 时返回原数组引用，省掉一次无谓的重建", () => {
    const regions = [createRegion(rectShape, "mosaic", "a")];
    expect(regionsForProxy(regions, 1)).toBe(regions);
  });

  it("归一化坐标不缩放——它本来就与分辨率无关", () => {
    const regions = [createRegion(rectShape, "mosaic", "a")];
    const scaled = regionsForProxy(regions, 0.5);
    expect(scaled[0].shape).toEqual(rectShape);
  });

  it("笔画半径也必须缩放，否则预览的笔画比导出粗一倍", () => {
    const stroke: Region = createRegion(
      { kind: "stroke", points: [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.8 }], radius: 20 },
      "mosaic",
      "s",
    );
    const scaled = regionsForProxy([stroke], 0.5);
    const shape = scaled[0].shape;
    expect(shape.kind).toBe("stroke");
    if (shape.kind === "stroke") expect(shape.radius).toBeCloseTo(10, 6);
  });

  it("不改动原数组", () => {
    const regions = [createRegion(rectShape, "mosaic", "a")];
    regionsForProxy(regions, 0.25);
    expect(regions[0].strength).toBe(16);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run plugins/image-mosaic/src/lib/regions-proxy.test.ts`
Expected: FAIL —— 找不到模块 `./regions-proxy`

- [ ] **Step 3: 实现**

`plugins/image-mosaic/src/lib/regions-proxy.ts`：

```ts
import type { Effect, Region } from "./regions";

/**
 * @file 代理图几何。
 *
 * 预览跑在下采样的代理图上，导出跑全分辨率。**归一化的坐标不需要换算**（它与分辨率无关），
 * 但所有以像素为单位的量——马赛克格子边长、模糊 sigma、笔画半径——都必须按同一比例缩小，
 * 否则预览与导出会不一致。这是 spec 011 那条教训（滤镜半径必须按比例缩放）的同构版本。
 */

/** 与 image-adjust 的 `scaleSigmaToProxy` 保持一致的下限。 */
const MIN_SIGMA = 0.3;

export function scaleStrengthToProxy(
  strength: number,
  ratio: number,
  effect: Effect,
): number {
  if (effect === "solid") return strength;
  if (ratio >= 1) return strength;

  if (effect === "mosaic") {
    // 格子边长是整数像素；取整后下限 1，否则重度缩放会让预览显示成完全没打码。
    return Math.max(1, Math.round(strength * ratio));
  }
  return Math.max(MIN_SIGMA, strength * ratio);
}

export function regionsForProxy(regions: readonly Region[], ratio: number): Region[] {
  // 引用相等能让 React 侧省掉一次无谓的重渲染。
  if (ratio >= 1) return regions as Region[];

  return regions.map((region) => ({
    ...region,
    strength: scaleStrengthToProxy(region.strength, ratio, region.effect),
    shape:
      region.shape.kind === "stroke"
        ? { ...region.shape, radius: Math.max(0.5, region.shape.radius * ratio) }
        : region.shape,
  }));
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run plugins/image-mosaic/src/lib/regions-proxy.test.ts`
Expected: PASS（10 项）

- [ ] **Step 5: 提交**

```bash
git add plugins/image-mosaic
git commit -m "feat: scale mosaic strength and stroke radius for preview proxy"
```

---

## Task 18: 马赛克原语

**Files:**
- Create: `plugins/image-mosaic/src/lib/pixelate.ts`
- Test: `plugins/image-mosaic/src/lib/pixelate.test.ts`

**Interfaces:**
- Consumes: `Pixels` from `@repo/image-core/pixels`
- Produces: `export function pixelate(source: Pixels, block: number): Pixels;`

- [ ] **Step 1: 写失败的测试**

`plugins/image-mosaic/src/lib/pixelate.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import type { Pixels } from "@repo/image-core/pixels";
import { pixelate } from "./pixelate";

function makePixels(width: number, height: number, fill: (x: number, y: number) => number[]): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = fill(x, y);
      const index = (y * width + x) * 4;
      data[index] = r;
      data[index + 1] = g;
      data[index + 2] = b;
      data[index + 3] = a;
    }
  }
  return { data: data as Uint8ClampedArray<ArrayBuffer>, width, height };
}

function pixelAt(pixels: Pixels, x: number, y: number): number[] {
  const index = (y * pixels.width + x) * 4;
  return Array.from(pixels.data.slice(index, index + 4));
}

describe("pixelate", () => {
  it("一个 2x2 块内的颜色被替换成块内均值", () => {
    // 左上 2x2：0/100/200/0 → 均值 75
    const source = makePixels(2, 2, (x, y) => [[0, 100, 200, 0][y * 2 + x], 0, 0, 255]);
    const result = pixelate(source, 2);
    for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      expect(pixelAt(result, x, y)[0]).toBe(75);
    }
  });

  it("块大小为 1 时等同于原图", () => {
    const source = makePixels(3, 3, (x, y) => [x * 30, y * 30, 0, 255]);
    const result = pixelate(source, 1);
    expect(Array.from(result.data)).toEqual(Array.from(source.data));
  });

  it("边缘残块也被处理——不能留下一条没打码的边", () => {
    // 5 宽、块 2：最后一列是宽度为 1 的残块
    const source = makePixels(5, 1, (x) => [x === 4 ? 255 : 0, 0, 0, 255]);
    const result = pixelate(source, 2);
    expect(pixelAt(result, 4, 0)[0]).toBe(255);
  });

  it("不改动输入", () => {
    const source = makePixels(2, 2, () => [10, 20, 30, 255]);
    const before = Array.from(source.data);
    pixelate(source, 2);
    expect(Array.from(source.data)).toEqual(before);
  });

  it("全透明像素不把黑色混进可见邻域", () => {
    // 左半透明黑，右半不透明红。按 alpha 加权后，块色应当偏红而不是被黑拉暗。
    const source = makePixels(2, 1, (x) =>
      x === 0 ? [0, 0, 0, 0] : [255, 0, 0, 255],
    );
    const result = pixelate(source, 2);
    expect(pixelAt(result, 0, 0)[0]).toBe(255);
  });

  it("块大小非正时原样返回，不抛错", () => {
    const source = makePixels(2, 2, () => [1, 2, 3, 255]);
    expect(Array.from(pixelate(source, 0).data)).toEqual(Array.from(source.data));
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run plugins/image-mosaic/src/lib/pixelate.test.ts`
Expected: FAIL —— 找不到模块 `./pixelate`

- [ ] **Step 3: 实现**

`plugins/image-mosaic/src/lib/pixelate.ts`：

```ts
import { assertPixels, type Pixels } from "@repo/image-core/pixels";

/**
 * 块内均值马赛克。
 *
 * 与 `blur.ts` 同样按 alpha 加权求均值：全透明像素的 RGB 惯例是 (0,0,0)，
 * 不加权直接平均会把黑色混进可见邻域，让抠图 PNG 的半透明边缘出现黑边。
 *
 * 块对齐到图像原点。调用方传进来的已经是区域的裁剪图，所以「区域原点」与
 * 「图像原点」在这里是同一个——格子不会在区域左边缘被切掉半格。
 */
export function pixelate(source: Pixels, block: number): Pixels {
  assertPixels(source);

  const data = new Uint8ClampedArray(source.data) as Uint8ClampedArray<ArrayBuffer>;
  const size = Math.floor(block);
  if (size <= 1) return { data, width: source.width, height: source.height };

  for (let blockY = 0; blockY < source.height; blockY += size) {
    for (let blockX = 0; blockX < source.width; blockX += size) {
      const maxY = Math.min(blockY + size, source.height);
      const maxX = Math.min(blockX + size, source.width);

      let sumA = 0;
      let sumRA = 0;
      let sumGA = 0;
      let sumBA = 0;
      let count = 0;

      for (let y = blockY; y < maxY; y += 1) {
        for (let x = blockX; x < maxX; x += 1) {
          const index = (y * source.width + x) * 4;
          const alpha = source.data[index + 3];
          sumRA += source.data[index] * alpha;
          sumGA += source.data[index + 1] * alpha;
          sumBA += source.data[index + 2] * alpha;
          sumA += alpha;
          count += 1;
        }
      }

      const avgA = sumA / count;
      const avgR = sumA > 0 ? sumRA / sumA : 0;
      const avgG = sumA > 0 ? sumGA / sumA : 0;
      const avgB = sumA > 0 ? sumBA / sumA : 0;

      for (let y = blockY; y < maxY; y += 1) {
        for (let x = blockX; x < maxX; x += 1) {
          const index = (y * source.width + x) * 4;
          data[index] = avgR;
          data[index + 1] = avgG;
          data[index + 2] = avgB;
          data[index + 3] = avgA;
        }
      }
    }
  }

  return { data, width: source.width, height: source.height };
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run plugins/image-mosaic/src/lib/pixelate.test.ts`
Expected: PASS（6 项）

- [ ] **Step 5: 提交**

```bash
git add plugins/image-mosaic
git commit -m "feat: add alpha-weighted block pixelation primitive"
```

---

## Task 19: 形状归约为覆盖遮罩

**Files:**
- Create: `plugins/image-mosaic/src/lib/shape-mask.ts`
- Test: `plugins/image-mosaic/src/lib/shape-mask.test.ts`

**Interfaces:**
- Consumes: `Shape`（Task 16）；`CoverageMask` / `rectMask` / `strokeMask` / `toPixelRect` / `Size` from `@repo/image-core/geometry`
- Produces: `export function shapeToMask(shape: Shape, size: Size): CoverageMask;`

- [ ] **Step 1: 写失败的测试**

`plugins/image-mosaic/src/lib/shape-mask.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { shapeToMask } from "./shape-mask";

const size = { width: 100, height: 100 };

describe("shapeToMask", () => {
  it("矩形归约成满覆盖的遮罩", () => {
    const mask = shapeToMask(
      { kind: "rect", rect: { x: 0.2, y: 0.2, width: 0.4, height: 0.4 } },
      size,
    );
    expect(mask.bbox).toEqual({ x: 20, y: 20, width: 40, height: 40 });
    expect(mask.data.every((value) => value === 255)).toBe(true);
  });

  it("笔画归约成圆头笔画遮罩", () => {
    const mask = shapeToMask(
      { kind: "stroke", points: [{ x: 0.3, y: 0.5 }, { x: 0.7, y: 0.5 }], radius: 6 },
      size,
    );
    expect(mask.data.some((value) => value === 255)).toBe(true);
    expect(mask.data.some((value) => value === 0)).toBe(true);
  });

  it("遮罩数组长度始终等于包围盒面积", () => {
    for (const shape of [
      { kind: "rect" as const, rect: { x: 0.1, y: 0.1, width: 0.3, height: 0.2 } },
      { kind: "stroke" as const, points: [{ x: 0.5, y: 0.5 }], radius: 8 },
    ]) {
      const mask = shapeToMask(shape, size);
      expect(mask.data.length).toBe(mask.bbox.width * mask.bbox.height);
    }
  });

  it("包围盒不超出画布", () => {
    const mask = shapeToMask(
      { kind: "stroke", points: [{ x: 0.99, y: 0.99 }], radius: 30 },
      size,
    );
    expect(mask.bbox.x + mask.bbox.width).toBeLessThanOrEqual(size.width);
    expect(mask.bbox.y + mask.bbox.height).toBeLessThanOrEqual(size.height);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run plugins/image-mosaic/src/lib/shape-mask.test.ts`
Expected: FAIL —— 找不到模块 `./shape-mask`

- [ ] **Step 3: 实现**

`plugins/image-mosaic/src/lib/shape-mask.ts`：

```ts
import {
  rectMask,
  strokeMask,
  toPixelRect,
  type CoverageMask,
  type Size,
} from "@repo/image-core/geometry";
import type { Shape } from "./regions";

/**
 * 把任意形状归约成「包围盒 + 覆盖度」。
 *
 * 有了这一层，矩形与笔刷就不必走两条像素路径：合成函数只需要在包围盒内算效果、
 * 按覆盖度混合，三种效果各自只写一遍。
 *
 * 注意：`shape.radius` 传进来时已经是**目标画布**的像素单位——预览路径上由
 * `regionsForProxy` 缩放过了。这里不再做任何缩放。
 */
export function shapeToMask(shape: Shape, size: Size): CoverageMask {
  if (shape.kind === "rect") {
    return rectMask(toPixelRect(shape.rect, size));
  }
  return strokeMask(shape.points, shape.radius, size);
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run plugins/image-mosaic/src/lib/shape-mask.test.ts`
Expected: PASS（4 项）

- [ ] **Step 5: 提交**

```bash
git add plugins/image-mosaic
git commit -m "feat: reduce mosaic shapes to bbox and coverage mask"
```

---

## Task 20: 效果合成

**Files:**
- Create: `plugins/image-mosaic/src/lib/composite.ts`
- Test: `plugins/image-mosaic/src/lib/composite.test.ts`

**Interfaces:**
- Consumes: `Region`（16）、`shapeToMask`（19）、`pixelate`（18）、
  `gaussianBlur` / `Pixels` from `@repo/image-core/pixels`、`CoverageMask` from `@repo/image-core/geometry`
- Produces:
  ```ts
  export function parseHexColor(hex: string): { r: number; g: number; b: number };
  export function cropPixels(source: Pixels, bbox: PixelRect): Pixels;
  export function applyRegions(source: Pixels, regions: readonly Region[]): Pixels;
  ```

- [ ] **Step 1: 写失败的测试**

`plugins/image-mosaic/src/lib/composite.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import type { Pixels } from "@repo/image-core/pixels";
import { applyRegions, cropPixels, parseHexColor } from "./composite";
import { createRegion } from "./regions";

function solidPixels(width: number, height: number, rgba: number[]): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < data.length; index += 4) {
    data[index] = rgba[0];
    data[index + 1] = rgba[1];
    data[index + 2] = rgba[2];
    data[index + 3] = rgba[3];
  }
  return { data: data as Uint8ClampedArray<ArrayBuffer>, width, height };
}

function pixelAt(pixels: Pixels, x: number, y: number): number[] {
  const index = (y * pixels.width + x) * 4;
  return Array.from(pixels.data.slice(index, index + 4));
}

const fullRect = { kind: "rect" as const, rect: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 } };

describe("parseHexColor", () => {
  it("解析 #rrggbb", () => {
    expect(parseHexColor("#ff8000")).toEqual({ r: 255, g: 128, b: 0 });
  });

  it("非法输入退回黑色而不是抛错——颜色来自 UI，坏值不该炸掉整次导出", () => {
    expect(parseHexColor("nope")).toEqual({ r: 0, g: 0, b: 0 });
  });
});

describe("cropPixels", () => {
  it("按包围盒裁出子图", () => {
    const source = solidPixels(10, 10, [10, 20, 30, 255]);
    const crop = cropPixels(source, { x: 2, y: 3, width: 4, height: 5 });
    expect(crop.width).toBe(4);
    expect(crop.height).toBe(5);
    expect(pixelAt(crop, 0, 0)).toEqual([10, 20, 30, 255]);
  });
});

describe("applyRegions", () => {
  it("纯色块把区域内涂成指定颜色", () => {
    const source = solidPixels(8, 8, [255, 255, 255, 255]);
    const region = { ...createRegion(fullRect, "solid", "a"), color: "#ff0000" };
    const result = applyRegions(source, [region]);
    expect(pixelAt(result, 4, 4)).toEqual([255, 0, 0, 255]);
  });

  it("区域之外一个像素都不动", () => {
    const source = solidPixels(8, 8, [255, 255, 255, 255]);
    const region = { ...createRegion(fullRect, "solid", "a"), color: "#ff0000" };
    const result = applyRegions(source, [region]);
    expect(pixelAt(result, 0, 0)).toEqual([255, 255, 255, 255]);
  });

  it("不改动输入", () => {
    const source = solidPixels(8, 8, [255, 255, 255, 255]);
    const before = Array.from(source.data);
    applyRegions(source, [{ ...createRegion(fullRect, "solid", "a"), color: "#ff0000" }]);
    expect(Array.from(source.data)).toEqual(before);
  });

  it("多个区域按顺序叠加，后者覆盖前者", () => {
    const source = solidPixels(8, 8, [255, 255, 255, 255]);
    const first = { ...createRegion(fullRect, "solid", "a"), color: "#ff0000" };
    const second = { ...createRegion(fullRect, "solid", "b"), color: "#0000ff" };
    const result = applyRegions(source, [first, second]);
    expect(pixelAt(result, 4, 4)).toEqual([0, 0, 255, 255]);
  });

  it("空区域列表返回与原图等值的副本", () => {
    const source = solidPixels(4, 4, [1, 2, 3, 255]);
    const result = applyRegions(source, []);
    expect(Array.from(result.data)).toEqual(Array.from(source.data));
    expect(result.data).not.toBe(source.data);
  });

  it("马赛克把区域内的两种颜色抹成一种", () => {
    const width = 8;
    const data = new Uint8ClampedArray(width * width * 4);
    for (let y = 0; y < width; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = (y * width + x) * 4;
        data[index] = x < 4 ? 0 : 255;
        data[index + 3] = 255;
      }
    }
    const source: Pixels = { data: data as Uint8ClampedArray<ArrayBuffer>, width, height: width };
    const region = { ...createRegion({ kind: "rect", rect: { x: 0, y: 0, width: 1, height: 1 } }, "mosaic", "a"), strength: 8 };
    const result = applyRegions(source, [region]);
    expect(pixelAt(result, 0, 0)[0]).toBe(pixelAt(result, 7, 7)[0]);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run plugins/image-mosaic/src/lib/composite.test.ts`
Expected: FAIL —— 找不到模块 `./composite`

- [ ] **Step 3: 实现**

`plugins/image-mosaic/src/lib/composite.ts`：

```ts
import type { CoverageMask, PixelRect } from "@repo/image-core/geometry";
import { gaussianBlur, type Pixels } from "@repo/image-core/pixels";
import { pixelate } from "./pixelate";
import type { Effect, Region } from "./regions";
import { shapeToMask } from "./shape-mask";

const HEX_PATTERN = /^#([0-9a-f]{6})$/i;

/** 颜色来自 UI，坏值不该炸掉整次导出——退回黑色，那也是最安全的遮盖色。 */
export function parseHexColor(hex: string): { r: number; g: number; b: number } {
  const match = HEX_PATTERN.exec(hex.trim());
  if (!match) return { r: 0, g: 0, b: 0 };
  const value = Number.parseInt(match[1], 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

export function cropPixels(source: Pixels, bbox: PixelRect): Pixels {
  const data = new Uint8ClampedArray(bbox.width * bbox.height * 4);
  for (let y = 0; y < bbox.height; y += 1) {
    const sourceStart = ((bbox.y + y) * source.width + bbox.x) * 4;
    data.set(source.data.subarray(sourceStart, sourceStart + bbox.width * 4), y * bbox.width * 4);
  }
  return {
    data: data as Uint8ClampedArray<ArrayBuffer>,
    width: bbox.width,
    height: bbox.height,
  };
}

function renderEffect(
  patch: Pixels,
  effect: Effect,
  strength: number,
  color: string,
): Pixels {
  if (effect === "mosaic") return pixelate(patch, strength);
  if (effect === "blur") return gaussianBlur(patch, strength);

  const { r, g, b } = parseHexColor(color);
  const data = new Uint8ClampedArray(patch.data.length);
  for (let index = 0; index < data.length; index += 4) {
    data[index] = r;
    data[index + 1] = g;
    data[index + 2] = b;
    // 纯色块是唯一不可逆的效果，必须完全不透明才谈得上「遮住」。
    data[index + 3] = 255;
  }
  return {
    data: data as Uint8ClampedArray<ArrayBuffer>,
    width: patch.width,
    height: patch.height,
  };
}

/** 就地把 patch 按遮罩混合进 target。target 是调用方自己的副本，改它是安全的。 */
function blendInto(target: Pixels, patch: Pixels, mask: CoverageMask): void {
  const { bbox } = mask;
  for (let y = 0; y < bbox.height; y += 1) {
    for (let x = 0; x < bbox.width; x += 1) {
      const coverage = mask.data[y * bbox.width + x];
      if (coverage === 0) continue;

      const alpha = coverage / 255;
      const targetIndex = ((bbox.y + y) * target.width + (bbox.x + x)) * 4;
      const patchIndex = (y * patch.width + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        target.data[targetIndex + channel] =
          target.data[targetIndex + channel] * (1 - alpha) +
          patch.data[patchIndex + channel] * alpha;
      }
    }
  }
}

/**
 * 依次施加每个区域。列表顺序即叠放顺序，后者覆盖前者。
 *
 * 只克隆一次源图，随后在这份自己的副本上就地写——每个区域各克隆一次整图，
 * 在 24 megapixel 的图上会是 100MB 级别的反复分配。输入始终不被改动。
 */
export function applyRegions(source: Pixels, regions: readonly Region[]): Pixels {
  const result: Pixels = {
    data: new Uint8ClampedArray(source.data) as Uint8ClampedArray<ArrayBuffer>,
    width: source.width,
    height: source.height,
  };

  const size = { width: source.width, height: source.height };
  for (const region of regions) {
    const mask = shapeToMask(region.shape, size);
    if (mask.bbox.width <= 0 || mask.bbox.height <= 0) continue;

    const patch = renderEffect(
      cropPixels(result, mask.bbox),
      region.effect,
      region.strength,
      region.color,
    );
    blendInto(result, patch, mask);
  }

  return result;
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `bun vitest run plugins/image-mosaic/src/lib/composite.test.ts`
Expected: PASS（9 项）

- [ ] **Step 5: 提交**

```bash
git add plugins/image-mosaic
git commit -m "feat: composite mosaic, blur and solid effects through coverage masks"
```

---

## Task 21: Worker 协议与像素 Worker

**Files:**
- Create: `plugins/image-mosaic/src/protocol.ts`
- Create: `plugins/image-mosaic/src/worker.ts`

**Interfaces:**
- Consumes: `applyRegions`（20）、`regionsForProxy`（17）、`Region`（16）；
  `decodeToImageData` / `encodeImageDataToBytes` / `IMAGE_FORMATS` / `resolveBackground` / `ImageFormat` from `@repo/image-core/io`
- Produces:
  ```ts
  export type LoadPayload = { file: Blob; maxSide: number };
  export type LoadResult = {
    bytes: Uint8Array; width: number; height: number;
    sourceWidth: number; sourceHeight: number; ratio: number; clamped: boolean;
  };
  export type PreviewPayload = { regions: Region[] };
  export type PreviewResult = { bytes: Uint8Array; width: number; height: number };
  export type ExportPayload = { regions: Region[]; format: ImageFormat; quality: number };
  export type ExportResult = { bytes: Uint8Array; width: number; height: number; clamped: boolean };
  ```
  Worker 接受 `load` / `preview` / `export` / `release` 四种请求。

> 本任务**不写单测**：worker 是薄编排层，全部逻辑已在 Task 16–20 覆盖；
> 它依赖 `OffscreenCanvas` 解码，happy-dom 下无法有意义地断言。行为由 Task 23
> 的端到端手动验证与浏览器验证清单兜底。

- [ ] **Step 1: 写 protocol.ts**

```ts
import type { ImageFormat } from "@repo/image-core/io";
import type { Region } from "./lib/regions";

/** 解码一次并把下采样的代理图缓存在 worker 内，之后每次改区域都不再重复解码。 */
export type LoadPayload = {
  file: Blob;
  /** 代理图最长边 */
  maxSide: number;
};

export type LoadResult = {
  /** 未经处理的代理图像素，RGBA */
  bytes: Uint8Array;
  width: number;
  height: number;
  sourceWidth: number;
  sourceHeight: number;
  /** 代理 / 原图。用于把强度换算到代理图，见 lib/regions-proxy.ts */
  ratio: number;
  /** 原图超出像素预算，导出尺寸会小于原图 */
  clamped: boolean;
};

/** 对缓存的代理图施加区域。需先 `load`。 */
export type PreviewPayload = { regions: Region[] };

export type PreviewResult = {
  bytes: Uint8Array;
  width: number;
  height: number;
};

/** 按原分辨率重新解码并编码。需先 `load`。 */
export type ExportPayload = {
  regions: Region[];
  format: ImageFormat;
  quality: number;
};

export type ExportResult = {
  bytes: Uint8Array;
  width: number;
  height: number;
  clamped: boolean;
};
```

- [ ] **Step 2: 写 worker.ts**

```ts
// 必须是 worker 安全的子路径，绝不能用包根 barrel：根 barrel 会拉进 React 组件，
// 而 Vite 开发模式的 React Refresh preamble 会解引用 `window`——worker 里没有它。
import {
  IMAGE_FORMATS,
  decodeToImageData,
  encodeImageDataToBytes,
  resolveBackground,
} from "@repo/image-core/io";
import type { Pixels } from "@repo/image-core/pixels";
import type { PluginWorkerRequest, PluginWorkerResponse } from "@repo/plugin-sdk";
import { applyRegions } from "./lib/composite";
import { regionsForProxy } from "./lib/regions-proxy";
import type {
  ExportPayload,
  ExportResult,
  LoadPayload,
  LoadResult,
  PreviewPayload,
  PreviewResult,
} from "./protocol";

/**
 * @file 打码工具的全部像素运算，跑在主线程之外。
 *
 * **本文件不得引入 onnxruntime。** 人脸识别在独立的 `face.worker.ts` 里按需创建，
 * 这是 manifest 敢声明 `optional-model-download` 的实现基础：没点过人脸识别的会话
 * 不加载任何模型、不发任何请求。
 *
 * 解码后的代理图缓存在这里：每改一次区域就重新解码一张 24 megapixel 的 JPEG，
 * 会把帧预算吃光一个数量级。
 */

type Session = {
  file: Blob;
  proxy: Pixels;
  ratio: number;
};

let session: Session | null = null;

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "图片处理失败，请换一张图片重试。";
}

async function handleLoad(payload: LoadPayload): Promise<LoadResult> {
  const decoded = await decodeToImageData(payload.file, { maxSide: payload.maxSide });

  session = {
    file: payload.file,
    proxy: decoded.data,
    ratio: decoded.data.width / decoded.sourceWidth,
  };

  return {
    // 复制一份：代理图要留在这里缓存，它的 buffer 不能被转移走。
    bytes: new Uint8Array(decoded.data.data),
    width: decoded.data.width,
    height: decoded.data.height,
    sourceWidth: decoded.sourceWidth,
    sourceHeight: decoded.sourceHeight,
    ratio: session.ratio,
    clamped: decoded.clamped,
  };
}

function handlePreview(payload: PreviewPayload): PreviewResult {
  if (!session) throw new Error("请先选择一张图片。");

  // 用户设定的强度是全分辨率像素；在代理图上必须按同一比例缩小，否则预览会夸大效果。
  const scaled = regionsForProxy(payload.regions, session.ratio);
  const result = applyRegions(session.proxy, scaled);

  return {
    bytes: new Uint8Array(result.data.buffer, 0, result.data.length),
    width: result.width,
    height: result.height,
  };
}

async function handleExport(payload: ExportPayload): Promise<ExportResult> {
  if (!session) throw new Error("请先选择一张图片。");

  // 重新解码而不是缓存：整个会话都攥着一张全分辨率 RGBA 位图可能有 120MB，
  // 而导出只发生一次。
  const decoded = await decodeToImageData(session.file);
  const result = applyRegions(decoded.data, payload.regions);

  const bytes = await encodeImageDataToBytes(
    new ImageData(result.data, result.width, result.height),
    payload.format,
    {
      quality: payload.quality,
      background: IMAGE_FORMATS[payload.format].supportsAlpha
        ? undefined
        : resolveBackground(payload.format, false),
    },
  );

  return { bytes, width: result.width, height: result.height, clamped: decoded.clamped };
}

function respond<T>(requestId: string, result: T, transfer?: Transferable[]) {
  const response: PluginWorkerResponse<T> = { requestId, status: "done", result };
  self.postMessage(response, transfer ? { transfer } : undefined);
}

self.onmessage = async (event: MessageEvent<PluginWorkerRequest<unknown>>) => {
  const { requestId, type, payload } = event.data;

  try {
    if (type === "load") {
      const result = await handleLoad(payload as LoadPayload);
      respond(requestId, result, [result.bytes.buffer]);
      return;
    }
    if (type === "preview") {
      const result = handlePreview(payload as PreviewPayload);
      respond(requestId, result, [result.bytes.buffer]);
      return;
    }
    if (type === "export") {
      const result = await handleExport(payload as ExportPayload);
      respond(requestId, result, [result.bytes.buffer]);
      return;
    }
    if (type === "release") {
      session = null;
      respond(requestId, null);
      return;
    }
    // 绝不能静默落空：usePluginWorker 只在收到回复时 resolve，
    // 未处理的类型会让调用方的 promise 永远挂着。
    throw new Error(`不支持的请求类型：${type}`);
  } catch (error) {
    const response: PluginWorkerResponse<never> = {
      requestId,
      status: "error",
      message: errorMessage(error),
    };
    self.postMessage(response);
  }
};
```

- [ ] **Step 3: 类型检查**

Run: `bun typecheck`
Expected: 干净

- [ ] **Step 4: 提交**

```bash
git add plugins/image-mosaic
git commit -m "feat: add mosaic worker protocol and pixel worker"
```

---

## Task 22: 区域交互画布

矩形用**绝对定位的 DOM 元素**渲染（天然可聚焦、可用键盘操作、可加 aria），
笔画用一层覆盖的 `<canvas>` 绘制。因此**笔画不参与画布上的选中与拖动**，
只能在区域列表里选中、改效果、删除——这是刻意的简化，写进 UI 提示。

**Files:**
- Create: `plugins/image-mosaic/src/RegionCanvas.tsx`
- Test: `plugins/image-mosaic/src/RegionCanvas.test.tsx`
- Modify: `plugins/image-mosaic/src/styles.css`

**Interfaces:**
- Consumes: `@repo/image-core/geometry` 的 `hitTestHandle` / `hitTestRects` / `moveRect` /
  `resizeRect` / `rectFromDrag` / `HANDLES`；`Region` / `Shape` / `rectEntries`（16）
- Produces:
  ```ts
  export type MosaicTool = "select" | "rect" | "brush";
  export type RegionCanvasProps = {
    previewBitmap: ImageData | null;
    source: { width: number; height: number } | null;
    regions: readonly Region[];
    selectedId: string | null;
    tool: MosaicTool;
    /** 全分辨率像素 */
    brushRadius: number;
    compareOriginal: boolean;
    originalBitmap: ImageData | null;
    onSelect: (id: string | null) => void;
    onCreate: (shape: Shape) => void;
    onChangeShape: (id: string, shape: Shape) => void;
    onDelete: (id: string) => void;
  };
  export function RegionCanvas(props: RegionCanvasProps): ReactElement;
  ```

- [ ] **Step 1: 写失败的测试**

`plugins/image-mosaic/src/RegionCanvas.test.tsx`：

```tsx
// @vitest-environment happy-dom
//
// 显式逐文件覆盖：仓库根的 vitest.workspace.ts 不能可靠地把每个 project 自己的
// environment 传下来，这里再钉一次。
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RegionCanvas, type RegionCanvasProps } from "./RegionCanvas";
import { createRegion } from "./lib/regions";

// React 的 act() 在非浏览器环境下会先查这个标志；happy-dom 不会自动设置。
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

const rectRegion = createRegion(
  { kind: "rect", rect: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 } },
  "mosaic",
  "r1",
);

const baseProps: RegionCanvasProps = {
  previewBitmap: null,
  source: { width: 400, height: 400 },
  regions: [],
  selectedId: null,
  tool: "select",
  brushRadius: 24,
  compareOriginal: false,
  originalBitmap: null,
  onSelect: () => {},
  onCreate: () => {},
  onChangeShape: () => {},
  onDelete: () => {},
};

/** 画布固定成 400×400 且原点在 (0,0)，这样 clientX 就等于像素坐标。 */
function stubBounds(element: Element): void {
  Object.defineProperty(element, "getBoundingClientRect", {
    value: () => ({
      x: 0, y: 0, left: 0, top: 0, right: 400, bottom: 400,
      width: 400, height: 400, toJSON: () => ({}),
    }),
  });
}

function mount(props: Partial<RegionCanvasProps>): HTMLElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(<RegionCanvas {...baseProps} {...props} />);
  });
  const canvas = container.querySelector(".mosaic-canvas");
  if (!(canvas instanceof HTMLElement)) throw new Error("画布未渲染");
  stubBounds(canvas);
  return canvas;
}

function pointer(target: Element, type: string, clientX: number, clientY: number): void {
  const event = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1 });
  Object.defineProperties(event, {
    clientX: { value: clientX },
    clientY: { value: clientY },
  });
  act(() => void target.dispatchEvent(event));
}

function drag(target: Element, from: [number, number], to: [number, number]): void {
  pointer(target, "pointerdown", from[0], from[1]);
  pointer(target, "pointermove", to[0], to[1]);
  pointer(target, "pointerup", to[0], to[1]);
}

describe("RegionCanvas: 创建", () => {
  it("rect 工具下拖拽产生归一化的 rect 形状", () => {
    const onCreate = vi.fn();
    const canvas = mount({ tool: "rect", onCreate });

    drag(canvas, [100, 100], [300, 200]);

    expect(onCreate).toHaveBeenCalledTimes(1);
    const shape = onCreate.mock.calls[0][0];
    expect(shape.kind).toBe("rect");
    expect(shape.rect.x).toBeCloseTo(0.25, 5);
    expect(shape.rect.y).toBeCloseTo(0.25, 5);
    expect(shape.rect.width).toBeCloseTo(0.5, 5);
    expect(shape.rect.height).toBeCloseTo(0.25, 5);
  });

  it("反向拖拽也产生正矩形", () => {
    const onCreate = vi.fn();
    const canvas = mount({ tool: "rect", onCreate });

    drag(canvas, [300, 300], [100, 100]);

    const shape = onCreate.mock.calls[0][0];
    expect(shape.rect.width).toBeGreaterThan(0);
    expect(shape.rect.height).toBeGreaterThan(0);
    expect(shape.rect.x).toBeCloseTo(0.25, 5);
  });

  it("brush 工具下拖拽产生 stroke 形状，且带上当前笔刷半径", () => {
    const onCreate = vi.fn();
    const canvas = mount({ tool: "brush", brushRadius: 24, onCreate });

    pointer(canvas, "pointerdown", 100, 100);
    pointer(canvas, "pointermove", 150, 120);
    pointer(canvas, "pointermove", 200, 140);
    pointer(canvas, "pointerup", 200, 140);

    const shape = onCreate.mock.calls[0][0];
    expect(shape.kind).toBe("stroke");
    expect(shape.points.length).toBeGreaterThan(1);
    expect(shape.radius).toBe(24);
  });
});

describe("RegionCanvas: 选择与编辑", () => {
  it("点击矩形内部会选中它", () => {
    const onSelect = vi.fn();
    const canvas = mount({ regions: [rectRegion], onSelect });

    pointer(canvas, "pointerdown", 200, 200);
    pointer(canvas, "pointerup", 200, 200);

    expect(onSelect).toHaveBeenCalledWith("r1");
  });

  it("点击空白处取消选中", () => {
    const onSelect = vi.fn();
    const canvas = mount({ regions: [rectRegion], selectedId: "r1", onSelect });

    pointer(canvas, "pointerdown", 10, 10);
    pointer(canvas, "pointerup", 10, 10);

    expect(onSelect).toHaveBeenCalledWith(null);
  });

  it("拖动已选中的矩形调用 onChangeShape 而不是 onCreate", () => {
    const onChangeShape = vi.fn();
    const onCreate = vi.fn();
    const canvas = mount({
      regions: [rectRegion], selectedId: "r1", onChangeShape, onCreate,
    });

    drag(canvas, [200, 200], [240, 200]);

    expect(onCreate).not.toHaveBeenCalled();
    expect(onChangeShape).toHaveBeenCalled();
    const [id, shape] = onChangeShape.mock.calls.at(-1)!;
    expect(id).toBe("r1");
    expect(shape.rect.x).toBeGreaterThan(rectRegion.shape.kind === "rect" ? rectRegion.shape.rect.x : 0);
  });

  it("拖手柄改尺寸而不是改位置", () => {
    const onChangeShape = vi.fn();
    mount({ regions: [rectRegion], selectedId: "r1", onChangeShape });
    const handle = container?.querySelector('[data-resize-handle="se"]');
    expect(handle).toBeInstanceOf(HTMLElement);

    pointer(handle!, "pointerdown", 300, 300);
    pointer(handle!, "pointermove", 340, 340);
    pointer(handle!, "pointerup", 340, 340);

    const shape = onChangeShape.mock.calls.at(-1)![1];
    expect(shape.rect.x).toBeCloseTo(0.25, 5);
    expect(shape.rect.width).toBeGreaterThan(0.5);
  });

  it("选中后按 Delete 调用 onDelete", () => {
    const onDelete = vi.fn();
    mount({ regions: [rectRegion], selectedId: "r1", onDelete });
    const box = container?.querySelector(".mosaic-rect");

    act(() => void box?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Delete", bubbles: true }),
    ));

    expect(onDelete).toHaveBeenCalledWith("r1");
  });

  it("选中后按方向键微调位置", () => {
    const onChangeShape = vi.fn();
    mount({ regions: [rectRegion], selectedId: "r1", onChangeShape });
    const box = container?.querySelector(".mosaic-rect");

    act(() => void box?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    ));

    const shape = onChangeShape.mock.calls.at(-1)![1];
    expect(shape.rect.x).toBeGreaterThan(0.25);
  });
});

describe("RegionCanvas: 空态", () => {
  it("source 为 null 时不崩溃且不渲染区域", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(<RegionCanvas {...baseProps} source={null} regions={[rectRegion]} />);
    });
    expect(container.querySelectorAll(".mosaic-rect")).toHaveLength(0);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run plugins/image-mosaic/src/RegionCanvas.test.tsx`
Expected: FAIL —— 找不到模块 `./RegionCanvas`

- [ ] **Step 3: 实现**

组件的核心是三件事，其余是渲染：

**(a) 指针坐标 → 归一化坐标。** 全部交互都建立在它上面：

```ts
function toNormPoint(
  event: { clientX: number; clientY: number },
  element: HTMLElement,
): NormPoint {
  const bounds = element.getBoundingClientRect();
  return {
    x: (event.clientX - bounds.left) / bounds.width,
    y: (event.clientY - bounds.top) / bounds.height,
  };
}
```

**(b) 拖拽状态机。** 一个 ref 存当前手势，指针抬起时清空：

```ts
type Gesture =
  | { kind: "create-rect"; start: NormPoint; current: NormPoint }
  | { kind: "move"; id: string; last: NormPoint }
  | { kind: "resize"; id: string; handle: Handle; last: NormPoint }
  | { kind: "brush"; points: NormPoint[] };
```

`onPointerDown` 按 `tool` 与命中结果决定进入哪个分支：`select` 工具先试
`hitTestHandle`（对已选中的区域），未命中再试 `hitTestRects`，都未命中则 `onSelect(null)`；
`rect` 工具进 `create-rect`；`brush` 工具进 `brush`。

`onPointerMove` 时：`move` 调 `moveRect(rect, dx, dy)`，`resize` 调
`resizeRect(rect, handle, dx, dy)`，两者都通过 `onChangeShape` 上报；
`create-rect` 只更新本地 `current` 用于画预览框；`brush` 往 `points` 追加。

`onPointerUp` 时：`create-rect` 调 `onCreate({ kind: "rect", rect: rectFromDrag(start, current) })`，
`brush` 调 `onCreate({ kind: "stroke", points, radius: brushRadius })`。

在 `onPointerDown` 里调 `element.setPointerCapture(event.pointerId)`，
指针移出画布时手势才不会断掉。

**(c) 单一 effect 掌管画布。** 一个 `useEffect` 依赖
`[previewBitmap, originalBitmap, compareOriginal]`，把当前该显示的 `ImageData`
`putImageData` 进底层 canvas；笔画的实时预览画在另一层覆盖 canvas 上。
两层 canvas 与矩形 DOM 层用同一个绝对定位容器，尺寸由 CSS 的 `aspect-ratio` 按
`source` 求出，这样归一化坐标与 CSS 百分比可以直接互换：

```tsx
<div
  className="mosaic-rect"
  style={{
    left: `${rect.x * 100}%`,
    top: `${rect.y * 100}%`,
    width: `${rect.width * 100}%`,
    height: `${rect.height * 100}%`,
  }}
  tabIndex={0}
  role="button"
  aria-label={`遮盖区域，${effectLabel}`}
/>
```

键盘：区域获得焦点后，方向键调 `moveRect` 步进 `1 / source.width`（一个源像素），
`Delete` / `Backspace` 调 `onDelete`。

> **文件体量**：坐标换算、命中测试、缩放全部来自 `@repo/image-core/geometry`，
> 本组件只留事件绑定与渲染。若仍逼近 800 行，把手柄渲染拆成同目录的
> `RegionHandles.tsx`，不要把几何逻辑搬回组件里。

- [ ] **Step 4: 补样式**

`plugins/image-mosaic/src/styles.css` 增加 `.mosaic-canvas`（`position: relative`）、
`.mosaic-rect`（半透明描边、选中态高亮）、`.mosaic-handle`（八个方位的绝对定位小方块，
`touch-action: none`）。整个画布容器要 `touch-action: none`，否则触屏拖拽会被页面滚动抢走。

- [ ] **Step 5: 运行测试确认通过**

Run: `bun vitest run plugins/image-mosaic/src/RegionCanvas.test.tsx`
Expected: PASS（10 项）

- [ ] **Step 6: 提交**

```bash
git add plugins/image-mosaic
git commit -m "feat: add region interaction canvas to image-mosaic"
```

---

## Task 23: 组装与导出

**Files:**
- Create: `plugins/image-mosaic/src/RegionList.tsx`
- Modify: `plugins/image-mosaic/src/ImageMosaicPlugin.tsx`（替换 Task 15 的空壳）
- Modify: `plugins/image-mosaic/src/styles.css`

**Interfaces:**
- Consumes: `usePluginWorker` from `@repo/plugin-sdk`；Task 16–22 的全部产出；
  `downloadBlob` / `formatBytes` / `ImageDropZone` / `useObjectUrls` from `@repo/image-core`

- [ ] **Step 1: 实现 RegionList.tsx**

一个受控列表组件：每行显示区域序号与形状类型，点击行 `onSelect`，行内提供
效果选择（马赛克 / 模糊 / 纯色块）、强度滑杆（范围取 `STRENGTH_RANGE[effect]`，
纯色块时隐藏）、纯色块的颜色选择器、删除按钮。

props：

```ts
export type RegionListProps = {
  regions: readonly Region[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Omit<Region, "id">>) => void;
  onDelete: (id: string) => void;
};
```

- [ ] **Step 2: 实现插件外壳**

`ImageMosaicPlugin.tsx` 负责：

- 文件选择 → `usePluginWorker` 发 `load`，拿到 `LoadResult`，存 `source` / `ratio` /
  原图 `ImageData`
- 区域状态用 Task 16 的不可变函数维护；每次变更后**去抖 80ms** 发 `preview`
  （与 image-adjust 一致），把返回的 bytes 组装成 `ImageData` 交给 `RegionCanvas`
- 工具切换（选择 / 矩形 / 笔刷）与笔刷粗细滑杆
- 「按住对比原图」按钮：`onPointerDown` 置 `compareOriginal`，`onPointerUp` / `onPointerLeave` 复位
- 导出：格式（PNG / JPEG / WebP）与质量滑杆，发 `export`，用 `downloadBlob` 下载
- 卸载时发 `release`

**必须出现在界面上的两句文案**（spec §2.4）：

```tsx
<p className="mosaic-note">
  只有<b>纯色块</b>是不可逆的。马赛克与模糊仍保留残余信息，对小字号文字尤其可能被复原——
  遮盖敏感信息请用纯色块。
</p>
<p className="mosaic-note">
  导出会顺带清除原图的 EXIF 等元数据。若只想清理元数据而不改动画面，请用
  <Link to="/image-privacy">图片隐私清理</Link>。
</p>
```

> `Link` 从 `@tanstack/react-router` 引入。若插件包不便依赖路由，改成
> `<a href="/image-privacy">`——两者都可，不要为此在插件里加路由依赖。

- [ ] **Step 3: 手动端到端验证**

Run: `bun studio:dev`，打开 `/image-mosaic`

逐项确认：
1. 丢一张图 → 预览出现
2. 用矩形工具框一块 → 预览即时出现马赛克
3. 切成模糊、切成纯色块 → 预览各自正确
4. 拖动、缩放、删除区域 → 预览跟随
5. 导出 PNG → 成品与预览一致

- [ ] **Step 4: 全量测试与构建**

Run: `bun run test && bun typecheck && bun studio:build`
Expected: 全绿

- [ ] **Step 5: 提交**

```bash
git add plugins/image-mosaic
git commit -m "feat: assemble image-mosaic plugin with preview and export"
```

- [ ] **Step 6: 执行阶段 5 的浏览器验证**

`specs/012-image-mosaic/browser-verification.md` 的「阶段 5–6 收尾」一节，
执行其中与矩形、三效果、大图、EXIF 相关的各项（笔刷与撤销留到阶段 6）。
**「预览与导出必须一致」是最高优先级**，不通过就回到 Task 17 检查比例换算。

---

# 阶段 6：笔刷与撤销栈

> **与 spec §2.8 的一处刻意偏差**：笔画的遮罩光栅化（Task 12 / 19）与画布上的笔刷手势
> （Task 22）已在前面完成。把它们拆到这里会导致 `RegionCanvas` 的手势状态机被写两遍。
> 本阶段做的是**把笔刷工具接进界面**并加上撤销栈——用户可见的交付时点与 spec 一致。

## Task 24: 撤销栈

**Files:**
- Create: `plugins/image-mosaic/src/lib/history.ts`
- Test: `plugins/image-mosaic/src/lib/history.test.ts`
- Modify: `plugins/image-mosaic/src/ImageMosaicPlugin.tsx`

**Interfaces:**
- Consumes: `Region`（16）
- Produces:
  ```ts
  export type History<T> = { past: readonly T[]; present: T; future: readonly T[] };
  export const HISTORY_LIMIT = 50;
  export function initHistory<T>(present: T): History<T>;
  export function pushHistory<T>(history: History<T>, present: T): History<T>;
  export function undo<T>(history: History<T>): History<T>;
  export function redo<T>(history: History<T>): History<T>;
  export function canUndo<T>(history: History<T>): boolean;
  export function canRedo<T>(history: History<T>): boolean;
  ```

- [ ] **Step 1: 写失败的测试**

`plugins/image-mosaic/src/lib/history.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import {
  HISTORY_LIMIT,
  canRedo,
  canUndo,
  initHistory,
  pushHistory,
  redo,
  undo,
} from "./history";

describe("history", () => {
  it("初始状态不能撤销也不能重做", () => {
    const history = initHistory(["a"]);
    expect(canUndo(history)).toBe(false);
    expect(canRedo(history)).toBe(false);
  });

  it("push 后可撤销，撤销回到上一个状态", () => {
    const history = pushHistory(initHistory("a"), "b");
    expect(canUndo(history)).toBe(true);
    expect(undo(history).present).toBe("a");
  });

  it("撤销后可重做，重做回到撤销前", () => {
    const undone = undo(pushHistory(initHistory("a"), "b"));
    expect(canRedo(undone)).toBe(true);
    expect(redo(undone).present).toBe("b");
  });

  it("撤销后再 push 会清空重做栈——分叉的未来不该还留着", () => {
    const undone = undo(pushHistory(initHistory("a"), "b"));
    const forked = pushHistory(undone, "c");
    expect(canRedo(forked)).toBe(false);
    expect(forked.present).toBe("c");
  });

  it("超出上限时丢弃最旧的一步", () => {
    let history = initHistory(0);
    for (let step = 1; step <= HISTORY_LIMIT + 10; step += 1) {
      history = pushHistory(history, step);
    }
    expect(history.past.length).toBe(HISTORY_LIMIT);
  });

  it("在无可撤销时 undo 是空操作", () => {
    const history = initHistory("a");
    expect(undo(history)).toEqual(history);
  });

  it("在无可重做时 redo 是空操作", () => {
    const history = initHistory("a");
    expect(redo(history)).toEqual(history);
  });

  it("push 相同的引用不产生新的一步——拖拽结束时的重复提交很常见", () => {
    const value = ["a"];
    const history = pushHistory(initHistory(value), value);
    expect(canUndo(history)).toBe(false);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `bun vitest run plugins/image-mosaic/src/lib/history.test.ts`
Expected: FAIL —— 找不到模块 `./history`

- [ ] **Step 3: 实现**

`plugins/image-mosaic/src/lib/history.ts`：

```ts
/**
 * @file 快照式撤销栈。
 *
 * 区域列表是不可变结构，所以「一步」就是一个数组引用——不需要记录反向操作，
 * 也就不可能出现反向操作写错导致撤销后状态对不上的那类 bug。
 */

export type History<T> = {
  past: readonly T[];
  present: T;
  future: readonly T[];
};

export const HISTORY_LIMIT = 50;

export function initHistory<T>(present: T): History<T> {
  return { past: [], present, future: [] };
}

export function pushHistory<T>(history: History<T>, present: T): History<T> {
  // 引用相同说明什么都没变。拖拽结束时组件常会再提交一次当前值。
  if (history.present === present) return history;

  const past = [...history.past, history.present];
  return {
    past: past.length > HISTORY_LIMIT ? past.slice(past.length - HISTORY_LIMIT) : past,
    present,
    // 一旦在撤销之后产生新操作，原来的「未来」就不再可达。
    future: [],
  };
}

export function canUndo<T>(history: History<T>): boolean {
  return history.past.length > 0;
}

export function canRedo<T>(history: History<T>): boolean {
  return history.future.length > 0;
}

export function undo<T>(history: History<T>): History<T> {
  if (!canUndo(history)) return history;
  const present = history.past[history.past.length - 1];
  return {
    past: history.past.slice(0, -1),
    present,
    future: [history.present, ...history.future],
  };
}

export function redo<T>(history: History<T>): History<T> {
  if (!canRedo(history)) return history;
  return {
    past: [...history.past, history.present],
    present: history.future[0],
    future: history.future.slice(1),
  };
}
```

- [ ] **Step 4: 接入插件**

`ImageMosaicPlugin.tsx` 把 `regions` 状态改为 `History<readonly Region[]>`：
- 读取处一律用 `history.present`
- 每次结构性变更（新建 / 删除 / 改效果 / 拖拽或缩放**结束**）调 `pushHistory`
- **拖拽过程中不 push**：否则一次拖动会塞进几十步。过程中直接替换 `present`，
  指针抬起时才 push 一次
- 工具栏加撤销 / 重做按钮，`disabled` 绑 `canUndo` / `canRedo`
- 绑 `Ctrl+Z` / `Ctrl+Shift+Z`（macOS 上是 `Meta`）快捷键

- [ ] **Step 5: 运行测试确认通过**

Run: `bun vitest run plugins/image-mosaic && bun typecheck`
Expected: PASS（8 项 + 既有测试）

- [ ] **Step 6: 提交**

```bash
git add plugins/image-mosaic
git commit -m "feat: add undo and redo to image-mosaic"
```

---

## Task 25: 笔刷工具接入界面

**Files:**
- Modify: `plugins/image-mosaic/src/ImageMosaicPlugin.tsx`
- Modify: `plugins/image-mosaic/src/RegionList.tsx`
- Modify: `plugins/image-mosaic/src/styles.css`

- [ ] **Step 1: 工具栏加笔刷**

工具栏从「选择 / 矩形」扩为「选择 / 矩形 / 笔刷」，选中笔刷时出现粗细滑杆
（范围 4–120 全分辨率像素，默认 24），把值作为 `brushRadius` 传给 `RegionCanvas`。

- [ ] **Step 2: 列表呈现笔画**

`RegionList` 的行标签按 `shape.kind` 区分：矩形显示「矩形区域 N」，笔画显示
「涂抹区域 N」。笔画行同样能改效果、改强度、删除。

在列表上方加一句说明：

```tsx
<p className="mosaic-hint">涂抹区域不能在画面上拖动，可在此处删除后重新涂抹。</p>
```

- [ ] **Step 3: 手动验证**

Run: `bun studio:dev`

1. 选笔刷，涂一条斜线 → 预览出现对应形状的马赛克
2. 调粗细后再涂 → 新笔画更粗，已有笔画不变
3. 列表里把某条笔画改成纯色块 → 预览更新
4. 撤销 → 笔画整条消失（而不是消失一段）

- [ ] **Step 4: 全量测试与构建**

Run: `bun run test && bun typecheck && bun studio:build`
Expected: 全绿

- [ ] **Step 5: 提交**

```bash
git add plugins/image-mosaic
git commit -m "feat: expose brush tool in image-mosaic"
```

- [ ] **Step 6: 执行阶段 6 的浏览器验证**

`browser-verification.md`「阶段 5–6 收尾」中的笔刷与撤销 / 重做两项。

---

# 阶段 7：人脸自动识别

## Task 26: YuNet 输出解码与 NMS

**Files:**
- Create: `plugins/image-mosaic/src/lib/yunet.ts`
- Test: `plugins/image-mosaic/src/lib/yunet.test.ts`
- Create: `plugins/image-mosaic/src/config.ts`

**Interfaces:**
- Consumes: `NormRect` from `@repo/image-core/geometry`；`parseModelAsset` from `@repo/model-core`
- Produces:
  ```ts
  // config.ts
  export const YUNET_ASSET: ModelAsset;
  export const YUNET_INPUT_SIZE = 320;
  export const SCORE_THRESHOLD = 0.6;
  export const IOU_THRESHOLD = 0.3;

  // yunet.ts
  export type FaceBox = { rect: NormRect; score: number };
  export function iou(a: NormRect, b: NormRect): number;
  export function nms(boxes: readonly FaceBox[], iouThreshold: number): FaceBox[];
  export function toRgbTensor(
    pixels: Pixels, target: number,
  ): { data: Float32Array; width: number; height: number; scale: number };
  export function decodeFaces(
    outputs: Readonly<Record<string, Float32Array>>,
    inputSize: number,
    scoreThreshold: number,
  ): FaceBox[];
  ```

- [ ] **Step 1: 写 config.ts**

```ts
import { parseModelAsset, type ModelAsset } from "@repo/model-core";

const YUNET_PATH =
  "opencv/face_detection_yunet/resolve/main/face_detection_yunet_2023mar.onnx";

/** 数值均已实测核对：232,589 字节，两个源字节一致。 */
export const YUNET_ASSET: ModelAsset = parseModelAsset({
  id: "yunet-face-2023mar",
  label: "YuNet 人脸检测",
  sizeBytes: 232_589,
  sha256: "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4",
  mirrors: [
    `https://huggingface.co/${YUNET_PATH}`,
    // 国内直连 huggingface.co 经常失败。
    `https://hf-mirror.com/${YUNET_PATH}`,
  ],
});

// 不要改用 jsDelivr 经 GitHub 取 opencv_zoo：该仓库用 git-lfs，
// cdn.jsdelivr.net 返回的是 131 字节的 LFS 指针文本，HTTP 状态码仍是 200。

export const YUNET_INPUT_SIZE = 320;
export const SCORE_THRESHOLD = 0.6;
export const IOU_THRESHOLD = 0.3;
```

- [ ] **Step 2: 确认模型的真实输入输出（必做，不可跳过）**

写一个一次性脚本或在浏览器控制台里加载模型，打印
`session.inputNames`、`session.outputNames` 及各自的维度，**把结果原样记进
`yunet.ts` 顶部的注释**。YuNet 的输出是按 stride 8/16/32 分组的 cls / obj / bbox / kps，
不同导出版本的名称与分组方式并不一致——凭印象写解码必然对不上。

Expected: 得到一份确定的名称与形状清单，写进注释后再进行 Step 3。

- [ ] **Step 3: 写失败的测试**

`plugins/image-mosaic/src/lib/yunet.test.ts`。IoU 与 NMS 是纯几何，可完整断言；
`decodeFaces` 用 Step 2 记录的真实形状构造小规模假输出：

```ts
import { describe, expect, it } from "vitest";
import { iou, nms, type FaceBox } from "./yunet";

const box = (x: number, y: number, size: number, score: number): FaceBox => ({
  rect: { x, y, width: size, height: size },
  score,
});

describe("iou", () => {
  it("完全重合为 1", () => {
    expect(iou(box(0, 0, 0.5, 1).rect, box(0, 0, 0.5, 1).rect)).toBeCloseTo(1, 6);
  });

  it("完全不相交为 0", () => {
    expect(iou(box(0, 0, 0.2, 1).rect, box(0.5, 0.5, 0.2, 1).rect)).toBe(0);
  });

  it("一半重叠介于 0 与 1 之间", () => {
    const value = iou(box(0, 0, 0.4, 1).rect, box(0.2, 0, 0.4, 1).rect);
    expect(value).toBeGreaterThan(0);
    expect(value).toBeLessThan(1);
  });
});

describe("nms", () => {
  it("高度重叠的框只保留分数最高的那个", () => {
    const kept = nms([box(0, 0, 0.4, 0.7), box(0.01, 0.01, 0.4, 0.9)], 0.3);
    expect(kept).toHaveLength(1);
    expect(kept[0].score).toBe(0.9);
  });

  it("互不重叠的框全部保留", () => {
    expect(nms([box(0, 0, 0.2, 0.8), box(0.6, 0.6, 0.2, 0.8)], 0.3)).toHaveLength(2);
  });

  it("输出按分数从高到低", () => {
    const kept = nms([box(0, 0, 0.2, 0.5), box(0.6, 0.6, 0.2, 0.9)], 0.3);
    expect(kept[0].score).toBe(0.9);
  });

  it("空输入返回空数组", () => {
    expect(nms([], 0.3)).toEqual([]);
  });

  it("不改动输入数组", () => {
    const boxes = [box(0, 0, 0.4, 0.7), box(0.01, 0.01, 0.4, 0.9)];
    nms(boxes, 0.3);
    expect(boxes).toHaveLength(2);
  });
});
```

再补 `toRgbTensor` 的测试：等比缩放到 `target`、居中填充、返回的 `scale` 能把
模型坐标换算回原图。以及 `decodeFaces` 的测试：低于阈值的候选被剔除、
输出坐标归一化在 0..1、坐标已按 `scale` 还原。

- [ ] **Step 4: 运行测试确认失败**

Run: `bun vitest run plugins/image-mosaic/src/lib/yunet.test.ts`
Expected: FAIL —— 找不到模块 `./yunet`

- [ ] **Step 5: 实现**

`iou` 与 `nms`：

```ts
export function iou(a: NormRect, b: NormRect): number {
  const left = Math.max(a.x, b.x);
  const top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  if (right <= left || bottom <= top) return 0;

  const overlap = (right - left) * (bottom - top);
  const union = a.width * a.height + b.width * b.height - overlap;
  return union > 0 ? overlap / union : 0;
}

/** 贪心 NMS：按分数降序取最高分，剔除与其重叠超阈值的候选。不改动输入数组。 */
export function nms(boxes: readonly FaceBox[], iouThreshold: number): FaceBox[] {
  const sorted = [...boxes].sort((a, b) => b.score - a.score);
  const kept: FaceBox[] = [];

  for (const candidate of sorted) {
    if (kept.some((box) => iou(box.rect, candidate.rect) > iouThreshold)) continue;
    kept.push(candidate);
  }

  return kept;
}
```

`toRgbTensor` 做等比缩放 + 居中填充到 `target × target`，输出 NCHW 的 Float32Array。
`decodeFaces` 按 Step 2 记录的真实输出结构，对每个 stride 生成先验点、
用 `obj × cls` 作为分数、把 bbox 偏移量还原成矩形，再统一转成归一化坐标。

**归一化坐标必须相对于原图，不是相对于 320×320 的模型输入**——否则识别框会
整体偏移。这一点由 `toRgbTensor` 返回的 `scale` 与填充偏移量负责还原，测试里要断言。

- [ ] **Step 6: 运行测试确认通过**

Run: `bun vitest run plugins/image-mosaic/src/lib/yunet.test.ts`
Expected: PASS

- [ ] **Step 7: 提交**

```bash
git add plugins/image-mosaic
git commit -m "feat: add yunet face decoding and nms"
```

---

## Task 27: 人脸 Worker 与界面接入

**Files:**
- Create: `plugins/image-mosaic/src/face.worker.ts`
- Create: `plugins/image-mosaic/src/face-protocol.ts`
- Modify: `plugins/image-mosaic/src/ImageMosaicPlugin.tsx`
- Modify: `plugins/image-mosaic/package.json`（加 `onnxruntime-web` 与 `@repo/model-core`）
- Modify: `apps/studio/lib/model-registry.ts`（加入 `YUNET_ASSET`）
- Test: `apps/studio/lib/model-registry.test.ts`

**Interfaces:**
- Consumes: `fetchModel` / `resolveWasmPaths` / `detectJspi` from `@repo/model-core`；
  Task 26 的全部产出
- Produces:
  ```ts
  export type DetectPayload = { rgba: ArrayBuffer; width: number; height: number };
  export type DetectResult = { faces: FaceBox[] };
  ```

- [ ] **Step 1: 写 face-protocol.ts 与 face.worker.ts**

```ts
// face.worker.ts 顶部
import * as ort from "onnxruntime-web";
import standardMjs from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import standardWasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
```

> **只引入 `base` 这一组制品。** 227 KB 的模型不值得走 WebGPU，因此固定用 wasm 后端；
> 不要引入 asyncify / jspi，更不要引入 jsep——jsep 的 wasm 有 26.8 MB，超过
> Cloudflare Workers 单个静态资源 25 MiB 上限，打包进去会让部署直接失败
> （见 `packages/model-core/src/ort/runtime-paths.ts` 的注释）。

worker 收到 `detect` 请求时：首次调用先 `fetchModel(YUNET_ASSET, onProgress)`
并建立 `InferenceSession`（缓存在模块作用域），随后 `toRgbTensor` → `session.run` →
`decodeFaces` → `nms`，回传 `FaceBox[]`。下载进度通过额外的 `postMessage` 上报。

- [ ] **Step 2: 界面接入**

`ImageMosaicPlugin.tsx` 增加一个「自动识别人脸」按钮：

```tsx
const faceWorkerRef = useRef<Worker | null>(null);

function ensureFaceWorker(): Worker {
  // 懒创建：没点过这个按钮的会话不加载 ORT、不发任何请求。
  // manifest 的 optional-model-download 靠的就是这一行。
  faceWorkerRef.current ??= new Worker(
    new URL("./face.worker.ts", import.meta.url),
    { type: "module" },
  );
  return faceWorkerRef.current;
}
```

首次点击时弹出确认：「自动识别人脸需要一次性下载 227 KB 的模型，之后完全离线。
打码本身不需要联网。」用户确认后才创建 worker。

识别完成后，把每个 `FaceBox` 用 `createRegion({ kind: "rect", rect })` 转成普通区域
并 `pushHistory` 一次（整批算一步，便于一键撤销）。

结果为空时提示「没有识别到人脸，可以手动框选」，**不要**表述成「图中没有人脸」。

- [ ] **Step 3: 注册表加入 YuNet**

`apps/studio/lib/model-registry.ts`：

```ts
import { YUNET_ASSET } from "@repo/plugin-image-mosaic/config";

export const modelRegistry: readonly ModelAsset[] = [ISNET_ASSET, YUNET_ASSET];
```

`apps/studio/lib/model-registry.test.ts` 追加：

```ts
it("包含 image-mosaic 的 YuNet", () => {
  expect(modelRegistry.some((asset) => asset.id === "yunet-face-2023mar")).toBe(true);
});
```

- [ ] **Step 4: 依赖与构建**

`plugins/image-mosaic/package.json` 的 `dependencies` 加：

```json
"@repo/model-core": "workspace:*",
"onnxruntime-web": "^1.23.0",
```

同时 `exports` 增加（`src/config.ts` 已在 Task 26 创建）：

```json
"./config": "./src/config.ts",
```

Run: `bun install && bun run test && bun typecheck && bun studio:build`
Expected: 全绿。**构建产物里不得出现 `ort-wasm-simd-threaded.jsep.wasm`**，
也不得出现 asyncify / jspi 那两组——本插件只用 base。

- [ ] **Step 5: 提交**

```bash
git add -A plugins/image-mosaic apps/studio bun.lock
git commit -m "feat: add optional local face detection to image-mosaic"
```

- [ ] **Step 6: 执行阶段 7 的浏览器验证**

`browser-verification.md`「阶段 7 收尾」全部四项。
**「零网络承诺必须成立」不通过，就必须把 manifest 改回 `model-download-only`**——
标签是对用户的承诺，不是文案。

- [ ] **Step 7: 收尾**

Run: `bun run test && bun lint && bun typecheck && bun studio:build`

逐条核对 spec §2.7 的九条验收标准，然后按
`superpowers:finishing-a-development-branch` 决定如何合并。
