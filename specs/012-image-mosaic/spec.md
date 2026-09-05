# 012 — 图片打码（image-mosaic）与共享资产底座

> 本 spec 同时定义 **image-mosaic 插件**与它所依赖的**共享底座改造**。
> `013-image-watermark` 依赖本文的第 2 节（共享底座），不重复描述。

## 背景

Dabang Local Studio 现有的图片工具里，没有一个能处理「遮住图片里的某一块」这个需求：

- `image-privacy` 只做 EXIF/GPS/XMP 元数据剥离，不碰像素。
- `image-adjust` 的高斯模糊作用于**整张图**，无法圈定区域。
- `background-remover` 处理的是前景/背景分离，不是遮盖。

「打码」是本地优先产品最有说服力的一类场景：截图里的手机号、合同上的身份证、照片里的路人脸——这些恰恰是用户最不愿意上传到在线工具的内容。

同时，本插件引入了 Studio 的第一个**可选模型**（人脸检测）。这迫使我们把 background-remover
里那套「下载—校验—缓存」的模型基建从插件内部提取为全站资产层，并给 manifest 增加一个新的
网络状态，用来诚实表达「核心功能不联网，仅可选功能需要一次性下载」。

## 目标

在 `/image-mosaic` 提供区域级遮盖：矩形框选与笔刷涂抹两种圈选方式，马赛克 / 模糊 / 纯色块
三种遮盖效果，实时预览、按原分辨率导出。核心路径全程不联网；人脸自动识别为可选增强。

---

# 第 1 部分：共享底座

本部分的改动服务于 012 与 013 两个插件，且先于它们落地。

## 1.1 新增 `packages/model-core`

把 `plugins/background-remover/src/lib/` 下三个与抠图无关的文件升格为全站资产层。

```
packages/model-core/
  package.json
  vite.config.ts              # defineProject({ test: { environment: "happy-dom" } })
  tsconfig.json
  index.ts                    # 唯一入口。无 React、无 DOM 组件，worker 内可直接引用
  src/
    registry.ts               # ModelAsset 类型与校验
    cache-key.ts              # 与镜像解耦的稳定缓存键
    cache.ts                  # 状态查询 / 清除 / 列举已缓存
    fetch.ts                  # 多镜像下载 + 流式进度 + SHA-256 校验
    migrate.ts                # 旧 URL 键 → 新稳定键
    ort/capability.ts         # 自 background-remover 原样搬移
    ort/runtime-paths.ts      # 自 background-remover 原样搬移
    *.test.ts                 # 测试随文件迁移
```

**整包不得出现 React 或 `document`**：`ort/runtime-paths.ts` 在 worker 内被调用，
`fetch.ts` 也可能在 worker 内触发。这与 `@repo/image-core/io` 存在的理由完全相同
（root barrel 带 React，Vite 的 React Refresh preamble 会在 Worker 里解引用 `window`）。

### 注册表形状

```ts
export type ModelAsset = {
  /** 稳定标识，进缓存键，不随镜像变化 */
  id: string;
  label: string;
  sizeBytes: number;
  sha256: string;
  /** 有序镜像列表，逐个降级 */
  mirrors: readonly string[];
};
```

**FR-S001** 现有两个模型的注册表条目（数值均已实测核对）：

| id | label | sizeBytes | sha256 | mirrors |
|---|---|---|---|---|
| `isnet-general-use` | ISNet General Use | 176213804 | `4c56bbc21588459dda11efba5a4a8ee163969da109ae170fb1988c1c2ea4a90a` | huggingface.co → hf-mirror.com |
| `yunet-face-2023mar` | YuNet 人脸检测 | 232589 | `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4` | huggingface.co → hf-mirror.com |

具体 URL：

```
isnet  主源  https://huggingface.co/x-Liola-x/isnet-general-use-onnx/resolve/main/isnet-general-use.onnx
       备源  https://hf-mirror.com/x-Liola-x/isnet-general-use-onnx/resolve/main/isnet-general-use.onnx
yunet  主源  https://huggingface.co/opencv/face_detection_yunet/resolve/main/face_detection_yunet_2023mar.onnx
       备源  https://hf-mirror.com/opencv/face_detection_yunet/resolve/main/face_detection_yunet_2023mar.onnx
```

> **不要使用 jsDelivr 经 GitHub 取 `opencv_zoo` 的模型。** 该仓库用 git-lfs 存储，
> `cdn.jsdelivr.net/gh/opencv/opencv_zoo@main/...` 返回的是 131 字节的 LFS 指针文本，
> HTTP 状态码为 200。这正是 FR-S003 要求「校验失败也降级」的现实依据。

## 1.2 缓存键必须与镜像解耦

**FR-S002** Cache API 的键使用合成的稳定 URL，与实际下载源无关：

```
https://models.dabang.dev/<id>/<sha256>
```

现行实现用**下载 URL 本身**作键。一旦引入镜像，同一模型从主源命中与从备源命中会写成两条
缓存记录，用户换个网络环境就要重新下载 176 MB。该域名不需要真实存在，仅作缓存键。

**FR-S003** 镜像降级语义：按 `mirrors` 顺序尝试；**网络错误与 SHA-256 校验失败都降级到下一
个镜像**；全部耗尽才抛错。进度回调在每次尝试开始时重置。

校验失败之所以也要降级而非直接失败：CDN 返回错误页或 LFS 指针时同样是 200，内容却不是模型。
把这种情况当作「这个镜像不可用」处理，比让整个下载失败更贴近现实。

**FR-S004** 旧缓存键迁移：首次查询某模型时，若新键未命中而**旧的主源 URL 键**命中，
则将该 Response 复制到新键并删除旧键。这让 background-remover 的既有用户不必重下 176 MB。
迁移代码需带注释说明可在若干版本后删除。

## 1.3 `packages/image-core` 扩充

**FR-S005** 新增 worker 安全子路径 `@repo/image-core/geometry`（导出理由同 `io`）：

```
src/geometry/rect.ts       # NormRect{x,y,w,h} 0..1 ↔ 像素矩形；clamp；归一化
src/geometry/hit-test.ts   # 点命中哪个矩形 / 哪个手柄
src/geometry/resize.ts     # 八向手柄缩放（可自 video-resize 的 crop-view 提炼）
src/geometry/mask.ts       # 描点连线光栅化为覆盖遮罩（Uint8Array，0..255）
```

**FR-S006** 新增 `src/pixels/`，把 `plugins/image-adjust/src/lib/` 的 `blur.ts`（含其预乘
alpha 的实现）与 `pixels.ts`（`Pixels` 类型）**原样上移**，`image-adjust` 改为消费共享版本。
理由：image-mosaic 的「模糊」效果需要同一份实现，而跨插件 import 不可接受。测试随文件迁移。

## 1.4 manifest 增加「可选模型」状态

**FR-S007** `packages/plugin-sdk/src/manifest.ts` 的 `network` 联合类型增加一个取值：

```ts
network: z.union([
  z.boolean(),
  z.literal("model-download-only"),
  z.literal("optional-model-download"),
]),
```

语义：**核心功能运行期零网络请求；仅当用户主动触发某个可选功能时，才一次性下载模型。**

连带改动：
- `apps/studio/lib/tool-catalog.ts` 的 `deriveTags`：该取值产出标签「本地优先·可选模型」。
- `apps/studio/lib/plugin-registry.ts` 的 `describeNetwork`：新增对应文案。

这个状态必须名副其实——见 FR-011 与验收标准第 4 条。

## 1.5 模型管理面板

**FR-S008** Studio 新增路由 `/models`（`apps/studio/routes/models.tsx`），列出本机已缓存的
模型——标签、占用空间、缓存状态——并支持逐个清除。入口从首页目录页的页脚进入。
消费 `@repo/model-core`，**不属于任何插件**，因此不进 `pluginRegistry`，也不出现在工具卡片列表里。
`clearModelCache` 现已有实现但无 UI 出口；一个「本地优先」的产品应当让用户看得见、
也拿得回自己设备上的空间。

---

# 第 2 部分：image-mosaic 插件

## 2.1 功能需求

- **FR-001** 单张输入，支持 JPEG / PNG / WebP。**不做批量**——区域是逐图手绘的，批量无语义。
- **FR-002** 矩形框选：可新建、选中、拖动、八向手柄缩放、删除。
- **FR-003** 笔刷涂抹：可涂抹任意非矩形区域（车牌、签名、不规则敏感区）。
- **FR-004** 三种遮盖效果，**逐区域**可切换：马赛克（格子边长可调）、模糊（sigma 可调）、
  纯色块（颜色可选）。
- **FR-005** 实时预览：区域增删改后预览即时更新。预览跑在最长边 ≤ 1600px 的代理图上。
- **FR-006** 撤销 / 重做，上限 50 步。
- **FR-007** 「按住对比原图」，松开回到处理结果（沿用 image-adjust 的交互）。
- **FR-008** 导出支持 PNG / JPEG / WebP，**按原图分辨率**重新计算，不得放大代理图。
- **FR-009** 全部像素运算在 Web Worker 内完成。
- **FR-010** 可选的人脸自动识别：一键框出图中人脸，结果为**可再编辑的普通矩形区域**。
- **FR-011** 未触发人脸识别的会话，运行期**零网络请求，且不加载 onnxruntime**。

## 2.2 非功能需求

- **PERF-001** 拖动区域或滑杆时主线程不得出现长任务（对齐 spec 004 PERF-001）。
- **PERF-002** 解码后的代理图在 Worker 内缓存，重算不得重复解码（沿用 011 的会话缓存）。
- **LIMIT-001** 单图像素上限沿用 `image-core` 的 `MAX_IMAGE_PIXELS`，超出等比压回并提示。

## 2.3 关键技术决策

### 区域坐标一律归一化存储

预览跑在代理图、导出跑全分辨率。区域若存像素坐标，预览里框住的脸导出时必然错位。

因此 `NormRect` 与描点均存 0..1，两端各自乘自己的尺寸。这是 011 那条「滤镜半径必须按比例
缩放」教训的同构版本。

`strength`（马赛克格子边长 / 模糊 sigma / 笔刷半径）反过来存**全分辨率像素**，渲染代理图时
乘 `ratio`——与 011 的 `settingsForProxy` 保持同一套做法，不另立规矩。
**格子边长下限钳到 1px**，否则重度缩放下预览会显示成完全没有马赛克。

### 笔刷存描点向量，不存遮罩位图

`{ kind: "stroke"; points: NormPoint[]; radius: number }`。

换来三件事：撤销就是弹栈；状态体积与图片尺寸无关；任意分辨率下可精确重绘。
存位图则要么绑死某个分辨率，要么在撤销时保存多份大数组。

### 三种效果统一为「包围盒 + 覆盖遮罩」

每个 Shape 先归约成 `{ bbox, mask }`——矩形是满覆盖，描点序列光栅化成 0..255 的遮罩——
然后由单一合成函数在包围盒内计算效果并按遮罩混合回原图。

```
shape-mask.ts:  Shape → { bbox, mask }
composite.ts:   (pixels, bbox, mask, effect, strength) → pixels
pixelate.ts:    马赛克原语（块内均值，块对齐到区域原点而非图片原点）
```

像素代码因此只有一份，矩形与笔刷不走两条路径，模糊直接复用 `@repo/image-core/pixels`。

### 两个 Worker，ORT 不进核心路径

| Worker | 内容 | 何时创建 |
|---|---|---|
| `worker.ts` | 全部像素运算，协议 load / preview / export / release | 选择图片时 |
| `face.worker.ts` | onnxruntime-web + YuNet 前后处理 | **仅在用户点击「自动识别人脸」时** |

这是 FR-011 能够成立的实现基础，也是 manifest 用 `optional-model-download` 而非
`model-download-only` 的依据：从不使用该功能的用户，运行期确实零网络、也不加载 ORT 的 wasm。

### 人脸检测固定用 wasm 后端

227 KB 的模型不值得走 WebGPU。因此只需 onnxruntime-web 的 `base` 一组 wasm 制品，
不引入 asyncify / jspi。（`runtime-paths.ts` 中关于 jsep 那份 26.8 MB wasm 会超出
Cloudflare Workers 单资源 25 MiB 上限的警告注释，随文件搬移到 model-core，不得丢失。）

检测跑在**已缓存的代理图**上（YuNet 输入本就是小图），输出经 NMS 后转为 `NormRect[]`
批量插入区域列表。识别结果是普通可编辑矩形，UI 不承诺识别出全部人脸。

## 2.4 必须写进 UI 的两条说明

1. **只有纯色块是不可逆的。** 马赛克与模糊在信息论上都保留残余信息，对小字号文字尤其
   可能被复原。遮盖敏感信息时应引导用户使用纯色块。
2. **导出会顺带清除 EXIF。** 经 canvas 重编码后原始元数据不保留。这是副作用而非承诺，
   需明说，并指向 `image-privacy` 做纯粹的元数据清理。

## 2.5 模块

```
plugins/image-mosaic/
  manifest.json               # network: "optional-model-download"
  package.json
  vite.config.ts
  tsconfig.json
  src/
    index.ts                  # 引入 image-core 样式与本插件样式
    ImageMosaicPlugin.tsx     # 外壳与状态编排
    RegionCanvas.tsx          # 指针 / 键盘交互覆盖层
    RegionList.tsx            # 区域列表与逐区域参数
    manifest.ts
    protocol.ts               # load / preview / export / release
    worker.ts                 # 像素运算，不依赖 onnxruntime
    face.worker.ts            # 懒加载 ORT + YuNet
    lib/
      regions.ts              # Region 模型与不可变增删改
      regions-proxy.ts        # 全分辨率参数 → 代理图参数
      history.ts              # 撤销栈
      shape-mask.ts           # Shape → { bbox, mask }
      composite.ts            # 效果合成
      pixelate.ts             # 马赛克原语
      yunet.ts                # 前后处理 + NMS
    styles.css
```

`apps/studio` 连带新增 `routes/image-mosaic.tsx`，并在 `lib/plugin-registry.ts` 注册
manifest 与路由。

**文件体量约束**：`RegionCanvas.tsx` 是最可能超标的文件（对照 `video-resize/src/CropCanvas.tsx`
已 750 行，逼近 800 上限）。因此坐标换算、命中测试、手柄缩放全部下沉到
`@repo/image-core/geometry`，组件内只保留事件绑定与渲染。

## 2.6 测试

新包与新插件只要带 `vite.config.ts` 即被根 `vitest.workspace.ts` 的 `packages/*`、
`plugins/*` 通配自动纳入，无需改工作区配置。

> 跑测试使用 `bun run test`，**不能用 `bun test`**——后者会被 Bun 内建 runner 劫持，
> 绕过 happy-dom 环境并报出假失败。

### 单元测试（纯函数，覆盖率主战场）

| 模块 | 关键用例 |
|---|---|
| `model-core/fetch` | 镜像逐个降级；**200 但校验失败（LFS 指针）必须降级而非报错**；全部耗尽才抛；进度回调逐次重置 |
| `model-core/cache-key`、`migrate` | 换镜像后键不变；旧键迁移一次且只迁一次 |
| `image-core/geometry` | 归一化↔像素往返无损；命中测试边界；手柄缩放不翻转、不越界 |
| `regions-proxy` | 格子边长按 ratio 缩放且钳到 ≥ 1px |
| `shape-mask` | 矩形满覆盖；描点连线的遮罩与包围盒正确 |
| `pixelate` | 块内均值正确；区域边缘残块处理 |
| `composite` | 遮罩边缘混合；三种效果各自作用范围不外溢 |
| `history` | 撤销/重做序列；上限截断 |
| `yunet` | NMS 合并重叠框、剔除低分框、坐标归一化 |

### 组件测试（happy-dom）

沿用 `plugins/video-resize/src/CropCanvas.test.tsx` 的先例，用合成指针事件覆盖
框选、拖动、缩放、删除、撤销/重做与键盘操作。

### 浏览器验证

见 `browser-verification.md`：模型下载中断重试与断网提示、大图（≥ 24MP）预览拖动时
主线程无长任务。

## 2.7 验收标准

1. 拖出矩形后预览即时出现马赛克；**导出的全分辨率图上位置与强度和预览一致**
   （用固定尺寸的测试图核对，这是本插件最容易出错处）。
2. 三种效果可逐区域切换；纯色块导出后目标区域无任何残余信息。
3. 笔刷可涂抹非矩形区域；撤销 / 重做行为正确。
4. **从未点击「自动识别人脸」的会话：DevTools Network 面板零请求，且 ORT 不进入加载。**
5. 点击人脸识别后首次下载 232,589 字节并缓存；再次进入不重复下载；识别结果为可编辑矩形。
6. 导出文件不含 EXIF。
7. background-remover 迁移到 model-core 后功能无回归，**且既有用户的 176 MB 缓存不被作废**。
8. 首页目录出现新卡片，标签为「本地优先·可选模型」。
9. 模型管理面板能列出已缓存模型与占用空间，可单独清除。

## 2.8 落地顺序

本 spec 与 013 共用一条落地路径，顺序由依赖关系决定。**每一阶段结束时仓库应可跑、测试全绿。**

| 阶段 | 内容 | 归属 |
|---|---|---|
| 1 | `packages/model-core` 抽取 + 镜像降级 + 缓存键迁移；background-remover 迁移 | 012 §1.1–1.2 |
| 2 | `image-core`：`geometry/` 新增、`pixels/` 上移、image-adjust 改为消费 | 012 §1.3 |
| 3 | plugin-sdk 新状态 + tool-catalog / registry 连带改 + 模型管理面板 | 012 §1.4–1.5 |
| 4 | **image-watermark 全量** | 013 |
| 5 | image-mosaic：矩形 + 三效果 + 导出 | 012 §2 |
| 6 | image-mosaic：笔刷涂抹 + 撤销栈 | 012 §2 |
| 7 | image-mosaic：人脸检测（`face.worker.ts` + YuNet） | 012 §2 |

**水印先于打码**，是因为它不碰 ORT 也不碰遮罩光栅化，能最快验证第 1–3 阶段的底座是否好用；
底座若有问题，在水印阶段暴露的修复成本远低于在打码阶段暴露。

## 2.9 风险

| 风险 | 缓解 |
|---|---|
| background-remover 迁移回归 | 原样搬移 + 测试跟随 + 缓存键迁移测试；阶段 1 单独完成并验证 |
| `RegionCanvas.tsx` 膨胀超 800 行 | 几何全部下沉到 `image-core/geometry` |
| YuNet 在小脸 / 侧脸上漏检 | 定位为**辅助**：结果可编辑，UI 不承诺识别全部人脸 |
| 大图叠加多区域导致内存压力 | 沿用 `MAX_IMAGE_PIXELS` 现有钳制与提示 |
