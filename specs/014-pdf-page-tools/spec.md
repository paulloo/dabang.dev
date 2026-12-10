# Feature Specification: PDF 页面编辑与缩略图（pdf-toolkit 第二切片）

**Feature Branch**: `014-pdf-page-tools`
**Created**: 2026-09-17
**Status**: Shipped
**Depends on**: `008-pdf-toolkit`（已上线：合并 / 拆分 / 重排 / 转图片）
**Input**: 以 Stirling-PDF 的功能清单为路线图，把高频 PDF 能力以「纯浏览器、`network: false`」的方式补进 Studio。本切片是路线图第 1 步：**页面缩略图 + 可视化页面编辑（旋转 / 删除 / 插入空白页 / 拖拽排序）**。

> 给实现者：本文件自包含。开工前只需再读 `plugins/pdf-toolkit/src/` 现有代码（约 1500 行）与 `specs/008-pdf-toolkit/spec.md`。
> 测试命令是 **`bun run test`**，不是 `bun test`（后者会绕过 vitest 的 happy-dom 环境并报假失败）。

## 背景

008 刻意不渲染页面内容，页面只用页码表达；后来「转图片」模式引入了 pdf.js 渲染管线（`lib/render-pages.ts`），渲染能力已经在仓库里了。

现状的两个痛点：

1. **页码网格看不到内容。** 「删掉扫描件里的空白页」「把第 3 页挪到最前」这类操作，用户必须先在别的阅读器里记下页码再回来输入。
2. **缺少最基础的页面操作。** 旋转、插入空白页在 008 Non-Goals 里，而它们是 Stirling-PDF 使用量最高的一组功能，且只需要 pdf-lib 就能完成。

## 目标

- 一条**可复用的缩略图管线**：懒加载、按视口优先、可取消、有内存上限。拆分 / 重排 / 转图片 / 新页面编辑四个模式的页面网格都换成缩略图。
- 新增 **「页面编辑」模式**：在缩略图网格上直接旋转、删除、插入空白页、调整顺序，支持撤销，一次导出。
- 顺带把 632 行的 `PdfToolkitPlugin.tsx` 按模式拆开，为后续切片（水印 / 页码 / 压缩 / 加密）腾出结构。

## Non-Goals（本切片不做）

- 任意角度旋转、裁剪、缩放页面尺寸（后续切片）。
- 复制页面、跨文件的页面编辑（先合并再编辑即可）。
- 网格虚拟滚动。懒渲染已解决主要成本；超大文档见 OQ-002。
- 书签 / 大纲 / 表单保留——沿用 008 的已知取舍与 UI 提示。
- 删除现有「重排 / 删除」模式。它的范围表达式对几百页文档仍是更快的输入方式，保留不动。
- 修改 `packages/plugin-sdk` 的 schema。

## User Scenarios

- **US-1 扫描件整理**：50 页扫描件里第 7、19 页横着扫、第 44 页是空白。用户在缩略图里一眼找到，点两次「右转」、点一次「删除」，导出。
- **US-2 补分隔页**：合同正文与附件之间需要一张空白页用于双面打印。用户在第 12 页卡片上点「在后面插入空白页」，空白页尺寸与第 12 页一致。
- **US-3 按内容挑页**：在「拆分 / 提取」模式下，用户看着缩略图点选要提取的页，而不是靠记页码。
- **US-4 反悔**：误删了一页，点「撤销」（或 Ctrl/⌘+Z）恢复。

## Functional Requirements

### 缩略图

- **FR-001** 所有页面网格（拆分、重排、转图片、页面编辑）以缩略图卡片呈现，页码仍显示在卡片上。
- **FR-002** 缩略图**懒渲染**：卡片进入视口（`IntersectionObserver`，`rootMargin` 约一屏高度）才入队；离开视口且尚未开始渲染的任务降级或出队。
- **FR-003** 渲染串行（并发 1），每页之间让出事件循环；优先渲染视口内的页。
- **FR-004** 切换当前文件或移除文件时，未完成的任务立即取消，该文件的缩略图 URL 全部 `revokeObjectURL`，其 `PDFDocumentProxy` 被 `destroy()`。
- **FR-005** 渲染失败的单页显示占位 +「预览失败」，不影响其他页，也不阻止导出。
- **FR-006** 缩略图渲染中不阻塞交互：网格在缩略图出现前就可点选（显示骨架占位 + 页码）。

### 页面编辑模式

- **FR-010** 新 tab「页面编辑」，作用于单份当前文件（与拆分 / 重排相同的单选规则）。
- **FR-011** 每张卡片提供：**左转 90°**、**右转 90°**、**删除**、**在后面插入空白页**、**前移**、**后移**。全部是真实 `<button>`，键盘可达，带 `aria-label`（如「将第 3 页右转 90 度」）。
- **FR-012** 拖拽排序作为增强（原生 HTML5 DnD，**不引入新依赖**）；前移 / 后移按钮是可访问性的基准路径。
- **FR-013** 网格顶部提供：**撤销**、**重做**、**全部右转 90°**、**重置**。Ctrl/⌘+Z 撤销，Ctrl/⌘+Shift+Z 重做（焦点在文本输入框内时不拦截）。
- **FR-014** 旋转的预览：缩略图不重新渲染，对 `<img>` 施加 CSS `rotate()`，卡片容器随之交换宽高比。
- **FR-015** 空白页卡片显示为带「空白页」字样的白色卡片，可旋转、删除、移动，与普通页同等对待。
- **FR-016** 导出前校验：结果至少一页，否则报错 `至少要保留一页`。
- **FR-017** 导出文件名 `{原名}-已编辑.pdf`。
- **FR-018** 当前文件切换时编辑历史清空；若有未导出的编辑，先 `confirm("切换文件会丢弃当前的页面编辑，继续吗？")`。移除当前文件同理，文案为 `移除该文件会丢弃当前的页面编辑，继续吗？`；移除非当前文件不确认。

### 非功能需求

- **PERF-001** 打开 200 页 / 20MB 的文档后，首屏缩略图在 2 秒内开始出现（中端笔记本，Chrome）。
- **PERF-002** 缩略图内存上限：单文件缩略图按 **长边 240 CSS px × `devicePixelRatio`（上限 2）** 渲染，编码为 WebP（不支持时回退 JPEG，质量 0.7）。1000 页文档的缩略图总量应在数十 MB 以内。
- **PERF-003** 渲染缩略图期间，滚动与按钮点击不出现 >200ms 的长任务。
- **PERF-004** 页面编辑的每次操作是纯状态变更，不触发 PDF 解析；只有导出时才进入 Worker。
- **PERF-005** pdf.js 仍然按需 `import()`：进入需要缩略图的模式且有可用文件时才加载。

## 关键技术决策

### 1. 缩略图在主线程渲染，与 `render-pages.ts` 保持一致

`lib/render-pages.ts` 文件头已记录原因：pdf.js v6 在无 DOM 环境下滤镜会静默失效，只有「主线程渲染 + pdf.js 自带 worker 解析」是完整保真的组合。缩略图沿用同一组合，**不要**尝试搬进 OffscreenCanvas / 自建 Worker。

卡顿风险由三点控制：缩略图尺寸小；串行渲染；每页之间 `setTimeout(0)` 让出。

### 2. 渲染器与调度器分离

```
lib/thumbnail-queue.ts     纯调度逻辑：优先级、去重、取消。无 DOM、无 pdf.js → 可单测
lib/thumbnail-renderer.ts  pdf.js 适配：打开文档、渲染单页为 Blob。薄，靠浏览器验证
hooks/use-page-thumbnails.ts  把两者接到 React：返回 { thumbnails: Map<page, ThumbnailState>, unavailable, observe }
```

与现有 `render-pages.ts` 的关系：两者共享 `PDFJS_ASSETS`、错误归一 (`toRenderError`) 与 canvas 编码逻辑（`encodeCanvas`）。把这几段**提取**到 `lib/pdfjs-shared.ts`，两边都 import，不要复制。`render-pages.ts` 的行为不得改变（其测试 / 手工验证要继续通过）。

与 `render-pages.ts` 的一处刻意不同：导出渲染每次 `getDocument` 后 `destroy()`；缩略图需要对同一文件反复取页，所以 **每个活动文件保持一个 `PDFDocumentProxy`**，文件切换或组件卸载时销毁。

### 3. 页面编辑 = 不可变的操作序列，导出时一次应用

```ts
// protocol.ts
export type Quarter = 0 | 90 | 180 | 270;

// lib/page-edits.ts

export type EditedPage =
  | { id: string; kind: "source"; sourcePage: number; rotationDelta: Quarter } // sourcePage 1-indexed
  | { id: string; kind: "blank"; sizeFrom: number; rotationDelta: Quarter };  // 尺寸取自哪一页原稿（1-indexed）

export type EditState = {
  pageCount: number;                          // 原文档页数，供 reset / isDirty 使用
  pages: readonly EditedPage[];
  past: readonly (readonly EditedPage[])[];   // 撤销栈，上限 50
  future: readonly (readonly EditedPage[])[]; // 重做栈
};

export type EditAction =
  | { type: "rotate"; id: string; delta: 90 | -90 }
  | { type: "rotateAll"; delta: 90 | -90 }
  | { type: "remove"; id: string }
  | { type: "insertBlankAfter"; id: string; newId: string } // 新 id 由调用方生成，reducer 保持纯函数
  | { type: "move"; id: string; toIndex: number }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "reset" };

export function createEditState(pageCount: number): EditState; // 初始页 id 为确定性的 p1…pN
export function editReducer(state: EditState, action: EditAction): EditState;
export function isDirty(state: EditState): boolean;          // 与初始序列是否不同
export function toOrganizeOps(pages: readonly EditedPage[]): OrganizeOp[]; // 去掉 id，交给 worker
```

规则：

- reducer **纯函数、不可变**，任何动作都返回新对象；无效动作（未知 id、越界 index）返回**原 state 引用**，且不入撤销栈。
- `rotationDelta` 归一到 `0|90|180|270`：`(delta + 360) % 360`。
- `insertBlankAfter` 的 `sizeFrom`：若目标是 source 页，取其 `sourcePage`；若目标本身是空白页，继承它的 `sizeFrom`。
- `move` 的 `toIndex` 按「移除后插入」语义计算，钳制到 `[0, length-1]`。
- 允许把页删到只剩 0 页（撤销得回来），但导出校验拦截（FR-016）。
- 初始页 id 固定为 `p1…pN`（可预测，便于测试与 reset）；空白页 id 由 UI 在派发动作时生成并随 `newId` 传入，已存在的 `newId` 视为无效动作。

### 4. 旋转必须叠加在原有 `/Rotate` 之上

扫描件经常本身就带 `/Rotate 90`。导出时：

```ts
const base = normalizeQuarter(page.getRotation().angle); // 原值可能是 -90、450 等非规范值
page.setRotation(degrees((base + op.rotationDelta) % 360));
```

**不要**直接 `setRotation(degrees(op.rotationDelta))`——那会把原本正向显示的横版扫描件转歪。这是本切片最容易写错的一点，有专门测试（见测试策略）。

缩略图侧同理：pdf.js `getViewport({ scale })` 默认已应用页面自身 `/Rotate`（已核对 pdfjs-dist 6.x 源码：`rotation = this.rotate`），所以 CSS 只需再转 `rotationDelta`。

### 5. 空白页尺寸

空白页尺寸取 `sizeFrom` 页的 **CropBox**（pdf-lib `getCropBox()`，缺省回退 MediaBox），并**考虑该页原有旋转**：原页 `/Rotate` 为 90 或 270 时交换宽高，使空白页的视觉朝向与参考页一致。空白页自身 `/Rotate` 为 `rotationDelta`。

### 6. Worker 协议扩展

```ts
// protocol.ts 新增
export type OrganizeOp =
  | { kind: "source"; sourcePage: number; rotationDelta: Quarter }
  | { kind: "blank"; sizeFrom: number; rotationDelta: Quarter };

export type OrganizePayload = { fileBytes: ArrayBuffer; ops: OrganizeOp[] };
export type OrganizeResult = { bytes: Uint8Array };
```

`worker.ts` 增加 `"organize"` 分支，调用 `lib/organize.ts` 的 `organizePdf(bytes, ops)`。沿用 008 的约束：**主线程只持有 `File`，每次导出现调 `file.arrayBuffer()`**，因为 transfer 会 detach buffer。

`organizePdf` 实现要点：一次 `copyPages(source, 去重后的 sourcePage-1 列表)`，同一源页被多次引用时（本切片 UI 不会产生，但 lib 要防御）为每次引用单独 copy；按 ops 顺序 `addPage`；越界页码抛 `第 {n} 页超出范围（共 {pageCount} 页）`；空 ops 抛 `至少要保留一页`。

### 7. 拆分 `PdfToolkitPlugin.tsx`

当前 632 行，加上本切片会超过仓库 800 行硬上限。先做**纯重构提交**（行为不变、现有测试全绿），再加功能：

```
src/
  PdfToolkitPlugin.tsx          外壳：共享 state、tabs、导出编排（≤ 300 行）
  download.ts                   download() / errorMessage()
  exports.ts                    各模式导出流程
  modes/
    mode.ts                     Mode 类型与文案
    RangeSelection.tsx          拆分 / 重排 / 转图片共用：范围输入 + 分组 + 网格
    ImageOptions.tsx            转图片参数
    OrganizeMode.tsx            新
  components/
    ImportZone.tsx              拖放区 + file input
    FileList.tsx
    PageGrid.tsx                选择型缩略图网格（拆分 / 重排 / 转图片）
    PageThumb.tsx               单个缩略图框：骨架 / 图片 / 失败 / 空白 + 旋转
    OrganizeCard.tsx            页面编辑卡片
  hooks/
    use-pdf-files.ts            导入、探测、选择、排序、移除
    use-page-thumbnails.ts      新：持有 PDFDocumentProxy、观察视口、驱动队列、管理 blob URL
    use-page-edits.ts           新：按当前文件 id 保存编辑 state
  lib/
    selection.ts                范围输入 ↔ 选中页（纯函数）+ test
    page-edits.ts               新 + test
    edit-announcements.ts       新 + test（aria-live 文案）
    organize.ts                 新 + test
    thumbnail-queue.ts          新 + test
    thumbnail-size.ts           新 + test
    thumbnail-renderer.ts       新
    pdfjs-shared.ts             从 render-pages.ts 提取
    （其余既有文件保持）
```

拆分粒度按「范围选择型模式共用一个组件」而非「每模式一个文件」：拆分 / 重排 / 转图片的选择区结构完全相同，仅分组开关与序号徽标不同。

`lib/` 的边界不变：无 React、无 `File`（`pdf-batch.ts` 例外）。`thumbnail-renderer.ts` 与 `render-pages.ts` 是仅有的两个依赖 DOM canvas 的 lib 文件，文件头注明。

## Thumbnail Queue 规格（`lib/thumbnail-queue.ts`）

```ts
export type ThumbnailPriority = "visible" | "nearby";

export interface ThumbnailQueue {
  request(page: number, priority: ThumbnailPriority): void; // 已完成 / 正在渲染则忽略；已在队列中则更新优先级
  demote(page: number): void;                // 离开视口：visible → nearby；未开始的 nearby 出队
  cancelAll(): void;                         // 文件切换 / 卸载
  readonly running: number | null;           // 当前正在渲染的页
}

export function createThumbnailQueue<T>(options: {
  render: (page: number, signal: AbortSignal) => Promise<T>; // 实际使用中 T = { blob, width, height }
  onDone: (page: number, result: T) => void;
  onError: (page: number, error: unknown) => void;
  yieldBetween?: () => Promise<void>;        // 默认 setTimeout(0)；测试注入立即 resolve
}): ThumbnailQueue;
```

- 并发恒为 1；取下一项时 `visible` 优先于 `nearby`，同级按页码升序。
- `cancelAll` 中止正在进行的渲染（`AbortSignal`），`onDone` / `onError` 在取消后**不得**再被调用。
- 已完成的页再次 `request` 不触发渲染（结果缓存由 hook 持有，queue 只记完成集合）。
- 渲染器内对 `signal.aborted` 的检查点：`getPage` 之后、`render` 之后、编码之后；pdf.js 的 `RenderTask` 有 `cancel()`，abort 时调用。

## UI 细节

- 卡片默认宽 132px（移动端 2 列，桌面自适应 `repeat(auto-fill, minmax(132px, 1fr))`），缩略图 `object-fit: contain`，骨架占位统一用 A4 竖版比例（1:1.414），缩略图完成后切换为真实宽高比。不为骨架预先逐页 `getPage` 取尺寸——千页文档意味着千次 worker 往返。
- 页面编辑模式下卡片操作区默认只显示 旋转 / 删除 两个主按钮，其余收进卡片的「更多」菜单（`<details>` 即可，无新依赖）；键盘聚焦卡片时操作区可见。
- 在编辑模式里，卡片右上角的小字显示**原页码**（空白页显示「空白」），卡片下方显示**新位置**序号，二者不同时高亮新位置。
- 被删除的页不留占位，直接从网格消失；顶部状态条显示「共 N 页（原 M 页）· 已旋转 X 页 · 已删除 Y 页」。
- 无障碍：操作后用 `aria-live="polite"` 区域播报结果（「第 3 页已右转，现为 90 度」「已删除第 7 页，可撤销」）。**继承 008 的教训**：卡片容器不要加 `role="button"`，否则内部按钮会被辅助技术剪掉。
- 文案全中文；`manifest.json` 的 `description` 更新为：`在浏览器内合并、拆分、重排、旋转、删除 PDF 页面并预览缩略图，或按指定 DPI 转成图片，文件不出设备，支持多份导出为 ZIP。`

## Error Handling

| 层 | 情况 | 行为 / 文案 |
|---|---|---|
| 缩略图 | 单页渲染失败 | 卡片显示「预览失败」，其余照常，导出不受影响 |
| 缩略图 | 文档在 pdf.js 打开失败（pdf-lib 探测却成功） | 网格回退为纯页码卡片，顶部提示 `无法生成预览，仍可按页码操作。` |
| 编辑 | 导出时 0 页 | `至少要保留一页` |
| Worker | 越界 / 解析失败 / 加密 | 沿用 `pdf-load.ts` 的三条归一文案 |
| 切换文件 | 有未导出编辑 | `confirm` 确认，取消则不切换 |

## Testing Strategy

框架 Vitest + happy-dom，与现有插件一致。覆盖率目标 80%+（`lib/` 新文件应接近 100%）。

### `page-edits.test.ts`（重点）

- `createEditState(3)` → 3 个 source 页，`rotationDelta` 全 0，`isDirty` 为 false
- rotate +90 四次回到 0；rotate -90 一次得 270
- rotate 未知 id → 返回**同一引用**，撤销栈长度不变
- remove 后 undo 恢复原序列；undo 后 redo 再次删除；新动作清空 future
- insertBlankAfter(source 第 2 页) → 空白页 `sizeFrom = 2`；在空白页后再插入 → 继承同一 `sizeFrom`
- move 到 0、到末尾、`toIndex` 越界被钳制
- rotateAll 作为**一个**撤销单位
- 撤销栈上限 50：连续 60 次动作后只能撤销 50 次
- 不可变性：动作前对 state 做 `structuredClone` 快照，动作后原 state 与快照 `toEqual`
- `insertBlankAfter` 的 `newId` 与已有 id 冲突 → 返回同一引用
- `toOrganizeOps` 去掉 id，保持顺序
- reset 回到初始序列且可被撤销

### `organize.test.ts`

测试内用 `pdf-test-helper.ts` 现造 PDF（按宽度区分页面，已有 `makePdf` / `widths` 可复用，必要时扩展出读取旋转角的 helper）。

- 顺序：`[3,1,2]` → 宽度序列对应
- 删除：5 页中只保留 `[1,5]` → 2 页
- 旋转叠加：**源页已设 `/Rotate 90`，delta 90 → 输出 180**（关键回归测试）
- 旋转归一：源页 `/Rotate -90`，delta 90 → 0
- 空白页尺寸：参考页 300×100 → 空白页 300×100；参考页 300×100 且 `/Rotate 90` → 空白页 100×300
- 同一 `sourcePage` 出现两次 → 两页独立（修改一页旋转不影响另一页）
- 空 ops → `至少要保留一页`；越界 → `第 9 页超出范围（共 5 页）`

### `thumbnail-queue.test.ts`

用假 `render`（可控 resolve 的 deferred）+ 立即 resolve 的 `yieldBetween`：

- 并发恒为 1
- visible 先于 nearby；同级按页码
- 重复 request 不重复渲染；request 已完成页不渲染
- demote：未开始的 nearby 出队；visible 降为 nearby 后排到其他 visible 之后
- cancelAll：进行中的 signal 被 abort，之后 resolve 也不调用 `onDone`
- render reject → `onError`，队列继续处理下一项

### 组件测试（happy-dom）

- `OrganizeMode.test.tsx`：mock `use-page-thumbnails`（返回空 Map），渲染 3 页；点击「将第 2 页右转 90 度」后该卡片 `<img>`/占位带 `rotate(90deg)` 样式；点击删除后卡片数为 2；点击撤销恢复为 3；Ctrl+Z 在文本输入框聚焦时不触发撤销。
- `PdfToolkitPlugin.test.tsx`（重构护栏，**先于拆分编写**）：四个既有 tab 可切换、导入非 PDF 显示「已跳过」、merge 少于 2 份时报错。重构前后都必须通过。

### 浏览器验证（`specs/014-pdf-page-tools/browser-verification.md`，实现完成后补写）

参照 `specs/013-image-watermark/browser-verification.md` 格式，至少覆盖：

- 200 页文档：首屏缩略图出现时间、滚动时 Performance 面板无 >200ms 长任务
- 带 `/Rotate 90` 的扫描件：缩略图朝向正确；右转后导出，系统阅读器中朝向与预览一致
- 插入空白页后导出，空白页尺寸与参考页一致
- 切换文件后内存（DevTools Memory）回落，旧文件缩略图 blob URL 已释放
- Network 面板全程零外部请求（pdf.js 静态资源来自同源 `/_studio/pdfjs/`）
- 键盘完成一次「旋转 → 删除 → 撤销 → 导出」全流程

## 实施顺序（建议的提交切分）

逐步可执行的任务、完整代码与测试见同目录 `plan.md`。

1. `test:` 为 `PdfToolkitPlugin` 补组件级护栏测试
2. `refactor:` 按 §7 拆出 modes / components / FileList，行为不变
3. `refactor:` 从 `render-pages.ts` 提取 `pdfjs-shared.ts`
4. `feat:` `thumbnail-queue.ts` + 测试
5. `feat:` `thumbnail-size.ts` + `thumbnail-renderer.ts` + `use-page-thumbnails` + `PageThumb`，接入 `PageGrid`（四个既有模式获得缩略图）
6. `feat:` `page-edits.ts` + 测试
7. `feat:` `organize.ts` + worker 分支 + 测试
8. `feat:` `OrganizeMode.tsx` + 组件测试 + manifest 描述
9. `docs:` 浏览器验证记录

每一步结束 `bun run test` 与 `bun --filter @repo/plugin-pdf-toolkit typecheck` 通过，`bun studio:build` 通过（含 `check-dist-assets`）。

## Success Criteria

- [ ] `bun run test` 全绿；`plugins/pdf-toolkit` 覆盖率 ≥ 80%
- [ ] `bun --filter @repo/plugin-pdf-toolkit typecheck` 与 `bun studio:build` 通过
- [ ] 所有 `.tsx` / `.ts` 文件 ≤ 400 行，`PdfToolkitPlugin.tsx` ≤ 300 行
- [ ] 四个既有模式行为不变，页面网格显示缩略图
- [ ] 页面编辑模式可完成 旋转 / 删除 / 插入空白页 / 排序 / 撤销 / 重做，导出结果在系统 PDF 阅读器中与预览一致
- [ ] 带原生 `/Rotate` 的页旋转后朝向正确（关键回归）
- [ ] 浏览器验证文档完成，PERF-001 / PERF-003 实测数据记录在内
- [ ] 运行期零网络请求（同源静态资源除外）

## Open Questions（实现时验证并在浏览器验证文档里记录结论）

- **OQ-001**：WebP 缩略图的 `canvas.toBlob` 在 Safari 上的支持情况。若 Safari 回落为 PNG，缩略图体积会显著增大，需要切到 JPEG。`pdfjs-shared.ts` 的编码回退逻辑应能覆盖，实测确认。
- **OQ-002**：超过 1000 页的文档，一次性渲染 1000 个卡片 DOM 是否造成明显卡顿？若首屏交互延迟 >1s，下一切片引入网格虚拟化；本切片只记录数据。
- **OQ-003**：同一 `PDFDocumentProxy` 长时间持有，pdf.js 内部页缓存是否持续增长？每页渲染后调用 `page.cleanup()`（与 `render-pages.ts` 一致），实测 200 页滚动到底后的内存曲线。
- **OQ-004**：拖拽排序在触屏设备上原生 DnD 不可用。本切片接受「触屏只用前移 / 后移按钮」，若验证中体验过差，记录下来作为后续切片需求。

## 路线图上下文（非本切片范围，供实现者理解边界）

| 步骤 | 内容 | 依赖 |
|---|---|---|
| **1（本切片）** | 缩略图 + 页面编辑 | pdf-lib、pdf.js（已有） |
| 2 | 文字 / 图片水印、页码、签名图片 | 复用 013 的水印参数模型 |
| 3 | PDF 元数据查看与清除 | 与 image-privacy 形成系列 |
| 4 | 无损压缩、密码加解密、修复 | qpdf-wasm（Apache-2.0） |
| 5 | OCR | tesseract.js，语言包走 model-core 可选下载 |

明确不做：Office ↔ PDF（需 LibreOffice，体积不可接受）、PDF/A 与基于 MuPDF 的功能（Ghostscript-wasm / mupdf.js 为 AGPL，许可风险）。
