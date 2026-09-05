# 013 — 图片水印（image-watermark）

> 本插件依赖 `012-image-mosaic` 第 1 部分定义的**共享底座**，不重复描述。
> 实际用到的是 `@repo/image-core/geometry`（自由拖拽定位的归一化坐标换算）
> 与 image-core 既有的 io / queue / ui 导出。
> **不依赖** `model-core` 与 `image-core/pixels`——本插件不加载任何模型，也不做模糊运算。
> 落地顺序见 012 §2.8：本插件排在底座三阶段之后、image-mosaic 之前。

## 背景

Studio 现有图片工具都是「读入 → 变换 → 导出」的单向管线，没有任何**叠加内容**的能力。
加水印是图片工具里最高频的诉求之一，且天然适合本地优先：需要打水印的往往是尚未发布的
设计稿、证件照、内部资料——正是用户最不愿上传的一类文件。

与 `image-mosaic` 相反，水印的参数是**可跨图复用**的，所以本插件采用批量队列形态，
与 `image-optimize` / `image-privacy` 一致，并额外提供单图实时预览。

## 目标

在 `/image-watermark` 提供文字与图片两类水印，支持九宫格锚点定位、自由拖拽定位与满图平铺，
一套参数批量应用到多张图并打包为 ZIP。全程不联网。

## 功能需求

- **FR-001** 批量输入，支持 JPEG / PNG / WebP，复用 `image-core` 的拖放区与队列。
- **FR-002** 文字水印：内容、字号、颜色、字重、不透明度、旋转角度。
- **FR-003** 图片水印：上传一张 PNG（通常带透明底）作为水印，可调缩放与不透明度。
- **FR-004** 描边 / 投影开关（见「关键技术决策」——这不是装饰）。
- **FR-005** 三种定位模式：九宫格锚点 + 偏移、预览上自由拖拽、满图平铺（可调角度与间距）。
- **FR-006** 单图实时预览；预览跑在最长边 ≤ 1600px 的代理图上。
- **FR-007** 批量导出 ZIP，文件名不冲突（复用 `buildOutputName` / `uniqueName`）。
- **FR-008** 输出格式支持 PNG / JPEG / WebP，并提供「**保持原格式**」作为批量默认值。
- **FR-009** 全部像素运算在 Web Worker 内完成。
- **FR-010** 水印参数可存为预设，下次进入自动恢复。
- **FR-011** `network: false`，运行期零网络请求。

## 非功能需求

- **PERF-001** 调整参数时主线程不得出现长任务（对齐 spec 004 PERF-001）。
- **PERF-002** 预览图的解码结果在 Worker 内缓存；Logo 位图只传输与解码一次。
- **PERF-003** 平铺模式下，单张大图的水印绘制不得退化为上千次逐个文本排版（见下）。
- **LIMIT-001** 单图像素上限沿用 `image-core` 的 `MAX_IMAGE_PIXELS`。

## 关键技术决策

### 所有几何量相对化，逐图解析

这是本插件的**核心正确性问题**。批量意味着尺寸各异的图共用一套参数，而位置与大小天然是像素量。

| 参数 | 存法 | 不这么存的后果 |
|---|---|---|
| 字号 / Logo 尺寸 | 图片**短边**的百分比 | 4000px 与 800px 的图，同一个「48px」一个像蚊子一个盖满屏 |
| 位置偏移 | 图片宽 / 高的百分比 | 边距在不同尺寸上视觉不一致 |
| 平铺间距 | 短边百分比 | 同上 |

这是 012 §2.3「区域坐标一律归一化」在批量场景下的同构版本：**存相对量，渲染时各乘各的尺寸。**

### 参数模型

```ts
type Anchor = "tl"|"tc"|"tr"|"ml"|"mc"|"mr"|"bl"|"bc"|"br";

type Placement =
  | { mode: "anchor"; anchor: Anchor; offsetX: number; offsetY: number }  // 偏移为百分比
  | { mode: "free";   x: number; y: number }                              // 0..1
  | { mode: "tile";   angle: number; gapX: number; gapY: number; stagger: boolean };

type Source =
  | { kind: "text"; text: string; sizePct: number; color: string;
      weight: number; outline: "none" | "stroke" | "shadow" }
  | { kind: "logo"; widthPct: number };   // 位图另行传入并在 worker 内缓存

type WatermarkSettings = {
  source: Source;
  placement: Placement;
  opacity: number;   // 0..1
  rotation: number;  // 单个水印的旋转；tile 模式下由 placement.angle 接管
};
```

### 描边 / 投影是功能，不是装饰

白色水印落在白色背景上就是隐形的，而批量处理时用户无法逐张检查底色。描边或投影是让水印
在任意底图上保持可读的最低成本手段，实现成本仅几行 canvas 调用。

### 中文字体走系统字体栈，不内置字体文件

Worker 内 `OffscreenCanvas.fillText` 使用 `sans-serif`，落到系统 CJK 字体。
内置一套中文字体是 3–8 MB 起且需子集化，不划算。代价是同一份参数在不同操作系统上字形
不完全一致——对水印这个用途可接受。

**这一条不作为已知事实写入实现，必须真机验证。** 见 `browser-verification.md`：
需在 Chrome / Firefox / Safari 上确认 Worker 内 `OffscreenCanvas` 的中文渲染。

**验证失败的备案（已定）**：把水印图层的绘制移回主线程（DOM canvas 字体能力完整），
渲染为 `ImageBitmap` 后转移给 worker 合成。代价是每张图多一次主线程绘制，
但仅限水印那一小块区域，不触及整图像素。

### 平铺的两个坑

1. **旋转后仍须盖满全图**：重复范围要按旋转后的扩展包围盒计算，不能按原图宽高铺，
   否则四角留空。该几何单独放 `lib/tile.ts`，纯函数并强制单测——四角少一行在预览里
   极难用肉眼发现。
2. **性能（PERF-003）**：4000×3000 密集平铺会产生上千次 `fillText`。做法是**先将一个平铺
   单元渲染进小的 OffscreenCanvas，再用 `createPattern` 加变换一次性填充**，
   把上千次文本排版降为一次。

### 预设存 localStorage，且必须校验

对应 012 §1 资产策略的第二档（用户偏好不上服务器）。
读取时**必须做 schema 校验**：localStorage 是外部数据，可能被用户改过，也可能是旧版本写入的。
不校验就 spread 进 state 会直接在 UI 上炸开。

### Worker 协议

与 image-mosaic 不同，这里是「一份参数 × N 张图」，因此分两类请求：

| 请求 | 用途 |
|---|---|
| `setLogo { blob }` | 解码并在 worker 内缓存 Logo 位图，只传一次，不随每张图重复传输 |
| `preview { file, settings, maxSide }` | 代理图预览；缓存当前预览图的解码结果 |
| `render { file, settings, format, quality }` | 单张全分辨率渲染，批量时由主线程逐个调用 |
| `release` | 释放会话 |

批量**串行**执行（沿用现有插件做法），逐张回报进度给 `BatchSummaryPanel`。

## 直接复用的既有能力

拖放区、队列类型、批量汇总面板、`buildZip` / `downloadZip`、`buildOutputName` / `uniqueName`、
编解码与像素预算，全部来自 `@repo/image-core`。本插件几乎不需要新的基础设施，
只有 `lib/tile.ts` 与 `lib/layout.ts` 是新几何。

## 模块

```
plugins/image-watermark/
  manifest.json               # network: false, capabilities: ["batch", "offline"]
  package.json
  vite.config.ts
  tsconfig.json
  src/
    index.ts
    ImageWatermarkPlugin.tsx  # 外壳、队列、批量编排
    WatermarkPreview.tsx      # 预览画布 + 自由拖拽定位
    WatermarkControls.tsx     # 参数面板
    manifest.ts
    protocol.ts
    worker.ts
    lib/
      watermark-settings.ts   # 类型、默认值、校验
      layout.ts               # 锚点 / 偏移 / 相对尺寸 → 像素几何
      tile.ts                 # 平铺网格与旋转覆盖
      text-layer.ts           # 文本测量、描边 / 投影绘制
      presets.ts              # localStorage 存取 + schema 校验
    styles.css
```

`apps/studio` 连带新增 `routes/image-watermark.tsx`，并在 `lib/plugin-registry.ts` 注册
manifest 与路由。

## 测试

> 跑测试使用 `bun run test`，**不能用 `bun test`**——后者会被 Bun 内建 runner 劫持，
> 绕过 happy-dom 环境并报出假失败。

### 单元测试

| 模块 | 关键用例 |
|---|---|
| `layout` | 九个锚点各自落位正确；相对尺寸在极端长宽比下不溢出画面 |
| `tile` | **旋转后仍盖满全图（四角不留空）**；间距与错位排布 |
| `watermark-settings` | 默认值合法；越界参数被钳制 |
| `presets` | 损坏 / 旧版本 localStorage 数据被校验拒绝，而非污染 state |
| `text-layer` | 文本测量与描边偏移；空字符串与超长文本的边界 |

### 组件测试（happy-dom）

预览上的自由拖拽定位、锚点切换、模式切换后参数保持一致。

### 浏览器验证

见 `browser-verification.md`，必测项：
- Chrome / Firefox / Safari 上 Worker 内 `OffscreenCanvas` 的**中文水印渲染**
  （失败则启用主线程绘制备案）
- 大图密集平铺的渲染耗时符合 PERF-003
- 批量处理期间主线程无长任务

## 验收标准

1. 同一套参数应用到尺寸差异悬殊的一批图，**水印的相对大小与边距视觉一致**。
2. 文字 / 图片 / 平铺三种模式均正确，**中文正常渲染**。
3. 批量导出 ZIP，文件名不冲突；「保持原格式」逐图跟随源格式。
4. 白底图上的白色水印，开启描边后可读。
5. 运行期零网络请求，manifest 的 `network: false` 名副其实。
6. 预设可保存并在下次进入时恢复；手动写入损坏数据不会导致 UI 崩溃。
7. 首页目录出现新卡片，标签为「Local-only」。

## 风险

| 风险 | 缓解 |
|---|---|
| Worker 内中文渲染不达预期 | 已定的主线程绘制备案，在浏览器验证阶段决策 |
| 平铺旋转几何算错，四角留空 | `lib/tile.ts` 纯函数化并强制单测，不依赖肉眼检查 |
| 大图密集平铺卡顿 | `createPattern` 方案（PERF-003），验证阶段实测 |
| 自由拖拽定位在不同长宽比的图上落点不同 | 已知且接受：自由模式本就是逐图微调用；批量场景引导用户使用锚点模式 |
