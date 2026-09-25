# Feature Specification: PDF 水印与页码（pdf-toolkit 第三切片）

**Feature Branch**: `015-pdf-watermark-page-numbers`
**Created**: 2026-09-17
**Status**: Implemented（浏览器验证见 `browser-verification.md`）
**Depends on**: `013-image-watermark`（水印参数模型与绘制）、`014-pdf-page-tools`（缩略图管线、模式结构）
**Input**: Stirling-PDF 路线图第 2 步。给 PDF 加文字 / 图片水印与页码，全程本地、`network: false`。

> 给实现者：先读 `specs/013-image-watermark/spec.md` 的「参数模型」「所有几何量相对化」两节，
> 以及 `plugins/pdf-toolkit/src/` 的现有结构。测试命令 **`bun run test`**，不是 `bun test`。

## 目标

- 「水印」模式：文字或 Logo 水印，九宫格锚点或满页平铺，不透明度 / 旋转 / 描边，作用于指定页码范围。参数与 image-watermark **完全同一套**，预设互通。
- 「页码」模式：六个位置、模板（如 `第 {n} 页 / 共 {total} 页`）、起始编号、字号、边距、颜色，作用于指定页码范围。
- 两个模式都在当前文件的第一页选中页上实时预览。
- 把 013 的水印参数、绘制与控件从 `plugins/image-watermark` 抽到新包 `packages/watermark-core`，两个插件共用。

## Non-Goals（本切片不做）

- 自由拖拽定位（013 的 `placement.mode === "free"`）与手写签名放置。二者都需要在页面预览上交互拖拽，放到下一切片。PDF 水印 UI 不提供 free 模式；若读到含 free 的预设，按 `anchor: "mc"` 处理。
- 矢量 / 可选中文字水印。见决策 1。
- 页码的自定义字体、罗马数字、奇偶页不同位置。
- 修改已有注释 / 表单的层级；水印总是画在页面内容流末尾（最上层）。
- Bates 编号、页眉页脚多段文字。

## Functional Requirements

### 水印

- **FR-001** 新 tab「水印」，作用于单份当前文件；页码范围输入与缩略图网格复用 014 的 `RangeSelection`（同拆分的升序去重语义），默认全部页。
- **FR-002** 参数面板直接使用 `@repo/watermark-core` 的 `WatermarkControls`，隐藏「自由位置」选项。
- **FR-003** 预设与 image-watermark 共用同一个 localStorage 键（`dabang.watermark.preset.v1`）：在图片工具存的水印，PDF 工具里能直接载入，反之亦然。
- **FR-004** 预览：取选中范围的第一页，在其缩略图上叠加按当前参数绘制的水印层，参数变化即时重绘（主线程，缩略图尺寸，开销可忽略）。
- **FR-005** 导出文件名 `{原名}-水印.pdf`。
- **FR-006** 页面带 `/Rotate` 时，水印按**阅读器中看到的方向**摆放（右下角就是看到的右下角，文字是正的）。

### 页码

- **FR-010** 新 tab「页码」，作用于单份当前文件，页码范围语义同 FR-001。
- **FR-011** 参数：
  | 参数 | 取值 | 默认 |
  |---|---|---|
  | 位置 | `tl` `tc` `tr` `bl` `bc` `br` | `bc` |
  | 模板 | 必须包含 `{n}`；可含 `{total}`；≤ 40 字符 | `{n} / {total}` |
  | 起始编号 | 整数 0–9999 | 1 |
  | 字号 | 6–48 pt | 10 |
  | 边距 | 0–144 pt，距页面可见边缘 | 24 |
  | 颜色 | `#rrggbb` | `#333333` |
- **FR-012** 编号规则：选中页按升序排列，第 i 个（从 0 计）编号为 `起始编号 + i`；`{total}` = `起始编号 + 选中页数 − 1`（即最后一个编号）。未选中的页不编号、不占号。
- **FR-013** 模板校验失败时不允许导出，错误文案：缺 `{n}` → `模板必须包含 {n}`；过长 → `模板不能超过 40 个字符`。
- **FR-014** 预览：选中范围第一页的缩略图上，按真实比例画出该页的页码文本。
- **FR-015** 导出文件名 `{原名}-页码.pdf`。
- **FR-016** 与 FR-006 相同，按阅读方向定位。

### 通用

- **FR-020** 两个模式的写入都在 Worker 内完成；导出沿用「主线程只持有 File，每次现取 buffer」的约束。
- **FR-021** 加密 / 损坏 / 空文档的报错沿用 `pdf-load.ts` 的文案。
- **FR-022** `manifest.json` 描述补充「加水印、页码」。

### 非功能

- **PERF-001** 同尺寸页面的水印层只栅格化、嵌入一次，所有页复用同一个图像对象，体积增量与页数无关。实测：锚点文字水印约 29 KB / 种页面尺寸；A4 满页平铺约 396 KB（原定 < 200 KB 未达成，优化方向见验证记录）。
- **PERF-002** 水印层分辨率：每 pt 2 px（144 DPI），最长边不超过 4096 px。
- **PERF-003** 不新增运行时依赖；pdf.js 仍按需加载。

## 关键技术决策

### 1. 水印栅格化为透明 PNG 叠加，而非 PDF 矢量文字

pdf-lib 的标准 14 字体只支持 WinAnsi，中文水印必须嵌入 CJK 字体——子集化需要 fontkit 与数 MB 的字体文件，违背 PERF-003，且与 013「字体走系统字体栈」冲突。

做法：Worker 内用 `OffscreenCanvas` 按页面**可见尺寸**创建画布，调用 013 原样的 `drawWatermark(canvas, settings)`（不画底图，只画水印），编码为 PNG，`pdf-lib` `embedPng` 后 `drawImage` 铺满页面。

收益：与图片工具像素级一致（描边、阴影、平铺、CJK 全部复用已验证的代码）；同尺寸页复用一张图。代价：水印不可选中、放大后是 144 DPI 位图。对「机密 / 仅供验证」类水印可接受，UI 不宣称矢量。

013 已在 Chromium Worker 中验证 `OffscreenCanvas.fillText` 的 CJK 渲染；Firefox / Safari 仍为未知，沿用 013 的结论与待测项。

### 2. 页码：能矢量就矢量，否则逐页栅格

页码文本逐页不同，且多为数字与斜杠——`Helvetica` 能编码时直接 `page.drawText`（矢量、可选中、体积极小）。模板含非 WinAnsi 字符（如「第」「页」）时，对该页文本用 `OffscreenCanvas` 以 4× 分辨率栅格化为 PNG 再 `drawImage`。判断用 pdf-lib 字体自身的编码能力（`font.encodeText` 抛错即不可编码），不维护字符表。

### 3. 旋转补偿：统一的「可见坐标 → 页面坐标」变换

阅读器显示页面时，把页面内容顺时针旋转 `/Rotate`（r ∈ {0, 90, 180, 270}）。所有定位在**可见坐标系**里计算（原点左下、x 右、y 上、尺寸为可见宽高 `vw×vh`，r 为 90/270 时 `vw = cropH, vh = cropW`），再映射到页面坐标。

以 CropBox 左下角 `(x0, y0)`、宽高 `(w, h)` 为准，放置一个在可见坐标中左下角为 `(u, v)` 的对象，pdf-lib `drawImage` / `drawText` 参数为（`rotate` 为逆时针角度）：

| r | 页面坐标 x | 页面坐标 y | rotate |
|---|---|---|---|
| 0 | `x0 + u` | `y0 + v` | 0 |
| 90 | `x0 + w − v` | `y0 + u` | 90 |
| 180 | `x0 + w − u` | `y0 + h − v` | 180 |
| 270 | `x0 + v` | `y0 + h − u` | 270 |

整页水印层即 `(u, v) = (0, 0)`、尺寸 `vw×vh`。该变换是纯函数（`lib/visible-space.ts`），逐个 r 单测。

### 4. 抽取 `packages/watermark-core`

从 `plugins/image-watermark/src` 移动（`git mv`，保留历史，**文件名不变**）：

| 原路径 | 新路径 |
|---|---|
| `lib/{watermark-settings,layout,tile,text-layer,mark-cell,render,presets}.ts` + tests | `packages/watermark-core/src/lib/` 同名 |
| `WatermarkControls.tsx` + test、`controls/*` | `packages/watermark-core/src/controls/` |
| 控件相关 CSS（`.watermark-controls` 及其内部类，另复制 `.ghost-button` `.text-button`） | `src/controls/controls.css`，以 `@scope (.watermark-controls)` 限定，主题变量带回退值 |

包导出（入口文件放在包根，与 `image-core` 的 `io.ts` 同一习惯）：

```json
"exports": {
  "./render": "./render.ts",               // 设置、布局、绘制、预设 —— 无 React，Worker 可用
  "./controls": "./controls.ts",           // WatermarkControls（React）
  "./controls.css": "./src/controls/controls.css"
}
```

**Worker 只能 import `@repo/watermark-core/render`**（与 image-core `/io` 相同的理由：根 barrel 会带入 React，dev 模式 React Refresh 前导在 Worker 里访问 `window` 崩溃）。不提供根导出，避免误用。

`WatermarkControls` 新增可选 prop `allowFreePlacement`（默认 `true`，image-watermark 行为不变），PDF 传 `false`。

image-watermark 的行为、测试数量、文件名输出必须保持不变；该插件仅改 import 路径。

## Architecture（pdf-toolkit 新增）

```
src/
  stamp-exports.ts            两个模式的导出流程（校验 → Worker → 下载）
  modes/
    StampPanel.tsx            两个面板的入口，外壳 React.lazy 按需加载
    WatermarkMode.tsx         参数面板 + 预览
    PageNumberMode.tsx        参数面板 + 预览
  components/
    StampPreview.tsx          缩略图 + 叠加画布（两模式共用）
    ModeTabs.tsx              模式 tab（为控制外壳行数从外壳拆出）
  lib/
    watermark-options.ts      free → 居中锚点、水印校验、水印层像素尺寸（纯函数）
    page-guard.ts             Worker 端页码选择校验
    visible-space.ts          决策 3 的变换 + 可见尺寸（纯函数）
    page-number-options.ts    参数类型、默认值、校验、编号与模板格式化（纯函数）
    page-number-layout.ts     给定文本尺寸与位置，求可见坐标下的放置点（纯函数）
    stamp-watermark.ts        pdf-lib：给定每种可见尺寸的 PNG，按页嵌入绘制
    stamp-page-numbers.ts     pdf-lib：矢量绘制；不可编码时调用注入的栅格化函数
    raster.ts                 OffscreenCanvas 栅格化（水印层、页码文本）；仅 Worker / 浏览器
  hooks/
    use-stamp-options.ts      水印参数 / 预设 / Logo（主线程 ImageBitmap 供预览）与页码参数
```

`stamp-*.ts` 不直接依赖 `OffscreenCanvas`：栅格化函数以参数注入，测试里注入一个返回固定 1×1 PNG 的假函数，从而在 happy-dom 下用真实 pdf-lib 测试放置、复用与旋转。

### Worker 协议

```ts
export type WatermarkPayload = {
  fileBytes: ArrayBuffer;
  pages: number[];                         // 1-indexed，升序去重
  settings: WatermarkSettings;
  logo: { bytes: ArrayBuffer; type: string } | null;
};
export type WatermarkResult = { bytes: Uint8Array };

export type PageNumberPayload = {
  fileBytes: ArrayBuffer;
  pages: number[];
  options: PageNumberOptions;
};
export type PageNumberResult = { bytes: Uint8Array };
```

## Error Handling

| 情况 | 文案 |
|---|---|
| 文字水印内容为空 | `请输入水印文字`（沿用 013 校验） |
| Logo 模式未选择图片 | `请先上传水印 Logo 图片。`（沿用 013 文案） |
| Logo 解码失败 | `无法读取 Logo 图片，请换一张 PNG 或 JPEG。` |
| 浏览器无 `OffscreenCanvas` | `当前浏览器不支持离屏画布，无法添加水印。` |
| 页码模板非法 | 见 FR-013 |
| 页码范围非法 | `parsePageRange` 的文案 |

## Testing Strategy

- `watermark-core`：随文件移动的全部 013 测试原样通过；新增 `allowFreePlacement={false}` 时不渲染自由位置选项的组件测试。
- `visible-space.test.ts`：四个旋转角下，可见坐标四个角点映射到页面坐标后，再按 `/Rotate` 顺时针旋转回显示坐标，应回到原位（性质测试，外加 CropBox 非零原点）。
- `page-number-options.test.ts`：默认值；模板校验两条错误；编号与 `{total}`（含起始编号 0、单页、跳号）；多次出现 `{n}` 全部替换。
- `page-number-layout.test.ts`：六个位置 × 边距，放置点落在可见区域内且与对应边距离为边距值。
- `stamp-watermark.test.ts`（真实 pdf-lib，注入假栅格化）：只处理选中页；两种页面尺寸 → 栅格化函数被调用 2 次、PDF 中嵌入 2 个图像对象；输出可被 `PDFDocument.load` 读回、页数不变；越界页码报错。
- `stamp-page-numbers.test.ts`：ASCII 模板走矢量路径（栅格化函数 0 次调用）、含中文模板走栅格路径（每页 1 次）；编号文本按 FR-012；越界报错。
- 组件测试：`PageNumberMode` 模板非法时导出按钮禁用并显示文案；`WatermarkMode` 不出现自由位置选项。
- 外壳护栏：tab 列表更新为 7 个。
- 浏览器验证（`browser-verification.md`）：中文水印 / Logo 平铺 / 带 `/Rotate 90` 的页面导出后用 pdf.js 渲染截图确认位置与方向；100 页体积增量；页码矢量路径可在导出 PDF 中选中文字；中文页码栅格路径清晰。

## Success Criteria

- [ ] `bun run test` 全绿；`tsc --build` 通过；eslint 无新增问题
- [ ] image-watermark 行为不变：其全部测试随移动后仍通过，浏览器中导出一张带水印的图片正常
- [ ] PDF 水印与页码按阅读方向正确落位（含 `/Rotate 90`）
- [ ] 100 页 A4 文字水印体积增量 < 200 KB
- [ ] 运行期零外部请求

## Open Questions

- **OQ-001**：`OffscreenCanvas.convertToBlob({ type: "image/png" })` 在 Safari Worker 中的可用性（Safari 16.4+ 应支持），需实机确认。
- **OQ-002**：含透明度的 PNG 叠加在部分打印驱动上是否出现白底块。若出现，考虑改用 `/SMask` 以外的方案——本切片仅记录。
