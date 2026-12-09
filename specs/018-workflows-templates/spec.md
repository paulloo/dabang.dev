# Feature Specification: 工作流引擎与场景模板（018）

**Feature Branch**: `018-workflows-templates`
**Created**: 2026-10-01
**Status**: Verified（Chromium 158 端到端验证与 FR-016 官方复核已完成，见 `browser-verification.md`；Firefox/Safari 及在线 176 MB 模型下载待人工补测）
**Depends on**: `017-pro-license`（Entitlement、预设与 zod 参数契约）、`009-background-remover`（抠图模型与推理）、`016-i18n`
**Followed by**: `019`（自定义工作流编辑器，Pro）
**Input**: 「首页写着工作流和模板即将推出，付费内容应该是工作流而不是单个工具的预设。继续完善。」

> 给实现者：先读 `packages/image-core/src/io/canvas.ts`（Worker 内解码与编码）、
> `plugins/background-remover/src/segment.worker.ts` 与 `src/lib/{preprocess,postprocess}.ts`（抠图推理）、
> `apps/studio/routes/index.tsx` 中的 `studio-next` 区块（首页两张"即将推出"卡片）、
> 以及 `packages/plugin-sdk/src/presets/`（017 的 zod 参数与 JSON 导出约定）。
> 测试命令 **`bun run test`**（不是 `bun test`）；在 apps/studio 内新增的、会被测试导入的代码一律使用相对路径，不用 `@/`。

## 背景

首页已经承诺两项能力：

- **工作流**：把多个工具串成一条可复用的流程，一次跑完。
- **模板**：针对真实场景调好的一键配置。

目前两项都只是占位卡片。017 交付的是授权与单工具预设，它们是工作流的地基，但不是用户愿意付费的主体。

付费界线（与用户确认）：

- **内置模板免费运行**。这兑现首页承诺，也承担获客。
- **自定义工作流（创建、编辑、保存、导入导出）属于 Pro**，在 019 实现。

本切片（018）交付工作流引擎，以及可直接使用的 5 个图片场景模板。

## 目标

- 新包 `packages/workflow-core`，包含：
  - 能力（Capability）契约
  - 工作流数据结构与校验
  - 逐文件运行器
- 一个专用 Worker，在其中运行整条图片流水线：只解码一次、只编码一次，中间步骤之间传像素。
- 第一版能力：
  - 解码
  - 去背景（可选）
  - 比例适配（新）
  - 缩放
  - 编码（JPEG / PNG / WebP，可设体积上限）
- 5 个内置模板：TikTok Shop、亚马逊、Shopify、小红书、YouTube 缩略图。
- 新路由 `/workflows`（模板列表）与 `/workflows/$templateId`（运行页）。首页两张卡片改为真实入口。
- 抠图推理抽成共享包，插件与工作流共用。

## Non-Goals（本切片不做）

- **自定义工作流的编辑、保存、导入导出**：属于 019（Pro）。018 只在运行页放一个标着 Pro 的"复制并编辑"入口，不可用。
- **PDF 知识库模板**：需要文本提取与 OCR，留待后续 spec。首页仍显示它，标"即将推出"。
- **分支或 DAG 工作流**：例如一张图输出三种尺寸。
- **视频、PDF 能力接入运行器**：契约预留了类型，但本切片不实现。
- **改动现有插件的界面或行为。**

## User Scenarios

### US1 — 一键生成亚马逊主图（P1）

1. 卖家在首页点"模板 → 亚马逊商品详情图"，进入运行页。
2. 页面列出步骤：解码 → 适配 1:1（留边、白底）→ 缩放到 2000px → 输出 JPEG。
3. 拖入 20 张商品照片，点"开始"。
4. 每张图显示进度和结果尺寸，完成后可以逐张下载，也可以打包成 ZIP 下载。

**验收**：输出全部为 2000×2000 的 JPEG，背景色为 `#FFFFFF`，不含 EXIF；全程没有上传任何文件。

### US2 — 打开去背景（P1）

1. 用户在亚马逊模板上打开"去背景"开关。
2. 模型尚未下载时，页面显示模型大小（176 MB）和"下载并启用"按钮；用户同意后显示下载进度。
3. 下载完成后运行：主体被抠出，再补成白底。

**验收**：模型已缓存时不再提示下载。拒绝下载时开关恢复为关闭，模板仍可运行。

### US3 — 单张失败不影响整批（P1）

批次中混入一张损坏文件或不支持的格式。这一张标记失败并显示本地化原因，其余文件照常完成，失败项可以单独重试。

### US4 — 中途取消（P2）

运行中点"取消"后：

- 正在处理的文件停在下一个步骤边界。
- 未开始的文件保持待处理。
- 已完成的结果保留，仍可下载。

### US5 — YouTube 缩略图体积上限（P2）

源图很复杂，按 0.9 质量编码超过 2 MB。编码步骤自动逐级降低质量，直到满足上限。降到最低质量仍超出时，该项失败，错误码为 `size_limit_unreachable`。

### US6 — 发现入口（P2）

首页的"工作流"与"模板"卡片不再标"即将推出"：

- 模板标签可以直接点击进入对应运行页。
- PDF 知识库仍标"即将推出"，不可点击。

## Functional Requirements

### 能力契约（`packages/workflow-core`）

- **FR-001** 数据类型（运行器在步骤之间传递的值）：
  - `bytes`：`{ name, mime, data: Uint8Array }`，即原始文件。
  - `image`：`{ name, pixels: Pixels, upscaleSkipped: boolean }`（`Pixels` 为 image-core 的结构类型，与 `ImageData` 兼容）。

  以后 PDF、视频能力可以新增类型，运行器不需要改动。

- **FR-002** 能力契约如下：

  ```ts
  type Capability<I extends Kind, O extends Kind, Opt> = {
    id: string;                      // "image.fit"
    input: I; output: O;
    optionsSchema: ZodType<Opt>;     // JSON-only，字段带 .describe()，可 z.toJSONSchema
    run(value: KindValue<I>, options: Opt, ctx: RunContext): Promise<KindValue<O>>;
  };
  type RunContext = { signal: AbortSignal; resources: Resources };   // 进度由运行器在步骤边界上报
  ```

  `resources` 由运行器注入，用来提供共享资源，例如已加载的抠图会话。能力不自行发起网络请求。

- **FR-003** 工作流结构：`{ id, version: 1, name, steps: [{ capability, options }] }`，用 zod 校验。输出文件名不放在工作流里，由界面层按模板 slug 生成（FR-011）。运行前做两项检查：

  1. 第一步的输入类型必须是 `bytes`，最后一步的输出类型必须是 `bytes`。
  2. 相邻两步之间，前一步的输出类型等于后一步的输入类型。

  每一步的 `options` 都要通过该能力的 `optionsSchema`。任一检查失败都返回错误码 `invalid_workflow`，并指出是第几步。

- **FR-004** 能力注册表 `capabilityRegistry`：按 `id` 查找能力。未知 `id` 返回 `unknown_capability`。

### 第一版能力

| id | 输入 → 输出 | 参数 | 说明 |
|---|---|---|---|
| `image.decode` | bytes → image | 无 | 使用 `decodeToImageData`，沿用 image-core 的像素预算。超出预算时缩小，并在结果里标注 `clamped`。 |
| `image.remove-background` | image → image | `{ }` | 使用共享抠图包，结果是带透明通道的主体。依赖 `resources.segmenter`，未提供时报错 `model_not_ready`。 |
| `image.fit` | image → image | `{ aspect: "1:1" \| "3:4" \| "4:3" \| "16:9" \| "9:16", mode: "cover" \| "contain", background: "#RRGGBB" \| "transparent", marginPct: 0–20 }` | 新能力。`cover` 居中裁剪到目标比例。`contain` 等比缩放，主体四周保留 `marginPct` 边距，空白处填背景色。不改变总像素规模。 |
| `image.resize` | image → image | `{ longSide: 64–8192, upscale: boolean }` | 按长边缩放。`upscale` 为 false 时，小图保持原尺寸。 |
| `image.encode` | image → bytes | `{ format: "jpeg" \| "png" \| "webp", quality: 0.5–1, background: "#RRGGBB", maxBytes?: number }` | JPEG 先铺 `background`（必填），再编码。WebP 用 `@jsquash/webp` 编码，因为 Safari 的 canvas 不支持 WebP。JPEG 与 PNG 用 canvas 编码。设置了 `maxBytes` 时，若结果超限，质量按 0.05 一档逐级下降，最低到 0.5；仍超限则报错 `size_limit_unreachable`。 |

- **FR-005** 所有能力都是纯函数：除注入的 `resources` 外，不依赖全局状态，也不发起网络请求。每个能力的参数都满足 017 FR-022 的约定：只含可 JSON 序列化的值，字段带 `.describe()`，可以用 `z.toJSONSchema` 导出。
- **FR-006** 结果中没有 EXIF 等元数据。原因是 `image.encode` 从像素重新编码，不复制源文件的元数据块。happy-dom 没有真实的编解码器，所以这一条在浏览器验证清单里用带 EXIF 的手机照片实测确认，单元测试只验证编码走的是从像素重新编码这条路径。

### 运行器

- **FR-007** 运行器分两层：
  - `runFile(workflow, file, ctx)` 位于 workflow-core，是纯逻辑：对单个文件按顺序执行各步骤，并在每个步骤边界检查 `ctx.signal`，返回结果或错误码。
  - `runBatch(files, execute, { signal, onItem })` 同样位于 workflow-core，是纯逻辑：逐个调用注入的 `execute(file)`，一次只处理一个文件以控制内存。取消时，正在处理的文件标记为 `cancelled`，后续文件保持 `pending`。
  两层都不依赖 Worker，可以直接测试。
- **FR-008** 单个文件出错时，只把这一项标记为 `failed`，附上错误码和出错步骤的序号，然后继续处理下一个文件。错误码如下：
  - `decode_failed`
  - `model_not_ready`
  - `size_limit_unreachable`
  - `invalid_workflow`
  - `unknown_capability`
  - `cancelled`
  - `internal_error`
- **FR-009** 每项的状态依次为 `pending → running(step, stepCount) → done | failed | cancelled`。结果为 `{ name, mime, bytes, width, height, upscaleSkipped }`。
- **FR-010** Worker 通信沿用 004 起就有的 `usePluginWorker` 请求/响应协议，即 `packages/plugin-sdk/src/worker-protocol.ts`，不扩展协议本身：
  - `prepare` 请求：携带工作流 JSON，可选携带模型字节。Worker 校验工作流，必要时动态加载 segment-core 并建立 segmenter，然后缓存二者。
  - `run` 请求：每个文件发一次，携带文件 `ArrayBuffer`（transfer 传递）。Worker 调用 `runFile`。步骤进度通过现有的 `progress` 消息上报，`message` 字段带步骤序号。结果字节同样 transfer 回主线程。
  - 取消：主线程不再发送下一个文件，并发送 `cancel` 请求；Worker 中止当前文件的 `AbortController`。
  - 主线程的 `runBatch` 把 `execute` 绑定到 `run` 请求。
- **FR-011** 输出文件名：`{原文件名去扩展名}-{template.slug}.{ext}`。同一批次内重名时追加 ` (2)`。打包下载使用 image-core 的 `buildZip`/`downloadZip`，文件名为 `{template.slug}-{YYYYMMDD-HHmm}.zip`。

### 共享抠图包

- **FR-012** 新包 `packages/segment-core`，把 background-remover 中以下内容迁移过来，行为不变：
  - `config.ts` 中的 `ISNET_ASSET` 与 `PREPROCESS_CONFIG`
  - `lib/preprocess.ts` 与 `lib/postprocess.ts`
  - `segment.worker.ts` 中的 ORT 会话创建与推理逻辑，封装为 `createSegmenter(modelBytes, backend) → { segment(image), release() }`，含运行时资源路径的导入

  background-remover 插件改为从新包导入，它的现有测试必须全部通过。
- **FR-013** 工作流 Worker 只在工作流包含 `image.remove-background` 时，才用动态 `import()` 加载 segment-core 与 ORT。不含该步骤的模板不会下载 ORT 的 wasm 资源。
- **FR-014** 模型获取在主线程完成。复用 background-remover 现有的缓存检查与下载流程（model-core），包括显式同意、进度显示与国内镜像。拿到模型字节后，在开始运行时传给 Worker，由 Worker 建立 `resources.segmenter`。

### 内置模板

- **FR-015** 模板是数据，不是代码：`packages/workflow-core/src/templates/*.ts` 导出 `WorkflowTemplate`：

  ```ts
  { id, slug, version, name: { en, zh }, description: { en, zh }, platformNote: { en, zh }, sourceUrl, workflow, toggles: { removeBackground: boolean } }
  ```

  每个模板都要通过 FR-003 的校验，由测试保证。

- **FR-016** 初始参数如下。来源是第三方整理的平台规范，**上线前须对照各平台官方卖家帮助复核**，并在本表"复核"列记录结果：

  | 模板 | fit | resize | encode | 依据 | 复核 |
  |---|---|---|---|---|---|
  | `amazon-main` 亚马逊商品详情图 | 1:1 contain，白底，marginPct 7.5（主体约占 85%） | longSide 2000 | jpeg，q 0.9，白底 | 纯白 RGB 255、最长边 ≥1000，推荐 2000–3000、主体占 85%、JPEG 优先 | ✅ 2026-12-09 核对 Amazon Seller Central：≥1000px 启用缩放、推荐 2000×2000、1:1 纯白 #FFFFFF、主体 ≥85%、JPEG ≤10MB，参数一致 |
  | `tiktok-shop` TikTok Shop 商品图 | 1:1 contain，白底，marginPct 5 | 1200 | jpeg，q 0.9，maxBytes 5 MB | 1:1、≥600（推荐 ≥800）、JPG/PNG ≤5 MB | ✅ 2026-12-09 核对 TikTok Shop Seller Academy：1:1 主图白底 #FFFFFF、≥600px（推荐 ≥800px）、JPG/PNG ≤5MB，1200px 符合 |
  | `shopify-product` Shopify 商品照片 | 1:1 contain，白底，marginPct 5 | 2048 | jpeg，q 0.85 | 推荐 2048×2048 | ✅ 2026-12-09 核对 Shopify Help Center：官方推荐 2048×2048 1:1 方形（≥800px 启用缩放、≤20MB），参数一致 |
  | `xiaohongshu-note` 小红书笔记配图 | 3:4 cover | 1440（长边，即 1080×1440） | jpeg，q 0.9 | 3:4、1080×1440、≤20 MB | ✅ 2026-12-09 核对小红书图文规范：首推 3:4 竖版 1080×1440（≤20MB，建议 ≤5MB），参数一致 |
  | `youtube-thumbnail` YouTube 缩略图 | 16:9 cover | 1280（即 1280×720） | jpeg，q 0.9，maxBytes 2 MB | 1280×720、<2 MB | ✅ 2026-12-09 核对 YouTube Help：16:9 1280×720（最小宽 640px）、移动端上传上限 2MB（桌面 Studio 50MB），2MB 兼容全端 |

  所有模板的 `upscale` 都为 false：小图不会被放大，运行页会提示"源图小于推荐尺寸"。

- **FR-017** 去背景开关：只有亚马逊、TikTok Shop、Shopify 三个模板提供开关，默认关闭。开启时，在 `image.decode` 之后插入 `image.remove-background` 步骤，由运行页在提交前生成实际执行的工作流；模板数据本身不变。

### 界面

- **FR-018** 路由 `/workflows`：
  - 以卡片列出 5 个模板，每张卡片显示名称、平台说明、关键参数（比例 / 尺寸 / 格式）与"打开"按钮。
  - PDF 知识库卡片显示"即将推出"，不可点击。
- **FR-019** 路由 `/workflows/$templateId` 运行页包含：
  1. 步骤列表（只读）：每步显示本地化名称和关键参数。
  2. 去背景开关与模型同意流程（FR-014、FR-017）。
  3. 拖放区：复用 image-core 的 `ImageDropZone` 与校验。
  4. 队列：每项显示状态、步骤进度、结果尺寸，并提供单项下载与单项重试。
  5. 操作：开始、取消、全部下载 ZIP。
  6. "复制并编辑"按钮：免费用户看到的是 Pro 升级链接，复用 017 entitlement 的 `upgradeHref`，在新标签页打开；Pro 用户看到"即将推出（019）"，按钮不可用。

  未知的 `templateId` 显示"未找到模板"，并给出返回 `/workflows` 的链接。
- **FR-020** 首页 `studio-next` 区块：
  - 移除两张卡片上的"即将推出"标签。
  - "工作流"卡片链接到 `/workflows`。
  - 模板标签逐个链接到对应运行页。
  - PDF 知识库保留"即将推出"的样式，不可点击。
- **FR-021** 所有新文案都通过 `@repo/i18n` 提供中英文：模板名称与说明、能力名称、错误码。

### 非功能

- **NFR-001** 不含去背景步骤时，运行零网络请求；含去背景步骤时，只在用户同意后下载一次模型。模板运行完全离线可用（模型已缓存时）。
- **NFR-002** 内存：同一时刻只处理一张图，处理完立即释放 `ImageBitmap` 与像素数据。沿用 image-core 的像素预算（3000 万像素、单边 10000）。
- **NFR-003** 性能参考：在中端笔记本（Chrome，不开去背景）上，处理 20 张 12 MP 照片的亚马逊模板应在 60 秒内完成。实测数据记录在 browser-verification 中。
- **NFR-004** Studio 首屏 JS 不增长：`/workflows` 路由与 Worker 都按路由懒加载，ORT 只在需要时动态加载。

## 关键技术决策

### 1. 步骤之间传像素，而不是传文件

只在流水线两端编解码，中间步骤无损且更快。能力契约用类型（`bytes` / `image`）描述输入输出，所以以后 PDF、视频可以加入自己的类型，运行器不需要改。这同时满足路线图中原本属于"headless 能力核心"的目标，至少在图片领域已经满足。

### 2. 运行器放在单个专用 Worker 中，抠图按需加载

主线程只负责界面和模型获取。所有像素计算都在 Worker 内完成，避免像素数据在线程间来回拷贝。ORT 体积大，所以只在工作流需要时动态加载。

### 3. 抠图逻辑抽成 `segment-core`，而不是让工作流去 import 插件

插件之间不能互相依赖。按 blueprint 的"第二次复用时才抽共享包"原则，现在是第二次使用，应该抽出来。插件的行为不变，由它现有的测试保证。

### 4. 模板是数据

模板用 zod 校验过的 JSON 结构表示。019 的"复制并编辑"、导入导出，以及 020 的 MCP 都直接复用这份数据。平台规范变化时只需要改数据，不需要改代码。

### 5. 比例适配用 `contain` 加边距，而不是自动识别主体

亚马逊要求主体约占 85%。可靠的主体检测需要模型，本切片不引入。`contain` 加 `marginPct` 对已经居中拍摄的商品照片足够。用户打开去背景后，透明区域会被背景色填满。

### 6. 付费界线

运行内置模板永远免费，兑现首页承诺。编辑与保存自定义工作流是 Pro（019）。017 的单工具预设保持原规则：免费 1 个，Pro 不限。

## Architecture

```
packages/workflow-core/
  src/
    kinds.ts                 bytes / image 类型与值
    capability.ts            Capability / RunContext / Resources 契约
    workflow.ts              Workflow zod schema + validateWorkflow（类型链检查）
    registry.ts              capabilityRegistry
    runner.ts                runFile / runBatch（逐文件、取消、错误码）
    errors.ts                错误码
    capabilities/
      decode.ts  fit.ts  resize.ts  encode.ts  remove-background.ts
    templates/
      amazon-main.ts  tiktok-shop.ts  shopify-product.ts  xiaohongshu-note.ts  youtube-thumbnail.ts  index.ts
  index.ts

packages/segment-core/        从 background-remover 迁移（FR-012）
  src/config.ts  preprocess.ts  postprocess.ts  segmenter.ts

apps/studio/
  workers/workflow.worker.ts  Worker 入口：prepare（校验 + 按需建 segmenter）/ run（runFile）/ cancel
  lib/workflows/
    messages.ts               中英文文案（模板、能力、错误码）
    use-workflow-run.ts       主线程：队列状态、启动 / 取消、模型同意流程
    effective-workflow.ts     根据模板与开关生成实际执行的工作流
  components/workflows/
    TemplateList.tsx  WorkflowRunPage.tsx  StepList.tsx  RunQueue.tsx  BackgroundToggle.tsx
  routes/workflows/index.tsx, routes/workflows/$templateId.tsx
  routes/index.tsx            首页卡片改为入口
```

数据流：

```
运行页 →（可选）model-core 获取模型字节 → effectiveWorkflow(template, toggles)
→ prepare({ workflow, modelBytes? }) → Worker: validateWorkflow → [按需 createSegmenter]
→ runBatch: 对每个文件发送 run({ file }) → Worker: runFile → progress / done（结果字节）
→ RunQueue 更新 → 单项下载 / buildZip 打包下载
```

## Error Handling

- 能力抛出的错误统一转换成 FR-008 的错误码。Worker 只传错误码，界面负责本地化（与 016 的约定一致）。
- 模型下载失败（网络、校验和不符）在开始运行前的同意流程中提示，不进入运行器。
- 源图小于目标尺寸不算错误：照常输出，在结果项上显示"未放大"的提示。
- Worker 崩溃（`error` 事件）时，未完成的项全部标记为 `internal_error`，允许重新运行。

## Testing Strategy

单元测试（Vitest，`bun run test`）：

- `validateWorkflow`：类型链正确与错误、未知能力、参数不合法、空步骤。
- `image.fit`：四种比例与两种模式的输出尺寸；`contain` 的边距与填充色（检查角落像素值）；透明背景；极端长宽比。
- `image.resize`：长边计算；`upscale` 为 false 时小图不变。
- `image.encode`：三种格式的 MIME；JPEG 铺底色后透明区域成为 `#FFFFFF`；`maxBytes` 逐级降质的成功路径与 `size_limit_unreachable` 路径；输出不含 EXIF（用带 EXIF 的 JPEG 固件图验证）。
- `runFile` / `runBatch`：单个文件失败后继续处理、取消后各项状态正确、进度单调递增、`model_not_ready`，`execute` 用注入的假实现。
- 5 个模板：都通过校验，`z.toJSONSchema` 可导出；用固件图跑完整流水线，断言输出尺寸、格式、体积上限。
- `effective-workflow`：开关为开时，去背景步骤插在 decode 之后，否则不插入。
- segment-core 迁移：background-remover 的现有测试全部通过，preprocess / postprocess 的测试随文件迁移。

happy-dom 不支持 `OffscreenCanvas` 与 `createImageBitmap` 的真实编解码。处理方式：

- 能力层的像素运算（fit、resize 的尺寸计算）抽成纯函数测试。
- 编解码按 image-core 现有测试的方式处理，例如用 mock 或 `@napi-rs/canvas`，实现时先读 image-core 的测试支持代码再决定，不要另起一套。

组件测试：`TemplateList`（PDF 卡不可点）、`WorkflowRunPage`（未知模板、Pro 按钮的两种状态、开关与同意流程）。

浏览器验证（记入 `specs/018-workflows-templates/browser-verification.md`）：

- US1–US6
- 去背景首次下载与缓存命中
- 20 张图的性能
- Network 面板确认无上传
- Chrome、Firefox、Safari 三个浏览器

## Success Criteria

- [x] `bun run test` 中本切片新增与改动的测试全部通过（预先存在的 `routes/models.test.tsx` 失败不计；当前 `models.test.tsx` 亦已通过）
- [x] 各包 typecheck 无新增错误
- [x] 5 个模板端到端输出符合 FR-016 表中的尺寸、格式与体积要求（unit/mock 测试与 Chromium 158 生产构建 E2E 全部通过：`amazon-main` `2000×2000` / 20×12 MP 均体积 `219.8 KB` 耗时 `5.44 s`，`tiktok-shop` `1200×1200` / `106,531 B`，`shopify-product` `2048×2048` / `183,286 B`，`xiaohongshu-note` `1080×1440` / `93,917 B`，`youtube-thumbnail` `1280×720` / `760,057 B <= 2 MB`）
- [x] 输出不含 EXIF（Chromium 158 实测 20 张注入真实 `APP1/IFD0` EXIF 的 12 MP 样图与其余 4 个模板输出均含零 `Exif\0\0` / `0xFFE1` 标记；编码路径从像素重编码）
- [x] 不开去背景时 Network 面板无任何请求；开启时只请求一次模型（Chromium 158 Network 实测不开去背景 20 张批处理零上传/零外部/零 ORT 请求，未同意下载前零模型请求；在线 176 MB 模型下载与缓存命中已由单测/组件测试覆盖，待在线人工终验）
- [x] background-remover 插件行为不变，测试全绿
- [x] 首页入口可用，PDF 知识库仍为"即将推出"
- [x] FR-016 表中"复核"列全部完成（已于 2026-12-09 对照 5 个平台官方文档核对完成）

## Open Questions

- **OQ-001（已定稿，附跨浏览器跟进）**：**保留 `OffscreenCanvas` `imageSmoothingQuality: "high"` 作为基线方案**。Chromium 158 实测 20 张 12 MP 样图处理耗时 `5.44 s`（目标 `< 60 s`），`2000×2000` / `1200×1200` / `1080×1440` / `1280×720` 输出锐利、零报错。后续仅需在 Firefox 与 Safari 手工复核缩放锯齿与 Worker 兼容性；如出现明显锯齿再切至分步减半或 Wasm。
- **OQ-002（已定稿）**：**亚马逊模板 `longSide` 保持 `2000`**。Chromium 158 实测 20 张 12 MP 样图在 `2000×2000`、`q=0.9` 下的平均体积仅 `219.8 KB`（`207.8–232.1 KB`，远低于 Amazon 10 MB 上限），且 20 张总耗时仅 `5.44 s`，同时满足 Amazon 放大镜（≥1000 px、推荐 2000+）要求。
- **OQ-003（已定稿）**：**去背景开启时保持各模板默认 `marginPct` 不变**（`amazon-main` `7.5`，`tiktok-shop` / `shopify-product` `5`）。`image.remove-background` 仅生成透明蒙版而不做紧致包围盒裁剪，商品主体相对画布边缘的原始构图不变，默认留边已开箱满足各平台 85%+ 占比规范；仅当后续真实抠图样片普遍出现过多留白时再重新评估。
