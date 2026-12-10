# Feature Specification: Video Crop Canvas (直接操作式裁切)

**Feature Branch**: `007-video-crop-canvas`
**Created**: 2026-07-29
**Status**: Shipped
**Input**: 006 交付的 `video-resize` 用三模式表单驱动裁切，用户反馈「不太直观」。本切片把主交互换成直接操作：预览视频、拖动定位、滚轮缩放，输出框外的部分即被裁掉。

## Overview

用户拖入视频后看到一个固定比例的输出框，视频在框内浮动。**拖动**改变取景位置，**滚轮/捏合**改变放大倍数，框外部分被裁掉。所见即所得。

与 006 的关系：006 的三模式（比例预设 / 精确宽高 / 百分比）继续存在，但降级为**只决定输出框的尺寸**。取景由画布决定。

## Goals

- 让「把横屏视频裁成竖屏，并且人物在画面里的位置是对的」成为一次拖拽，而不是一次数值推算。
- 保持批量可用：每个文件有独立取景，未调整的默认居中填满，拖 20 个文件直接导出仍然成立。
- 全程本地、离线可用、无网络权限。

## Non-Goals（本切片不做）

- 补边 / 信箱模式。见下方「关键约束」——这是本切片主动放弃的能力。
- 拉伸（`fill`）变形输出。
- 旋转、翻转、时间段裁剪（trim）。
- 关键帧动画式的运镜（Ken Burns）。
- 逐帧预览洗刷（scrubbing）以外的播放控制；不做时间线。

## 关键约束：画布只能填满，不能露白

mediabunny 的 `crop` 矩形**会被自动钳制到源视频尺寸**（`CropRectangle` 文档明载）。因此「把视频缩到比输出框小、四周留白」无法用 `crop` 表达：一旦缩到露白，矩形被钳回源边界，留白意图丢失；而 `fit: 'contain'` 只会居中，表达不了「缩小并偏移到左上角」。

本切片的取舍是：**缩放下限锁定在「刚好填满输出框」**。只能放大和平移。

三个后果，全部是有意的：

1. 裁切矩形永远落在源范围内 → 输出像素精确，所见即所得。
2. `fit` 恒为 `'fill'`（裁切后宽高比已等于输出框），006 引入的 `cover`/`contain`/`fill` 三选一整体消失。**`video-resize` 因此失去「补边」能力**——这是一次能力删减，不是遗漏。
3. 006 spec 的 OQ-001（mediabunny `contain` 补边填什么颜色）在本插件范围内不再存在，无需实测。

## User Scenarios

### US-1：横屏转竖屏且主体居中
创作者拖入 1920×1080 的采访素材，选 9:16 / 1080。画布显示视频居中填满竖屏框，左右被裁。人物偏在画面右侧，用户直接把视频往左拖，人物进入框中央，导出。

### US-2：放大裁掉边缘杂物
画面边缘有穿帮。用户滚轮放大到 1.4 倍，拖动构图，杂物被推出框外，导出。

### US-3：批量，只精调其中一个
拖入 8 个同机位素材，全部默认居中填满，直接导出。发现第 5 个构图偏了，点队列第 5 行，画布切到它，拖一下，只重导这一个。

## Functional Requirements

### 取景数据模型

- **FR-001** 每个队列项 MUST 持有独立的取景状态 `CropView`，与输出框尺寸无关：

  ```ts
  type CropView = {
    zoom: number;      // >= 1，1 表示刚好填满输出框
    centerX: number;   // 0..1，取景中心在源画面中的归一化横坐标
    centerY: number;   // 0..1
  };
  ```

- **FR-002** 默认取景 MUST 为 `{ zoom: 1, centerX: 0.5, centerY: 0.5 }`（居中填满）。用户从不调整也能直接导出。
- **FR-003** 取景状态 MUST 与输出框解耦：切换比例（9:16 → 1:1）时不重置用户的构图，而是按同一 `CropView` 对新框重新求解并钳制。
- **FR-004** `zoom` MUST 被钳制在 `[1, MAX_ZOOM]`；`centerX`/`centerY` MUST 被钳制到使裁切矩形完全落在源范围内的区间。钳制 MUST 在纯函数层完成，不依赖 DOM。

### 求解与导出

- **FR-005** 包 MUST 提供纯函数 `viewToCrop(view, frame, source): CropRectangle`，无 DOM 依赖：

  ```
  coverScale     = max(frameW / sourceW, frameH / sourceH)
  effectiveScale = coverScale * view.zoom
  cropW          = frameW / effectiveScale
  cropH          = frameH / effectiveScale
  left           = clamp(centerX * sourceW - cropW / 2, 0, sourceW - cropW)
  top            = clamp(centerY * sourceH - cropH / 2, 0, sourceH - cropH)
  ```

- **FR-006** 包 MUST 提供纯函数 `viewToLayout(view, frame, source): { width: number; height: number; left: number; top: number }`——`<video>` 元素的 CSS 像素尺寸，以及其左上角相对输出框左上角的偏移（缩放后为负值或零）。它与 `viewToCrop` MUST 由同一份换算逻辑推导，二者不得独立实现——预览与输出发生漂移是本功能最严重的失败模式。
- **FR-007** 手势换算 MUST 也是纯函数：`panBy(view, dx, dy, frame, source)` 与 `zoomAt(view, nextZoom, anchor, frame, source)`，输入为 CSS 像素增量，输出为钳制后的新 `CropView`。组件只负责把事件喂给它们。
- **FR-008** `ConversionRequest` 与 `ConversionPlan` MUST 新增可选 `crop?: CropRectangle`，`convertVideo` MUST 原样透传给 mediabunny 的 `Conversion.init`。
- **FR-009** 有 `crop` 时 `fit` MUST 恒为 `'fill'`（裁切结果宽高比已等于输出框）。

### 画布交互

- **FR-010** 画布 MUST 用真实 `<video>` 元素渲染，外层容器 `overflow: hidden`，通过尺寸与偏移定位。MUST NOT 用逐帧 `drawImage` 到 canvas。
- **FR-011** 画布 MUST 支持鼠标拖动平移、滚轮缩放（以指针位置为锚点）、以及触摸设备的单指平移与双指捏合。
- **FR-012** 画布 MUST 支持播放/暂停，用于确认运动内容的构图。默认暂停在首帧。
- **FR-013** 队列中选中哪一行，画布 MUST 显示哪个文件。选中态 MUST 在队列行上可见。
- **FR-014** 画布 MUST 有键盘可达的等价操作：方向键平移、`+`/`-` 缩放，容器可聚焦并有可见焦点环。
- **FR-015** 源尚未探测完成（`status === "probing"`）或探测失败的项，画布 MUST 显示对应状态而非空白或报错。

### 设置面板（降级为输出框选择器）

- **FR-016** `ResizeSettings` MUST 去掉 `fit` 字段，改名为语义准确的 `FrameSettings`，三种模式保留：

  ```ts
  type FrameSettings =
    | { mode: "ratio";  ratio: Ratio; shortSide: number }
    | { mode: "exact";  width: number; height: number; lockAspect: boolean }
    | { mode: "scale";  percent: number };
  ```

- **FR-017** `scale` 模式下输出框 = 源尺寸 × 百分比，与源同比例，因此裁切退化为整幅、`zoom` 恒为 1。画布 MUST 在该模式下停用平移与缩放并说明原因，而不是让用户徒劳拖拽。
- **FR-018** 输出格式（保持原样 / MP4 / WebM）、画质、以及 006 建立的 H.264 降级提示 MUST 全部保留，行为不变。

## Non-Functional Requirements

- **NFR-001（隐私）** 无任何网络请求。预览用 `URL.createObjectURL(file)`，与转换共用同一个 `File`，不额外读取。
- **NFR-002（性能）** 手势进行中 MUST 直接写 DOM 样式更新变换，MUST NOT 每个指针事件都 `setState` 到队列——那会让每次移动重渲整个队列列表。取景状态在手势结束时（`pointerup` / `pointercancel` / 滚轮停止后的一次防抖）提交一次到 React。提交后的渲染结果 MUST 与手势过程中直接写入的样式一致，不得跳动。
- **NFR-003（体积）** 不新增运行时依赖。手势自行实现，不引入手势库。
- **NFR-004（资源）** 预览用的 objectURL MUST 与 006 已有的输出 objectURL 一样被完整回收：切换选中项、移除条目、清空队列、组件卸载。
- **NFR-005（限制）** `MAX_ZOOM` 定为 8。放大到源分辨率不足时不阻止，但 MUST 在画布上提示画质会下降。

## Architecture

```
packages/video-core/
├── src/convert/plan.ts          # ConversionRequest/Plan 增加 crop?: CropRectangle
├── src/convert/convert.ts       # 透传 crop 给 Conversion.init
└── index.ts                     # 重导出 mediabunny 的 CropRectangle 类型

plugins/video-resize/src/
├── lib/
│   ├── crop-view.ts             # ★ CropView 类型 + viewToCrop / viewToLayout
│   │                            #   + panBy / zoomAt + 钳制。纯函数，无 DOM。
│   ├── crop-view.test.ts        # ★ 本切片的测试核心
│   ├── frame-settings.ts        # 由 resize-plan.ts 改名而来，去掉 fit
│   └── frame-settings.test.ts
├── CropCanvas.tsx               # ★ 画布组件：<video> + 手势 + 键盘
├── VideoResizePlugin.tsx        # 组装：画布 + 队列 + 降级后的设置面板
└── styles.css                   # 画布与选中态样式
```

`crop-view.ts` 放在插件内而非 `video-core`：目前只有本插件需要交互式取景，`video-core` 依 006 的 FR-008 不承载领域概念。若将来出现第二个消费者再上移。`crop` 字段进 core，因为 `convertVideo` 必须把它交给 mediabunny。

### 数据流

1. 拖入 → `useVideoQueue` 校验入队 → `probeVideo` 得到 `source` 尺寸。
2. 每项初始化 `CropView` 为默认居中填满（FR-002）。
3. 选中某项 → `CropCanvas` 用 `viewToLayout` 渲染 `<video>`。
4. 用户拖拽/缩放 → `panBy`/`zoomAt` 产出新 `CropView` → 立即更新 DOM 变换，受控地提交到 React 状态。
5. 开始导出 → 每项 `viewToCrop` 求出 `CropRectangle` → 连同 `FrameSettings` 求出的输出框尺寸组成 `ConversionRequest` → `pickOutputPlan` → `convertVideo`。

## Error Handling

| 场景 | 处理 |
|---|---|
| 源尚在探测 | 画布显示「读取视频信息…」，交互停用（FR-015） |
| 源无法解码 | 画布显示该项的错误文案，交互停用；队列行保持 006 的错误态与重试按钮 |
| `<video>` 无法播放该文件（浏览器能解码但 `<video>` 不支持容器） | 画布退化为「无法预览，但仍可按默认取景导出」，MUST NOT 阻止导出 |
| 输出框尺寸非法 | 沿用 006 的 `frameSettingsError`，提交前拦截 |
| 用户缩放到超出源分辨率 | 允许，画布提示画质下降（NFR-005） |

## Testing Strategy

沿用既有惯例：纯逻辑 Vitest 单测，组件靠 `tsc --noEmit` + 浏览器手动冒烟。不引入 `@testing-library/*`。

**`crop-view.test.ts` 是本切片的核心**，因为预览与导出必须像素一致，而这只能靠纯函数层保证：

- `viewToCrop` 的钳制不变量：对任意 `zoom ≥ 1` 与任意 `centerX/Y ∈ [0,1]`，产出的矩形 MUST 完整落在 `[0,0,sourceW,sourceH]` 内，且宽高比等于输出框。用表驱动覆盖横源/竖源/方源 × 竖框/横框/方框。
- `zoom = 1` 时 MUST 恰好等于居中 cover 的结果——与 `geometry.ts` 已有的 cover 语义交叉验证。
- `viewToLayout` 与 `viewToCrop` 的一致性：同一 `CropView` 下，布局算出的可见源区域 MUST 等于 `viewToCrop` 的结果（容许亚像素误差）。**这是防止预览与输出漂移的机械化保障。**
- `panBy` / `zoomAt` 的钳制：越界输入 MUST 被夹住而不是抛错；`zoomAt` 以锚点缩放时，锚点下的源像素 MUST 保持在锚点位置。
- 换框重解（FR-003）：同一 `CropView` 从 9:16 切到 1:1，结果 MUST 仍然合法且构图中心不跳变。
- `frame-settings.test.ts`：迁移 006 的 `resize-plan.test.ts`，去掉 `fit` 相关用例。

## Success Criteria

- **SC-001** 1920×1080 源、9:16 / 1080 输出、默认取景，导出 MUST 为 1080×1920 的居中裁切，取景与 006 的 `cover` 输出相同。不要求逐像素一致——006 走 mediabunny 的 `fit: 'cover'`，本切片走 `crop` + `fit: 'fill'`，是两条重采样路径，边缘可能差一个像素。要求的是输出尺寸相同、构图相同。
- **SC-002** 拖动画布使某个可识别物体位于框中央，导出后该物体 MUST 仍在中央。预览与输出不漂移。
- **SC-003** 放大到 2 倍并平移后导出，输出画面 MUST 与画布上看到的一致。
- **SC-004** 队列中 8 个文件，只调整第 5 个，导出后 MUST 只有第 5 个构图不同，其余为默认居中。
- **SC-005** 切换输出比例后，已调整过的取景 MUST 不重置为默认，且仍然合法。
- **SC-006** 画布可用键盘完成平移与缩放，焦点可见。
- **SC-007** `bun run test`、`bun typecheck`、`bun studio:build` 全绿；`crop-view.ts` 单测覆盖 ≥90%（它是像素正确性的唯一保障）。
- **SC-008** 单文件均 <800 行。

## Open Questions（实现时验证）

- **OQ-001** `<video>` 元素能预览的容器集合，是否小于 mediabunny 能转换的集合？若某些 MKV/AVI 能转但不能预览，FR 的降级路径（「无法预览但仍可导出」）就会成为常见路径而非边缘情况，可能需要更明显的提示。需在浏览器实测 MKV / AVI / MOV。

## Constraints（继承 004 / 006）

- 复用 `packages/ui` 与 Tailwind v4 tokens，不另建设计系统。
- 每个卡片/页面 MUST 用朴素语言披露网络访问与文件本地性。
- `tsconfig` extends `packages/typescript-config/react.jsonc`；新增源文件所在包已有 `vite.config.ts`。
- 不引入 `@testing-library/*`。
- 测试命令为 `bun run test`，不是 `bun test`（后者被 Bun 内建 runner 遮蔽）。
