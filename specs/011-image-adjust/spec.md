# 011 — 图片模糊与锐化（image-adjust）

## 背景

Dabang Local Studio 已有的三个图片插件（image-optimize / image-privacy /
background-remover）都是「丢文件 → 跑 → 下载」的批量队列形态，**没有任何预览能力**。

模糊与锐化是纯视觉参数：用户无法在不看结果的前提下判断「半径 12」是否合适。因此本插件
是 Studio 中第一个**预览优先、单图**的工具，交互形态与既有插件不同是刻意的。

## 目标

在 `/image-adjust` 提供高斯模糊与反锐化遮罩（unsharp mask）两种处理，实时预览、
按原分辨率导出，文件全程不出设备。

## 功能需求

- **FR-001** 单张输入，支持 JPEG / PNG / WebP，单张最大 100 MB。
- **FR-002** 两种模式：模糊（半径 0–100px）与锐化（半径 0.5–10px、强度 0–3、阈值 0–255）。
- **FR-003** 拖动滑杆后预览必须在感知上即时更新；实现上以 80ms 去抖 + 代理图渲染达成。
- **FR-004** 预览跑在最长边 ≤ 1600px 的代理图上；**滤镜半径必须按同一比例缩放**，否则
  预览与导出不一致。这是本插件最容易出错的地方，见 `src/lib/preview.ts`。
- **FR-005** 提供「按住对比原图」，松开后回到滤镜结果。
- **FR-006** 导出支持 PNG / JPEG / WebP；JPEG 无 alpha，透明区强制白底。
- **FR-007** 导出按**原图分辨率**重新计算，不得放大代理图。
- **FR-008** 所有像素运算在 Web Worker 内完成，主线程不做解码或滤波。
- **FR-009** `network: false`，运行期零网络请求。

## 非功能需求

- **PERF-001** 拖动滑杆时主线程不得出现长任务（对齐 spec 004 PERF-001）。
- **PERF-002** 解码后的代理图在 Worker 内缓存，滑杆重算不得重复解码。
- **LIMIT-001** 单图像素上限 30,000,000（约 120MB RGBA），超出等比压回并提示用户。

## 关键技术决策

### 手写可分离盒式模糊，不用 `ctx.filter = "blur(Npx)"`

浏览器原生 filter 在画布边界按**透明黑**采样，图片四周会出现渐隐暗边，必须靠 padding +
裁剪绕开；且 `OffscreenCanvas` 上的 `filter` 属性 Safari 支持较晚，而 Worker 内只有
OffscreenCanvas。手写版是纯 `Pixels → Pixels` 函数，可单元测试且跨浏览器一致。

三次盒式模糊近似高斯，复杂度 O(width × height)，**与半径无关**。

### 一个模糊原语支撑两个功能

锐化不是独立算法：`out = src + amount × (src − blur)`。因此只实现一份高质量模糊，
锐化复用它（`src/lib/sharpen.ts`）。

### 必须预乘 alpha

全透明像素的 RGB 惯例为 (0,0,0)。不预乘直接模糊，会把这些黑色混入可见邻域，让抠图 PNG
的半透明边缘出现黑边光晕。`src/lib/blur.ts` 在模糊前预乘、之后反预乘。

### 不走 Rust/wasm

`image::imageops::{blur, unsharpen}` 已在现有 Cargo 依赖内，但
`plugins/image-optimize/src/wasm/pkg/` 是**提交进仓库的预编译产物**，ADR-002 明确接受
「贡献者无 Rust 工具链」的代价。为这点算法引入构建链不划算。

## 模块

```
plugins/image-adjust/
  manifest.json
  src/
    index.ts                    # 引入 image-core 与本插件样式
    ImageAdjustPlugin.tsx       # UI，单一 effect 掌管画布
    protocol.ts                 # load / preview / export 三种请求
    worker.ts                   # 全部像素运算
    styles.css                  # @scope (.image-adjust-tool)
    lib/
      pixels.ts                 # Pixels 结构类型，ImageData 天然满足
      blur.ts                   # 可分离盒式模糊 + Wells 盒宽
      sharpen.ts                # unsharp mask
      adjust-options.ts         # 参数范围、默认值、边界校验
      preview.ts                # 代理尺寸与半径缩放
```

## Worker 协议

| 请求 | 载荷 | 说明 |
|---|---|---|
| `load` | `{ file, maxSide }` | 解码并在 Worker 内缓存代理图，返回原始代理像素与 ratio |
| `preview` | `{ settings }` | 对缓存的代理图套用滤镜，返回 RGBA 字节（transfer） |
| `export` | `{ settings, format, quality }` | 按原分辨率重新解码、滤波、编码 |
| `release` | `{}` | 清空缓存 |

`export` 刻意**重新解码**而非缓存全分辨率位图：整场会话持有 120MB RGBA 不划算，而导出
只发生一次。

## 已知取舍

- `usePluginWorker` 无 abort 能力，快速拖动会堆积请求。主线程用自增 seq 号丢弃过期结果，
  未改动 SDK。
- 前后对比用「按住显示原图」而非分屏滑块——成本低一个量级，后续可加。
- 批量处理未实现：本插件定位是单图调参。

## 验证

单元测试（`bun run test`，不是 `bun test`）覆盖：
- `blur.test.ts`：sigma=0 恒等且不改入参；纯色图模糊后边缘不变暗（验证 clamp-to-edge）；
  半透明 PNG 模糊后无黑边（验证预乘）；亮度守恒；x/y 对称
- `sharpen.test.ts`：amount/radius 为 0 时恒等；阈值抑制低幅差异；过冲被 clamp；alpha 逐字节不变
- `preview.test.ts`：`scaleSigmaToProxy` 与 `computeProxySize` 比例一致
- `adjust-options.test.ts`：越界与非有限值被拒

手动端到端见实现计划。
