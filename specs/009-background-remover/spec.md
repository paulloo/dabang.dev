# Feature Specification: Background Remover（本地抠图）

**Feature Branch**: `009-background-remover`
**Created**: 2026-08-01
**Status**: Shipped
**Input**: 008 打通了 Documents 类目。本切片给 Images 类目加上第一个 **本地 ML** 工具：在浏览器内用 WebGPU 跑分割模型去除图片背景，输出透明 PNG 或电商白底图。模型首次从 CDN 下载并缓存，之后完全离线。

## Overview

用户拖入图片，插件用 ONNX 分割模型算出前景遮罩，把背景抠掉，导出透明 PNG 或指定纯色底。推理全部在 Web Worker + WebGPU 内完成，**图片本身永不上传**。

与现有插件的关系：这是继 ai-chat 之后第二个需要模型下载的插件，沿用它已验证的模式（`CacheStatus` 状态机、`navigator.gpu` 探测、进度条）；同时沿用 image-privacy 的批量队列与 ZIP 导出。

## 模型选型与许可证（决策前置）

**这一节是选型的硬约束，实现时不得随意替换模型。**

| 模型 | 许可证 | 商用 | 备注 |
|---|---|---|---|
| **isnet-general-use**（DIS） | Apache-2.0 | ✅ | **本切片默认**。通用前景分割，质量满足电商白底图 |
| u2netp | Apache-2.0 | ✅ | 体积极小，质量次一档，作为「快速模式」备选 |
| BiRefNet | MIT | ✅ | 质量更高，但体积大得多，v1 不用 |
| RMBG-1.4 / 2.0 | BRIA 自有许可 | ❌ **非商用** | 效果好但商用需另行授权。**默认不采用** |

Dabang 的目标用户包含跨境电商卖家（商业用途），因此默认模型必须是可商用许可。若后续取得 BRIA 商业授权，可通过 `config.ts` 单点替换模型 URL 与输入尺寸，架构无需改动。

模型 artifact 从 Hugging Face CDN 拉取，URL 与 SHA-256 校验和写死在 `config.ts`（见「完整性校验」）。

## Goals

- 让「把商品图抠成白底」成为一次拖拽，且图片不离开设备。
- 首次下载后完全离线可用，缓存状态对用户透明可见（沿用 ai-chat 的措辞）。
- 批量处理 + ZIP 导出，与 image-privacy 体验一致。
- 把 ONNX 推理管线沉淀下来，供后续本地 ML 插件（OCR、本地翻译）复用。

## Non-Goals（本切片不做）

- 手动画笔修补遮罩边缘。v1 是全自动，不做交互式抠图。
- 发丝级 matting（trimap / alpha matting 后处理）。
- 人像专用模型（MODNet）与通用模型的自动切换。
- 背景替换为**图片**（只做透明与纯色）。
- 服务端推理兜底。没有 WebGPU 且 WASM 也不可用时直接告知不支持，不上传。
- 视频抠图。

## User Scenarios

### US-1：电商白底图
卖家拖入 12 张商品实拍图，选「纯色底 · 白」，一次导出 ZIP，直接上架。

### US-2：透明素材
设计师拖入一张产品图，导出透明 PNG，拿去合成海报。

### US-3：首次使用
用户第一次打开，看到「需一次性下载模型（约 XX MB），下载后完全离线」，点击下载，进度条走完，状态变为「已缓存」。

### US-4：不支持的设备
用户在老旧浏览器打开，插件明确提示「当前浏览器不支持 WebGPU，已回退到 CPU 模式，速度较慢」或在两者都不可用时提示不支持——不静默失败，也不上传图片。

## Functional Requirements

### 能力探测（`lib/capability.ts`）

```ts
export type Backend = "webgpu" | "wasm";
export type CapabilityReport =
  | { ok: true; backend: Backend; note: string | null }
  | { ok: false; reason: string };

export async function detectBackend(): Promise<CapabilityReport>;
```

- `navigator.gpu` 存在且 `requestAdapter()` 返回非空 → `webgpu`
- 否则检测 WASM（`WebAssembly` 可用）→ `wasm`，`note` 为 `当前设备不支持 WebGPU，已回退到 CPU 模式，处理会明显变慢。`
- 两者都不可用 → `{ ok: false, reason: "当前浏览器不支持本地推理，请升级浏览器后重试。" }`

探测在组件挂载时执行一次，结果写入 state，决定 UI 呈现与 `executionProviders` 顺序。

### 模型缓存（`lib/model-cache.ts`）

用 **Cache API**（`caches.open("dabang-models-v1")`）存放模型，key 为模型 URL。

```ts
export type CacheStatus = "checking" | "cached" | "missing" | "unknown";

export async function getCacheStatus(url: string): Promise<CacheStatus>;

/** 带进度的下载并写入缓存；已缓存则直接返回。 */
export async function fetchModel(
  url: string,
  expectedSha256: string,
  onProgress: (received: number, total: number | null) => void,
  signal?: AbortSignal,
): Promise<ArrayBuffer>;

export async function clearModelCache(url: string): Promise<void>;
```

- 进度通过 `response.body.getReader()` 逐块累计；`Content-Length` 缺失时 `total` 为 `null`，UI 退化为不确定态进度条。
- 支持中途取消（`AbortSignal`），取消后不写入缓存。
- UI 提供「清除已下载模型」按钮，调用 `clearModelCache`。

**完整性校验**：下载完成后计算 `crypto.subtle.digest("SHA-256", buffer)`，与 `config.ts` 中写死的校验和比对，不符则丢弃并报 `模型文件校验失败，请重试下载。`。这道校验是必须的——模型来自第三方 CDN，而它随后会被当作可执行的计算图加载。

### 推理管线

**预处理（`lib/preprocess.ts`，纯函数）**

```ts
export type PreprocessConfig = {
  size: number;                 // 模型输入边长，isnet-general-use 为 1024
  mean: readonly [number, number, number];
  std: readonly [number, number, number];
};

/** RGBA 像素 → NCHW Float32Array，形状 [1,3,size,size] */
export function toTensor(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  config: PreprocessConfig,
): Float32Array;
```

图片先用 `OffscreenCanvas` 缩放到 `size × size`（直接拉伸，不保持比例——遮罩会被还原回原尺寸，形变在还原时抵消），再做通道分离与归一化。

**后处理（`lib/postprocess.ts`，纯函数）**

```ts
/** 模型输出 [1,1,size,size] → 归一化到 0-255 的单通道遮罩 */
export function normalizeMask(output: Float32Array, size: number): Uint8ClampedArray;

export type Background = { kind: "transparent" } | { kind: "color"; hex: string };

/** 把遮罩作为 alpha 应用到原图；color 背景时预先填底再合成 */
export function composite(
  sourceRgba: Uint8ClampedArray,
  maskAtSourceSize: Uint8ClampedArray,
  width: number,
  height: number,
  background: Background,
): Uint8ClampedArray;
```

模型输出需先 min-max 归一化（ISNet 输出未经 sigmoid 压到 0-1），再双线性缩放回原图尺寸后应用。缩放走 `OffscreenCanvas`，不在纯函数里做。

**输出格式**

| 背景选择 | 输出 |
|---|---|
| 透明 | PNG（保留 alpha） |
| 纯色 | PNG；另提供 JPEG 选项（无 alpha，体积小，适合电商平台） |

命名：`{原名}-无背景.png`；批量多份 → ZIP `抠图结果.zip`。

### 批量队列（`lib/batch.ts`）

对齐 `plugins/image-privacy/src/lib/privacy-batch.ts` 的形状：

```ts
const MAX_FILE_BYTES = 100 * 1024 * 1024;
export const SUPPORTED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export type QueueStatus = "ready" | "processing" | "done" | "error";
export type QueueItem = {
  id: string; file: File; sourceUrl: string;
  status: QueueStatus; result: { url: string; size: number } | null; error: string | null;
};

export function validateFile(file: File): string | null;   // "仅支持 JPEG、PNG、WebP" / "文件超过 100MB 上限"
export function buildOutputName(name: string, ext: "png" | "jpg"): string;
export function buildSummary(items: QueueItem[]): { readyCount: number; doneCount: number; errorCount: number };
```

**串行处理**：队列逐张推理，不并发。GPU 显存有限，并发多张会 OOM。每张完成后 postMessage 一次进度。

## Architecture

```
plugins/background-remover/
  manifest.json
  package.json               @repo/plugin-background-remover
  tsconfig.json              复制自 plugins/image-privacy
  vite.config.ts             defineProject({ test: { environment: "happy-dom" } })
  src/
    index.ts
    manifest.ts
    config.ts                模型 URL / SHA-256 / 输入尺寸 / 归一化参数 / 展示名
    protocol.ts              Worker payload / result
    segment.worker.ts        ORT session 生命周期 + 推理
    BackgroundRemoverPlugin.tsx
    styles.css
    lib/
      capability.ts          + capability.test.ts
      model-cache.ts         + model-cache.test.ts
      preprocess.ts          + preprocess.test.ts
      postprocess.ts         + postprocess.test.ts
      batch.ts               + batch.test.ts
```

### manifest.json

```json
{
  "id": "dev.dabang.image.background-remover",
  "name": "Background Remover",
  "version": "0.1.0",
  "description": "在浏览器内用 WebGPU 去除图片背景，导出透明 PNG 或纯色底图。需一次性下载模型，之后完全离线，图片永不上传。",
  "entry": "./src/BackgroundRemoverPlugin.tsx",
  "permissions": ["file:read"],
  "network": "model-download-only",
  "inputs": ["image/jpeg", "image/png", "image/webp"],
  "outputs": ["image/png", "image/jpeg", "application/zip"],
  "capabilities": ["batch", "offline"]
}
```

`deriveCategory` 由 `image/*` 判为 **Images**；`deriveTags` 会输出 `Batch` / `One-time download` / `Offline`。目录页无需改动。

### 依赖

```
dependencies:  onnxruntime-web ^1.23.0, fflate ^0.8.2, react ^19.2.3, react-dom ^19.2.3, @repo/plugin-sdk workspace:*
devDependencies: 同 image-privacy，另加 @webgpu/types ^0.1.71（ai-chat 已用同版本）
```

**ORT 运行时二进制必须本地打包，不走 CDN。** onnxruntime-web 默认从 jsDelivr 拉 `.wasm`/`.mjs`，那会让插件在「已缓存模型」状态下仍然发起网络请求，直接违背 `model-download-only` 的承诺。实现时通过 Vite 把 ORT 的 wasm 资源作为应用资产打包，并设置 `ort.env.wasm.wasmPaths` 指向同源路径。唯一允许的外部请求是**模型文件本身，且仅在未缓存时**。

### Worker 协议（`protocol.ts`）

```ts
export type InitPayload = { modelBytes: ArrayBuffer; backend: Backend };
export type InitResult = { backend: Backend };   // 实际生效的后端，可能因回退与请求不同

export type SegmentPayload = {
  rgba: ArrayBuffer;          // 原图像素
  width: number;
  height: number;
};
export type SegmentResult = { output: Float32Array; size: number };  // 模型原始输出，未归一化
```

职责划分：**Worker 只负责跑 session**，输入原图像素、输出模型原始张量。归一化（`normalizeMask`）、缩放回原尺寸、合成，全部在主线程完成——它们需要 Canvas，且其中两步是可单测的纯函数。这样 Worker 不依赖任何图像 API，边界最干净。

会话复用：`init` 建立一次 `ort.InferenceSession`，后续 `segment` 复用，不每张重建。

`segment.worker.ts` 遵循 `PluginWorkerRequest/Response` 协议，与 image-privacy 的 `worker.ts` 同构；错误经 `errorMessage(unknown)` 归一为中文。

### 数据流

```
挂载 → detectBackend() → 决定后端 / 不支持则停在提示态
     → getCacheStatus(MODEL_URL) → "cached" | "missing"

用户点「下载模型」（missing 时）
     → fetchModel(url, sha256, onProgress) → 校验 SHA-256 → 写入 Cache API

首次处理
     → worker.run("init", { modelBytes, backend })

每张图片（串行）
     → createImageBitmap(file) → OffscreenCanvas 绘制 → getImageData → rgba
     → worker.run("segment", { rgba, width, height })   ← transfer rgba.buffer
     → output（模型原始张量）→ normalizeMask() → 遮罩（模型尺寸）
     → Canvas 双线性放大回原尺寸
     → composite(sourceRgba, mask, w, h, background)
     → ImageData → Canvas → toBlob("image/png") → URL.createObjectURL
```

**buffer 只读不存**（同 008）：`transfer` 会 detach 主线程侧 buffer。每张图的 rgba 都是当次现取，绝不缓存复用。

### 注册（两处 + 一处依赖声明）

1. `apps/studio/lib/plugin-registry.ts`：import manifest、加入 `buildRegistry`、`pluginRoutes` 加 `"dev.dabang.image.background-remover": "/background-remover"`
2. 新增 `apps/studio/routes/background-remover.tsx`
3. `apps/studio/package.json` 加 `"@repo/plugin-background-remover": "workspace:*"`

`tool-catalog.ts` 无需改动。

### UI 结构与状态模型

```ts
type State = {
  capability: CapabilityReport | null;   // null = 探测中
  cacheStatus: CacheStatus;
  downloadProgress: { received: number; total: number | null } | null;
  sessionReady: boolean;
  items: QueueItem[];
  background: Background;
  outputFormat: "png" | "jpg";
  busy: boolean;
  opError: string | null;
};
```

布局：hero（含「图片永不上传，仅模型需一次性下载」事实条）→ 模型状态卡（缓存状态 / 下载按钮 / 进度条 / 清除缓存）→ 后端提示条（WASM 回退时可见）→ 导入区 → 队列列表（原图与结果对照）→ 背景与格式选择 → 处理按钮 → 批量下载。

**无障碍约束（继承 007）**：队列行不加 `role="button"`，行内的移除/下载按钮需保持可达；进度条用 `role="progressbar"` 并给 `aria-valuenow`。

## Error Handling

**设备级**（挂在页面顶部，阻断处理）

| 情况 | 文案 |
|---|---|
| 无 WebGPU 且无 WASM | `当前浏览器不支持本地推理，请升级浏览器后重试。` |
| 回退到 WASM | `当前设备不支持 WebGPU，已回退到 CPU 模式，处理会明显变慢。`（提示而非阻断） |

**模型级**（挂在模型状态卡）

| 情况 | 文案 |
|---|---|
| 下载失败 / 离线 | `模型下载失败，请检查网络后重试。` |
| SHA-256 不符 | `模型文件校验失败，请重试下载。` |
| 会话创建失败 | `模型加载失败，请清除缓存后重新下载。` |
| 显存不足 | `显存不足，请尝试关闭其他标签页，或改用较小的图片。` |

**文件级**（挂在该条队列项，其余照常）

| 情况 | 文案 |
|---|---|
| 非支持格式 / 超限 | 见 `validateFile` |
| 解码失败 | `无法读取该图片，文件可能已损坏。` |
| 推理失败 | worker 归一后的消息 |

## Testing Strategy

Vitest + happy-dom。**运行命令是 `bun run test`，不是 `bun test`**。

模型推理本身不做单元测试（需真实 GPU 与完整模型 artifact），改为纯函数全覆盖 + 手工验收清单。

### `preprocess.test.ts`
- 2×2 纯色 RGBA → 已知 NCHW 输出，逐元素断言归一化结果
- 输出长度恒为 `3 * size * size`
- 通道顺序正确（构造 R/G/B 各异的像素，验证落在正确平面）

### `postprocess.test.ts`
- `normalizeMask`：全 0 输入 → 全 0；含负值输入 → min-max 后落在 0-255
- `composite` 透明背景：mask=0 处 alpha=0，mask=255 处 alpha=255 且 RGB 不变
- `composite` 纯色背景：mask=0 处等于背景色且 alpha=255
- 半透明边缘：mask=128 时 RGB 为前景与背景的线性混合

### `model-cache.test.ts`
- mock `caches` 与 `fetch`：未缓存 → `missing`；已缓存 → `cached`
- 进度回调按块累计，`Content-Length` 缺失时 `total` 为 `null`
- SHA-256 不符时抛错且**不写入缓存**
- `AbortSignal` 取消后不写入缓存

### `capability.test.ts`
- mock `navigator.gpu` 存在且 adapter 非空 → `webgpu`
- adapter 返回 null → 回退 `wasm` 且 `note` 非空
- 两者皆无 → `ok: false`

### `batch.test.ts`
- `validateFile` 三种格式通过、`image/gif` 拒绝、101MB 拒绝
- `buildOutputName("a.jpg", "png")` → `a-无背景.png`

覆盖率目标 80%+（分母不含 `segment.worker.ts` 与 UI 组件）。

### 手工验收（无法自动化的部分）
见下方 Success Criteria 中标注「手工」的条目。

## Success Criteria

- [ ] `bun run test` 全绿，纯函数模块覆盖率 ≥ 80%
- [ ] `bun --filter @repo/plugin-background-remover typecheck` 无错
- [ ] 首页 **Images** 分区出现卡片，带 `Batch` / `One-time download` / `Offline` 标签
- [ ] （手工）首次进入显示未缓存态，下载进度条正常推进，完成后状态变「已缓存」
- [ ] （手工）刷新页面后状态直接为「已缓存」，且 **Network 面板零请求**
- [ ] （手工）单张商品图能抠出可用的透明 PNG，边缘无明显锯齿块
- [ ] （手工）批量 8 张串行处理不崩溃，导出 ZIP 数量正确
- [ ] （手工）纯色白底输出可直接用于电商平台（无残留 alpha 通道）
- [ ] （手工）禁用 WebGPU 后回退 WASM 仍能出结果，且顶部有回退提示
- [ ] （手工）断网状态下，已缓存模型仍可完整处理图片
- [ ] 「清除已下载模型」后状态回到未缓存，Cache API 中确实无残留

## Open Questions（实现时验证）

- **OQ-001**：`isnet-general-use` 的 ONNX artifact 实际体积与 SHA-256 需在实现时确认并写入 `config.ts`；文案中的「约 XX MB」同步替换为实测值。若 fp16 或 int8 量化版质量可接受，优先用量化版以缩短首次下载。
- **OQ-002**：onnxruntime-web 的 WebGPU EP 对该模型是否全算子支持？若有算子回退到 CPU 导致比纯 WASM 更慢，需实测后决定默认后端。
- ~~**OQ-003**：ORT wasm 资产在 Vite 下的打包方式~~ **已解决（2026-08-01）**：用 Vite `?url` 导入，`wasmPaths` 传 `{ mjs, wasm }` 对象。**关键约束**：onnxruntime-web 1.27 的 WebGPU EP 调用 wasm 胶水导出的 `webgpuInit`，该符号只存在于 **asyncify** 与 **jspi** 构建中；`jsep` 与基础构建都没有。指向 jsep 会抛 `webgpuInit is not a function`，被回退逻辑吞掉后静默降级 CPU。制品选择见 `lib/runtime-paths.ts`（纯函数 + 回归测试），升级 ORT 时必须重新核对该映射。
- **OQ-004**：1024×1024 输入对大图（4000px+）的遮罩放大后边缘是否够锐利？若不足，评估是否需要分块推理或更高输入分辨率。
- **OQ-005**：Cache API 在 Safari 的配额策略较激进，模型可能被静默驱逐。需验证驱逐后 `getCacheStatus` 能正确回到 `missing` 而不是崩溃。

## Constraints（继承 004 / 005 / ai-chat）

- 图片数据**永不离开设备**；唯一的外部请求是模型文件，且仅在未缓存时发生。
- ORT 运行时二进制随应用打包，同源加载，不走第三方 CDN。
- 模型许可证必须允许商用（见「模型选型与许可证」）。
- 推理在 Web Worker 内完成，主线程不阻塞。
- UI 文案中文，错误信息面向用户可读，不暴露堆栈。
- `lib/` 内纯函数与同名 `.test.ts` 一一对应；单文件不超过 400 行。
- 不修改 `packages/plugin-sdk` 的 manifest schema。
