# Feature Specification: Video Resize Plugin + `@repo/video-core` 抽取

**Feature Branch**: `006-video-resize`
**Created**: 2026-07-27
**Status**: Shipped
**Input**: 需要「调整视频尺寸」能力。现有 `video-compress` 只有等比缩小（最长边 cap、不放大、恒定输出 WebM），无法做精确宽高、画幅比例转换、裁剪/补边，也无法保持原格式。本切片先把两个视频插件的公共部分抽成 `@repo/video-core`，再在其上交付独立的 **Video Resize** 插件。

## Overview

Video Resize 让用户在浏览器本地：**导入视频 → 选目标画幅 → 选裁剪/补边/拉伸 → 下载**，且默认保持原容器格式（MP4 进 MP4 出）。

它与 Video Compress 的定位边界：

- **Video Compress** 卖点是「更小的文件」。输出恒为 WebM，缩放只是压缩的副手段。
- **Video Resize** 卖点是「正确的画幅」。默认不改变容器格式，尺寸是目的本身。

同时，本切片把 `video-compress` 中约 510 行可复用逻辑（队列状态机、拖拽区、队列列表、汇总面板、图标、mediabunny 封装、基础 CSS）抽取为 `packages/video-core`，两个插件都构建在其上。

## Goals

- 交付精确宽高、画幅比例预设、百分比缩放三种输入模式，配合 cover/contain/fill 三种适配方式。
- 默认保持原容器格式输出，浏览器编码能力不足时可预测地降级并提前告知用户。
- 建立 `@repo/video-core`，消除两个视频插件之间的复制粘贴，并为组件层补上目前完全缺失的测试覆盖。
- 全程本地、离线可用、无网络权限。

## Non-Goals（本切片不做）

- 视频裁剪时间段（trim）、旋转、翻转。mediabunny 支持，但不属于「尺寸」范畴。
- 手动拖拽裁剪框选取 cover 的取景区域（第一版 cover 固定居中裁剪）。
- 补边颜色自定义（第一版用 mediabunny 默认）。
- 帧率调整、码率手动输入、音轨编辑。
- 把 `video-compress` 的「最大分辨率」下拉移除。两个插件的能力允许有重叠。
- 跨插件工作流编排、账户、付费。

## User Scenarios

### US-1：横屏视频转竖屏
创作者把 1920×1080 的横屏视频拖进 Video Resize，选「9:16」比例 + 「1080」档位（得到 1080×1920），适配方式选「裁剪」，下载得到居中裁剪的竖屏 MP4，格式与原文件一致，可直接投短视频平台。

### US-2：精确尺寸交付
用户需要一个正好 800×600 的视频用于嵌入。切到「精确尺寸」模式，填 800 和 600，关掉锁定比例，选「补边」保证画面不变形，下载。

### US-3：等比缩到一半
用户只想把 4K 素材缩到 50%。切到「百分比」模式拖到 50%，无需理解适配方式（该模式不提供 fit 选项，因为等比缩放不可能变形）。

### US-4：浏览器不支持 H.264
Firefox 用户拖入 MP4。设置面板即时显示「此浏览器无法编码 H.264，将输出 WebM」。用户知情后仍可继续，得到 WebM 结果——而不是跑到 80% 才失败。

## Functional Requirements

### `@repo/video-core`

- **FR-001** 包 MUST 导出队列纯函数：`validateFile`、`formatBytes`、`buildOutputName(name, ext)`、`uniqueName`、`buildSummary`、`fitWithin`。`buildOutputName` MUST 接受扩展名参数（现实现把 `.webm` 写死）。
- **FR-002** 包 MUST 导出 `useVideoQueue({ convert })`，返回 `{ items, addFiles, removeItem, clearAll, process, retry, isProcessing, error, logs, summary }`。`convert` 的签名为 `(file, callbacks) => Promise<ConversionOutput>`，`ConversionOutput` 自带 `mimeType`。
- **FR-003** `useVideoQueue` MUST 完整管理 objectURL 生命周期：卸载时释放全部、重试时释放旧结果、移除条目时释放。
- **FR-004** `useVideoQueue` MUST 串行处理队列（保持现有行为），单个文件失败不阻塞后续文件。
- **FR-005** 转换层 MUST 拆为三段，使探测独立于执行：
  - `probeVideo(file)` → `{ width, height, codec, canDecode }`
  - `pickOutputPlan(source, request)` → `{ plan, fallbackNotice? }`
  - `convertVideo(file, plan, callbacks)` → 只执行，不做决策
- **FR-006** `pickOutputPlan` MUST 通过 `canEncodeVideo` 探测目标编码可用性；`avc` 不可用时 MUST 降级为 WebM(vp9/vp8) 并产出 `fallbackNotice` 文案，而非抛错。
- **FR-007** 包 MUST 导出 UI 组件 `VideoDropZone`、`VideoQueueList`、`BatchSummaryPanel`、`LogPanel` 及共用图标，并导出基础样式 `styles/video-core.css`。
- **FR-008** 包 MUST NOT 包含任何「压缩」或「尺寸」的领域概念。插件通过 `convert` 回调注入自己的意图。

### Video Resize 插件

- **FR-009** 插件 MUST 接受与 video-compress 相同的输入格式集合（MP4/MOV/WebM/AVI/MKV/MPEG 等，MIME 或扩展名任一匹配即可）。
- **FR-010** 设置面板 MUST 提供三种互斥的输入模式，建模为判别联合：

  ```ts
  type FitMode = 'cover' | 'contain' | 'fill';   // 裁剪 / 补边 / 拉伸
  type Ratio = '9:16' | '1:1' | '16:9' | '4:3' | '3:4';

  type ResizeSettings =
    | { mode: 'ratio';  ratio: Ratio; shortSide: number; fit: FitMode }
    | { mode: 'exact';  width: number; height: number; lockAspect: boolean; fit: FitMode }
    | { mode: 'scale';  percent: number };
  ```

- **FR-011** `scale` 模式 MUST NOT 提供 `fit` 选项。等比缩放不会变形，提供该选项只会制造困惑；判别联合使其在类型层面不可表达。
- **FR-012** `ratio` 模式 MUST 产出确定的宽高，通过「比例 + 分辨率档位」两个下拉实现。档位语义为**短边像素数**，长边由比例推出，使同一档位在横竖屏下含义一致：9:16 + 1080 → 1080×1920，16:9 + 1080 → 1920×1080，1:1 + 1080 → 1080×1080。MUST NOT 仅接受比例而在运行时猜测目标尺寸。
- **FR-013** `fit` MUST 直接采用 mediabunny 的语义，不自行实现：`cover` 填满目标框并裁掉溢出（不变形）、`contain` 完整装入并补边（不变形）、`fill` 拉伸至目标框（变形）。
- **FR-014** 输出格式默认 MUST 保持原容器：MP4→MP4、WebM→WebM、MOV/MKV/AVI→MP4。设置面板 MUST 另提供格式下拉（保持原样 / MP4 / WebM）供手动覆盖。
- **FR-015** MP4 输出 MUST 使用 `avc` + `aac`；WebM 输出 MUST 使用 `vp9`（不可用时 `vp8`）+ `opus`。
- **FR-016** 编码能力不足的提示 MUST 在设置变更时即时呈现于设置面板，而非在转换过程中报错。
- **FR-017** 与 `video-compress` 不同，本插件 MUST 允许放大（`scale` > 100%、`exact` 大于源尺寸）。
- **FR-018** 插件 MUST 声明 `network: false`、`permissions: ["file:read"]`，并用朴素语言披露「文件不离开本设备」。

### Video Compress 重构

- **FR-019** 重构后 `video-compress` MUST 保持行为与 UI 完全不变：恒定输出 WebM、最长边 cap、绝不放大、音频转 Opus、相同的文案与交互。这是本次重构的验收标准。
- **FR-020** `video-batch.ts` 与 `webcodecs-client.ts` MUST 被删除，其逻辑与测试迁入 `@repo/video-core`。

## Non-Functional Requirements

- **NFR-001（隐私）** 无任何网络请求；无 telemetry；全部处理经浏览器原生 WebCodecs 在本地完成。
- **NFR-002（体积）** 不新增运行时依赖。`mediabunny` 已在用，`avc`/`aac` 支持是其既有能力。
- **NFR-003（限制）** 沿用 2 GB 单文件上限。`exact` 模式宽高限制为 2–7680 的偶数；`scale` 模式限制 25%–200%。
- **NFR-004（文件规模）** 遵循项目规范，单文件 <800 行。重构后 `VideoCompressPlugin.tsx` 预期约 250 行（当前 759 行），`VideoResizePlugin.tsx` 预期约 300 行。

## Architecture

```
packages/video-core/
├── package.json            # @repo/video-core, deps: mediabunny, peer: react
├── index.ts                # 统一出口
├── tsconfig.json           # extends packages/typescript-config/react
├── vite.config.ts          # 供 vitest.workspace.ts 发现
└── src/
    ├── queue/
    │   ├── types.ts               # QueueItem / QueueStatus / BatchSummary / ConversionOutput
    │   ├── validate.ts            # validateFile（MIME + 扩展名 + 2GB 上限）
    │   ├── format.ts              # formatBytes / buildOutputName(name, ext) / uniqueName
    │   ├── summary.ts             # buildSummary
    │   ├── use-video-queue.ts     # ★ 队列状态机
    │   └── *.test.ts
    ├── convert/
    │   ├── probe.ts               # probeVideo
    │   ├── plan.ts                # pickOutputPlan（含编码能力降级）
    │   ├── convert.ts             # convertVideo（只执行）
    │   ├── fit.ts                 # fitWithin / resolveTarget
    │   └── *.test.ts
    ├── ui/
    │   ├── VideoDropZone.tsx
    │   ├── VideoQueueList.tsx
    │   ├── BatchSummaryPanel.tsx
    │   ├── LogPanel.tsx
    │   └── icons.tsx
    └── styles/video-core.css

plugins/video-resize/
├── manifest.json                  # id: dev.dabang.video.resize
├── package.json                   # @repo/plugin-video-resize
├── vite.config.ts / tsconfig.json
└── src/
    ├── index.ts
    ├── manifest.ts
    ├── VideoResizePlugin.tsx      # hero + 设置面板 + 组装 core 组件
    ├── styles.css                 # 仅插件特有主题/hero
    └── lib/
        ├── resize-plan.ts         # ResizeSettings → ConversionRequest
        └── resize-plan.test.ts

plugins/video-compress/            # 重构
└── src/
    ├── VideoCompressPlugin.tsx    # ~250 行
    └── lib/compress-plan.ts       # CompressSettings → ConversionRequest
                                   # video-batch.ts / webcodecs-client.ts 删除

apps/studio/routes/video-resize.tsx        # createFileRoute("/video-resize")
apps/studio/lib/plugin-registry.ts         # 注册 manifest + pluginRoutes 映射
apps/studio/tsconfig.json                  # 补 paths（顺带补漏掉的 image-privacy）
```

### 数据模型

```ts
// video-core
type ConversionOutput = {
  bytes: Uint8Array;
  filename: string;
  mimeType: string;      // 让 hook 无需知道插件输出什么
};

type SourceInfo = {
  width: number;
  height: number;
  codec: string | null;
  canDecode: boolean;
};

type ConversionRequest = {
  container: 'mp4' | 'webm' | 'source';
  quality: QualityLevel | number;
  target: { width: number; height: number; fit: FitMode } | null;  // null = 保持源尺寸
};

type ConversionPlan = {
  container: 'mp4' | 'webm';
  video: { codec: VideoCodec; bitrate: Quality | number; width?: number; height?: number; fit?: FitMode };
  audio: { codec: AudioCodec; bitrate: Quality | number };
};
```

### 数据流

1. 拖入/选择 → `validateFile` 过滤 → 入队 → 对每个文件 `probeVideo`，`canDecode === false` 的直接标记 error（不阻塞其他文件）。
2. 用户调整设置 → 插件把 `ResizeSettings` 映射为 `ConversionRequest` → `pickOutputPlan` 即时探测 → 面板显示 `fallbackNotice`（若有）。
3. 点击开始 → `useVideoQueue.process` 串行推进 → 每个文件调 `convertVideo(file, plan, callbacks)` → 进度回填到该行。
4. 完成 → `ConversionOutput` 包成 Blob + objectURL → 该行出现下载按钮。

## Error Handling

| 场景 | 处理 |
|---|---|
| 浏览器解码不了源（HEVC 等） | 入队 `probeVideo` 时即标记该条 error 并给出明确原因，不阻塞队列其他文件 |
| 浏览器编不了 `avc` | `pickOutputPlan` 降级为 WebM，设置面板即时显示提示，转换正常进行 |
| `exact` 尺寸非法（奇数/越界） | 提交前拦截，面板内联报错，不入队处理 |
| `scale` 百分比越界 | 滑块本身约束在 25–200，额外做一次提交前校验 |
| 单个文件转换失败 | 该行标记 error + 保留重试按钮（沿用现有行为） |
| `Conversion.isValid === false` / 输出无数据 | 抛出带原因的错误（沿用 `discardedTracks` 描述逻辑） |

## Testing Strategy

遵循 TDD 与 ≥80% 覆盖（项目规则）。沿用既有惯例：纯逻辑用 Vitest 单测，插件页面靠 `tsc --noEmit` + `bun studio:dev` 手动冒烟。

本次与既往不同的一点：**`useVideoQueue` 必须有状态机测试**。当前 `VideoCompressPlugin.tsx` 的 759 行组件零测试覆盖，直接重构等于裸奔。测试是重构的前置条件，不是后置产物。

- **use-video-queue.test.ts（核心）**：happy-dom 环境 + 注入假 `convert` 函数，覆盖：
  ① 入队时 `validateFile` 过滤并汇总拒绝原因；
  ② 队列串行推进（前一个 resolve 后才开始下一个）；
  ③ 单条 reject 后队列继续，该条为 `error` 状态；
  ④ 重试释放旧 objectURL 并重新执行；
  ⑤ `clearAll` 与卸载时释放全部 objectURL。
- **fit.test.ts**：迁移并扩展现有 `fitWithin` 用例（不放大、偶数化、cap ≤ 0 返回 null），新增 `resolveTarget` 对三种模式的映射。
- **plan.test.ts**：`container: 'source'` 对各输入容器的映射；`avc` 不可用时降级为 WebM 且带 notice；显式指定 container 时不被覆盖。
- **compress-plan.test.ts**：「设置 → plan」快照，锁住重构前后 plan 完全一致（FR-019 的机械化保障）。
- **resize-plan.test.ts**：三种模式各自的 `ResizeSettings → ConversionRequest` 映射；`scale` 模式产出的 request 不含 fit；非法输入被校验函数拒绝。
- **迁移**：现有 `video-batch.test.ts`（146 行）整体搬入 `packages/video-core`，按 validate/format/summary 拆分到对应文件。

## Implementation Phases

1. 建 `packages/video-core` 骨架，迁移纯函数及其现有测试。
2. 抽 convert 三段式（probe / plan / convert），加 MP4(avc+aac) 支持与降级逻辑。
3. 抽 `useVideoQueue`，补状态机测试。
4. 抽 UI 组件与基础 CSS。
5. **`video-compress` 接入 core，验证行为与 UI 零变化 → 单独提交。这是风险闸门，未通过不进入第 6 阶段。**
6. 新建 `video-resize` 插件。
7. 接线：`plugin-registry.ts`、`routes/video-resize.tsx`、studio 首页卡片、`apps/studio/tsconfig.json` paths。

## Success Criteria

- **SC-001** `video-compress` 重构前后，同一组输入文件在同一组设置下产出的 plan 完全一致，UI 无任何可见变化。
- **SC-002** 1920×1080 源在「9:16 + 1080」+ 裁剪下产出 1080×1920 且画面不变形；同一源在补边模式下产出 1080×1920 且完整画面居中带边。
- **SC-003** MP4 输入在支持 H.264 编码的浏览器上产出 MP4；在不支持的浏览器上产出 WebM，且提示在开始转换**之前**已显示。
- **SC-004** `scale` 模式设为 150% 时输出尺寸确为源的 1.5 倍（验证放大路径，FR-017）。
- **SC-005** 两个插件均在 Studio 首页作为卡片出现，`/video-compress` 与 `/video-resize` 路由可打开，网络披露文案正确。
- **SC-006** `bun test`、`bun studio:build`、各包 `typecheck` 全绿；`video-core` 单测覆盖 ≥80%。
- **SC-007** 单文件均 <800 行。

## Open Questions（实现时验证）

- **OQ-001** mediabunny 在 `fit: 'contain'` 下的补边填充色是什么？WebM 有 alpha 通道而 MP4 没有，两者行为可能不一致。预期为黑色，需实测确认；若为透明且 MP4 下表现异常，需显式指定填充色。

## Constraints（继承 004）

- 复用 `packages/ui`（shadcn/ui）与 Tailwind v4 tokens，不另建设计系统。
- 每个卡片/页面 MUST 用朴素语言披露网络访问与文件本地性。
- 遵循 per-package 惯例：`tsconfig` extends `packages/typescript-config/react`；新增包/插件均需 `vite.config.ts` 供 `vitest.workspace.ts` 发现。
- 不引入 `@testing-library/*`。
- 注：视频转换沿用 `video-compress` 既有做法，在主线程调用 mediabunny 的 `Conversion`（编解码实际由浏览器原生 WebCodecs 在独立线程执行），不额外包 Web Worker。这与 004 对「重处理进 Worker」的约束是既有偏离，本切片不改变现状。
