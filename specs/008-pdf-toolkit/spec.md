# Feature Specification: PDF Toolkit（合并 / 拆分 / 重排）

**Feature Branch**: `008-pdf-toolkit`
**Created**: 2026-08-01
**Status**: Shipped
**Input**: Dabang Local Studio 目前只有图像与视频两类插件。本切片开出 **Documents** 类目的第一个工具，用纯 JS 的 pdf-lib 完成 PDF 结构操作，全程本地、无网络权限。

## Overview

一个插件，三种模式：**合并**多份 PDF、按页码范围**拆分/提取**、**重排/删除**页面。所有解析与写入在 Web Worker 内由 pdf-lib 完成，文件不出设备。

v1 不渲染页面内容——不引入 pdf.js。页面用**页码**表达（范围表达式 + 可点选的页码网格），而不是缩略图。

## Goals

- 打通 PDF 处理链路：一份可复用的加载 / 错误 / 导出模式，供后续 PDF 插件（PDF→Markdown、压缩、元数据清除）沿用。
- 三种最高频的结构操作一次做完，且每种都能批量导出（拆分多份走 ZIP）。
- 全程离线可用，`network: false`，与 image-privacy 同等隐私承诺。

## Non-Goals（本切片不做）

- **页面缩略图预览**。需要 pdf.js 渲染管线，是独立切片。
- PDF 压缩 / 重编码内嵌图片。
- PDF → 图片 / Markdown / 文本提取。
- 元数据与隐私清除（后续切片，与 image-privacy 形成系列）。
- 加密 PDF 的解密或权限绕过。见「加密 PDF」一节。
- 表单域、注释、书签、大纲的保留保证。pdf-lib `copyPages` 复制的是页面对象；文档级结构（书签/大纲）**会丢失**，这是已知取舍，需在 UI 上明示。
- 页面旋转、插入空白页、水印。

## User Scenarios

### US-1：合同合并
用户手上有 `封面.pdf`、`正文.pdf`、`附件.pdf`，拖入后调整顺序，一键导出 `合并结果.pdf`。

### US-2：从长报告里抽章节
一份 120 页的报告，用户输入 `1,5-12,30-45`，选「合并为一份」，得到一个 24 页的 PDF。

### US-3：把合同拆成多份交付
同一份文件输入 `1-3,4-8,9-20`，切到「每个范围一份」，得到 ZIP，内含三个独立 PDF。

### US-4：删掉扫描件里的空白页
50 页扫描件，第 7、19、44 页是空白。用户在页码网格里点掉这三页，输入框自动变成 `1-6,8-18,20-43,45-50`，导出重排结果。

### US-5：调整装订顺序
用户输入 `3,1,2`，把三页重排成新顺序导出。

## Functional Requirements

### 页码范围表达式（`lib/page-range.ts`）

这是本切片的核心纯函数模块，两种模式共用。

**语法**

| 形式 | 含义 | 例 |
|---|---|---|
| `N` | 单页 | `5` |
| `A-B` | 闭区间，含首尾 | `1-3` → 1,2,3 |
| `A-` | 从 A 到末页 | `8-` |

- 分隔符：半角 `,` 与全角 `，` 都接受。
- 空白字符全部忽略（`1 - 3 , 5` 合法）。
- 页码 **1-indexed**。

**校验规则**（全部返回中文错误，不抛异常）

| 情况 | 错误文案 |
|---|---|
| 空输入 | `请输入页码范围` |
| 非数字字符 | `无法识别的页码：{token}` |
| 页码为 0 或负数 | `页码必须从 1 开始` |
| 页码超过总页数 | `第 {n} 页超出范围（共 {pageCount} 页）` |
| `A-B` 且 A > B | `范围 {A}-{B} 的起始页大于结束页` |

**导出签名**

```ts
export type PageRangeToken = { raw: string; start: number; end: number };

export type PageRangeParse =
  | { ok: true; tokens: PageRangeToken[]; pages: number[] }  // pages 按书写顺序展开，不去重
  | { ok: false; error: string };

export function parsePageRange(input: string, pageCount: number): PageRangeParse;

/** 拆分用：整体升序去重，同时保留按 token 的分组（组内也升序去重）。 */
export function toSplitSelection(
  parse: Extract<PageRangeParse, { ok: true }>,
): { merged: number[]; groups: number[][] };

/** 重排用：保留书写顺序；重复页码视为错误。 */
export function toReorderSequence(
  parse: Extract<PageRangeParse, { ok: true }>,
): { ok: true; order: number[] } | { ok: false; error: string };
// 重复时：`页码 {n} 重复出现`

/**
 * 页码序列 → 紧凑表达式，用于网格点选后反写输入框。
 * 按给定顺序压缩「连续升序段」，**不排序、不去重**——否则重排模式会被破坏：
 * [3,1,2] 若按集合压缩成 "1-3"，页序就丢了。正确结果是 "3,1-2"。
 * 拆分模式传入已升序去重的数组，重排模式传入书写顺序数组，两者共用此函数。
 */
export function formatPageRange(pages: readonly number[]): string;
```

`toSplitSelection` 允许 token 之间重叠（`1-5,3-8` 产出两个各自独立的文件），因为「每范围一份」下重叠是合理诉求。

### 模式一：合并

- 导入 N 份 PDF（N ≥ 2 才能导出），列表展示文件名、页数、大小。
- 顺序调整：**上移 / 下移按钮**为准（可键盘操作），拖拽为增强。
- 可单独移除某份。
- 探测失败的文件标红并**自动排除**在合并之外，不阻塞其余文件。
- 输出单份 `合并结果.pdf`。

### 模式二：拆分 / 提取

- 作用于**单份**已选中的文件（导入多份时，列表内单选一份作为当前操作对象）。
- 范围输入框 + 页码网格双向同步：
  - 输入框合法时，网格高亮对应页；
  - 点击网格中的页码切换选中状态，并用 `formatPageRange` 反写输入框。
- 分组开关（默认「合并为一份」）：

| 开关 | 输出 |
|---|---|
| 合并为一份 | 单个 PDF，页序按 `merged`（升序去重） |
| 每个范围一份 | 每个 token 一个 PDF，打包为 ZIP |

- 命名：
  - 合并为一份 → `{原名}-页面.pdf`
  - 每范围一份 → ZIP 名 `{原名}-拆分.zip`，内含 `{原名}-{label}.pdf`。`label` 由 `formatPageRange(group)` 生成（如 `1-3`、`5`），不使用用户原始书写文本，保证命名规范化。重叠范围可能产生同名，冲突时追加 `-2`、`-3`。

### 模式三：重排 / 删除

- 同样作用于单份文件，同样是范围输入 + 网格。
- 语义与拆分不同：**表达式的书写顺序即新页序**，未出现的页即被删除。
- 网格在此模式下显示序号徽标表示当前位次；点未选中的页 = 追加到末尾，点已选中的页 = 移除。
- 重复页码报错拒绝（不做「复制页面」的隐式解释）。
- 输出 `{原名}-重排.pdf`。

### 导入校验（`lib/pdf-batch.ts`，对齐 image-privacy 的 `privacy-batch.ts`）

```ts
const MAX_FILE_BYTES = 100 * 1024 * 1024; // 100MB，与 image-optimize / image-privacy 一致

export function validateFile(file: File): string | null;
// 非 application/pdf 且扩展名非 .pdf → "仅支持 PDF 文件"
// 超过上限 → "文件超过 100MB 上限"
```

## Architecture

```
plugins/pdf-toolkit/
  manifest.json
  package.json              @repo/plugin-pdf-toolkit
  tsconfig.json             复制自 plugins/image-privacy
  vite.config.ts            defineProject({ test: { environment: "happy-dom" } })
  src/
    index.ts                import "./styles.css"; export { PdfToolkitPlugin }
    manifest.ts             parsePluginManifest(manifestRaw)
    protocol.ts             Worker payload / result 类型
    worker.ts               分发 probe / merge / split / reorder
    PdfToolkitPlugin.tsx    三模式 UI 外壳
    styles.css
    lib/
      page-range.ts         + page-range.test.ts
      pdf-load.ts           统一加载与错误归一   + pdf-load.test.ts
      merge.ts              + merge.test.ts
      split.ts              + split.test.ts
      reorder.ts            + reorder.test.ts
      pdf-batch.ts          校验 / 命名 / 汇总   + pdf-batch.test.ts
```

**`lib/` 的边界**：无 DOM、无 Worker、无 `File` 依赖。全部是 `Uint8Array` 进、`Uint8Array` 出的纯函数（`pdf-batch.ts` 例外，它接 `File` 但只读元信息）。UI 不直接 import pdf-lib。

### manifest.json

```json
{
  "id": "dev.dabang.pdf.toolkit",
  "name": "PDF Toolkit",
  "version": "0.1.0",
  "description": "在浏览器内合并、拆分与重排 PDF 页面，文件不出设备，支持多份导出为 ZIP。",
  "entry": "./src/PdfToolkitPlugin.tsx",
  "permissions": ["file:read"],
  "network": false,
  "inputs": ["application/pdf"],
  "outputs": ["application/pdf", "application/zip"],
  "capabilities": ["batch", "offline"]
}
```

`capabilities` 现有枚举（`batch | offline | chat | streaming`）已够用，**本切片不改 plugin-sdk 的 schema**。

### 依赖

```
dependencies:  pdf-lib ^1.17.1, fflate ^0.8.2, react ^19.2.3, react-dom ^19.2.3, @repo/plugin-sdk workspace:*
devDependencies: 与 plugins/image-privacy 的 devDependencies 完全一致
```

### Worker 协议（`protocol.ts`）

```ts
export type ProbePayload = { fileBytes: ArrayBuffer };
export type ProbeResult = { pageCount: number };

export type MergePayload = { files: ArrayBuffer[] };   // 顺序即合并顺序
export type MergeResult = { bytes: Uint8Array };

export type SplitGrouping = "single" | "per-range";
export type SplitPayload = {
  fileBytes: ArrayBuffer;
  groups: number[][];        // 1-indexed，已在主线程校验
  grouping: SplitGrouping;
};
export type SplitOutput = { label: string; bytes: Uint8Array };  // label 如 "1-3"；grouping=single 时为 "页面"
export type SplitResult = { outputs: SplitOutput[] };

export type ReorderPayload = { fileBytes: ArrayBuffer; order: number[] };  // 1-indexed，已校验
export type ReorderResult = { bytes: Uint8Array };
```

Worker 不做文件命名——它只回 `label`，最终文件名由主线程结合原文件名拼装。

`worker.ts` 按 `request.type` 分发，`try/catch` 包裹，错误经 `errorMessage(unknown)` 归一为中文，结构与 `plugins/image-privacy/src/worker.ts` 一致。结果用 `transfer: [bytes.buffer]` 回传。

### 数据流

```
File 导入
  → validateFile（主线程，同步）
  → file.arrayBuffer() → worker.run("probe")   ← 每份文件一次
  → { pageCount } 落进 state，页码网格才能渲染
  → 用户编辑范围表达式 / 点选网格
  → parsePageRange + toSplitSelection|toReorderSequence（主线程，纯函数，实时校验）
  → 点击导出 → 重新 file.arrayBuffer() → worker.run("merge"|"split"|"reorder")
  → 结果 Uint8Array → Blob → URL.createObjectURL → <a download>
  → 多份输出时先 zipSync 再下载
```

**关键实现约束：buffer 只读不存。** `postMessage` 用 `transfer` 传 `ArrayBuffer` 会让主线程侧 detach。主线程必须始终只持有 `File` 对象，**每次操作现调 `file.arrayBuffer()`**，绝不缓存已传输过的 buffer——否则第二次点击导出必然拿到零长度数组。

### 注册（仅两处改动）

1. `apps/studio/lib/plugin-registry.ts`
   - `import pdfToolkitManifestRaw from "@repo/plugin-pdf-toolkit/manifest.json";`
   - 加入 `buildRegistry([...])` 数组
   - `pluginRoutes` 加 `"dev.dabang.pdf.toolkit": "/pdf-toolkit"`
2. 新增 `apps/studio/routes/pdf-toolkit.tsx`（照抄 `image-privacy.tsx` 四行结构）

`apps/studio/lib/tool-catalog.ts` **无需改动**：`deriveCategory` 已识别 `application/pdf` → `Documents`，`CATEGORY_ORDER` 里已有该分类，卡片自动上架。同时需在 `apps/studio/package.json` 加 `"@repo/plugin-pdf-toolkit": "workspace:*"`。

### UI 结构与状态模型

```ts
type Mode = "merge" | "split" | "reorder";
type ItemStatus = "probing" | "ready" | "error";

type PdfItem = {
  id: string;
  file: File;
  pageCount: number | null;
  status: ItemStatus;
  error: string | null;
};

type State = {
  mode: Mode;
  items: PdfItem[];
  activeId: string | null;      // split / reorder 的当前操作对象
  rangeInput: string;
  grouping: SplitGrouping;
  busy: boolean;
  opError: string | null;
};
```

布局：hero 区（工具说明 + 「文件不出设备」事实条）→ 模式切换 tabs → 导入区（拖放 + file input）→ 文件列表 → 模式专属控件区 → 导出按钮 + 进度。

**无障碍约束（继承 007 的教训）**：文件列表的行**不要**加 `role="button"`——那会让辅助技术把行内的上移/下移/移除按钮从可达树里剪掉。选中态用行内独立的 radio / button 承载，行本身保持语义中性。

## Error Handling

分两层，互不阻塞：

**文件级**（挂在该文件卡片上，其余文件照常可用）

| 情况 | 文案 |
|---|---|
| 非 PDF / 超限 | 见 `validateFile` |
| 加密 | `该 PDF 已加密，请先解除密码保护后再试。` |
| 损坏 / 解析失败 | `无法解析该 PDF，文件可能已损坏。` |
| 零页文档 | `该 PDF 不含任何页面。` |

**操作级**（挂在导出按钮下方 `opError`）

| 情况 | 文案 |
|---|---|
| 合并时可用文件不足 2 份 | `至少需要两份可用的 PDF 才能合并` |
| 范围表达式非法 | `parsePageRange` 返回的具体错误 |
| 重排结果为空 | `重排后至少要保留一页` |
| Worker 写入失败 | worker 归一后的消息 |

### 加密 PDF：不绕过

pdf-lib 的 `PDFDocument.load()` 遇加密文档抛 `EncryptedPDFError`，可用 `{ ignoreEncryption: true }` 跳过。**本切片不启用该选项**：对设有权限限制的文档而言那是规避保护，且对真正加密内容照样会在后续操作失败。`pdf-load.ts` 捕获后归一为上表文案，该文件不进入任何操作。

## Testing Strategy

框架 Vitest + happy-dom（`vite.config.ts` 同 image-privacy）。**运行命令是 `bun run test`，不是 `bun test`**——后者会用 Bun 内建 runner 顶掉 vitest 并报假失败。

### `page-range.test.ts`（重点，覆盖度最高）

- `1-3` → `[1,2,3]`；`5` → `[5]`；`8-`（pageCount=10）→ `[8,9,10]`
- `1 - 3 , 5` 空白容忍；`1，5` 全角逗号
- 空串 → `请输入页码范围`
- `abc`、`1-a` → `无法识别的页码：{token}`
- `0`、`-1` → `页码必须从 1 开始`
- `11`（pageCount=10）→ `第 11 页超出范围（共 10 页）`
- `5-2` → `范围 5-2 的起始页大于结束页`
- `toSplitSelection`：`3,1,1-2` → `merged=[1,2,3]`，`groups=[[3],[1],[1,2]]`
- `toSplitSelection` 重叠：`1-5,3-8` → 两组各自完整保留
- `toReorderSequence`：`3,1,2` → `[3,1,2]`；`1,1` → `页码 1 重复出现`
- `formatPageRange`：`[1,2,3,5,8,9,10]` → `1-3,5,8-10`；`[]` → `""`；单页 `[5]` → `5`
- `formatPageRange` **保序**：`[3,1,2]` → `3,1-2`（不得压成 `1-3`）
- 往返性质：任意序列 `pages`，`parsePageRange(formatPageRange(pages), n).pages` 全等于 `pages`（含顺序）

### `merge.test.ts` / `split.test.ts` / `reorder.test.ts`

测试内现造 PDF：用 pdf-lib `PDFDocument.create()` 生成 N 页、每页 `drawText` 写入页码标记，`save()` 得 `Uint8Array` 作输入。断言：

- merge：3 页 + 2 页 → 5 页，且页序为 A1,A2,A3,B1,B2
- merge：单份输入 → 页数不变
- split single：`groups=[[1,3]]` → 2 页
- split per-range：`groups=[[1,2],[4,5]]` → 2 个输出，各 2 页，`label` 正确
- reorder：`order=[3,1,2]` → 3 页且顺序为原 3,1,2（读回文本标记验证）
- reorder 删除：5 页文档 `order=[1,2,5]` → 3 页
- 越界页码进入 lib 层时抛错（防御性，正常路径已在主线程拦截）

### `pdf-load.test.ts`

- 合法 PDF → 返回 `PDFDocument`
- 随机字节 → `无法解析该 PDF，文件可能已损坏。`
- 零页文档 → `该 PDF 不含任何页面。`

### `pdf-batch.test.ts`

- `validateFile`：`application/pdf` 通过；`.PDF` 大写扩展名通过；`image/png` 拒绝；101MB 拒绝
- 输出命名与 ZIP 内重名去冲突

覆盖率目标 80%+，与仓库既有要求一致。

## Success Criteria

- [ ] `bun run test` 全绿，`plugins/pdf-toolkit` 覆盖率 ≥ 80%
- [ ] `bun --filter @repo/plugin-pdf-toolkit typecheck` 无错
- [ ] `bun studio:dev` 后首页 **Documents** 分区出现 PDF Toolkit 卡片，带 `Batch` / `Local-only` / `Offline` 标签
- [ ] 三种模式各自能对真实 PDF 完成一次端到端导出并可被系统 PDF 阅读器打开
- [ ] 拆分「每范围一份」导出的 ZIP 解压后文件数与范围数一致
- [ ] 连续两次点击导出都成功（验证 buffer 未被 detach 复用）
- [ ] 加密 PDF 导入后显示明确中文提示且不崩溃
- [ ] DevTools Network 面板在整个操作流程中零请求

## Open Questions（实现时验证）

- **OQ-001**：pdf-lib `copyPages` 对含表单域（AcroForm）的 PDF 会保留还是丢弃域值？若丢弃，需在 UI 加一行提示。实现时用一份带表单的 PDF 实测。
- **OQ-002**：100MB 上限对 PDF 是否合适？pdf-lib 会把整份文档解析进内存，峰值内存约为文件体积的数倍。若实测 100MB 文档爆内存，下调至 50MB 并更新文案。
- **OQ-003**：`zipSync` 对已压缩的 PDF 用默认压缩级别收益很低。image-optimize 用了 `{ level: 0 }`，本插件是否照做，实测 ZIP 体积与耗时后决定。

## Constraints（继承 004 / 005）

- 无认证、无后端、无遥测；`network: false`。
- 所有处理在 Web Worker 内完成，主线程不阻塞。
- UI 文案中文，错误信息面向用户可读，不暴露堆栈。
- `lib/` 内纯函数与同名 `.test.ts` 一一对应；单文件不超过 400 行。
- 不修改 `packages/plugin-sdk` 的 manifest schema。
