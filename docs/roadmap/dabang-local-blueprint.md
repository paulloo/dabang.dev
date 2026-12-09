# Dabang Local 蓝图：从工具集到本地能力平台

**Created**: 2026-09-29（2026-12-10 按 ADR-003 修订双轨架构与路线顺序）
**Status**: 方向文档（每一项落地时各自走 spec → plan → 实现）
**上位文档**: `Dabang.dev 产品战略与执行规划.md`（愿景、使命、品牌、12 个月路线的原始出处）、`docs/adr/003-local-runtime-platform.md`（双轨 Local Runtime 架构决议）
**相关**: `docs/roadmap/agent-access.md`（AI 调用）、`specs/017-pro-license/`（付费）、`specs/019-local-runtime-mvp/`（Local Runtime MVP）

> 战略文档回答「为什么做、做成什么」。本文回答「现在在哪、理想终态长什么样、
> 每个工具要达到什么标准、接下来按什么顺序做」。二者冲突时以战略文档为准，并回来修订本文。

---

## 1. 一句话

**Dabang Local：在文件所在的地方运行的、私密且可组合的工具。**
_Private, composable tools that run where your files are._

用户拖入文件、说出要做的事，工作在本机完成；开发者贡献能力，AI 负责组织能力。

## 2. 愿景、使命、价值观（摘要）

- **愿景**：让每个人在任何设备上立即用上强大的计算能力，不必上传私人文件，也不必安装复杂软件。
- **使命**：构建开放、本地优先的软件工作空间，让用户和开发者通过浏览器运行、组合、分享能力。
- **价值观**：Local First · User Ownership · Simple Surface, Powerful Core · Composable by Design · Open Ecosystem · Trust Before Growth。

价值观只有能被检查才算数。下表把每一条翻译成**评审时可以直接拿来拒绝 PR 的规则**：

| 价值观                        | 可检查的规则                                                                                                                   |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Local First                   | 核心处理路径零网络请求；manifest 的 `network` 必须如实声明，并在浏览器 Network 面板验证。云端只能是用户主动开启的可选增强。    |
| User Ownership                | 预设、工作流、历史都能导出成开放 JSON；不需要账号就能用全部本地能力；付费不锁数据（降级后已有预设仍可用）。                    |
| Simple Surface, Powerful Core | 每个工具首屏只有「拖入 → 一个主按钮」；高级参数折叠；默认值对 80% 场景直接可用。                                               |
| Composable by Design          | 每个工具的能力都有脱离 UI 的 `process(input, options)` 和 zod 参数定义（018 起强制）。                                         |
| Open Ecosystem                | 插件契约（manifest、worker 协议、options schema）写在 `@repo/plugin-sdk`，不藏在 Studio 里；第三方插件与官方插件走同一套契约。 |
| Trust Before Growth           | 统计遵守 010 隐私红线（不采文件名 / 内容）；插件权限最小化；付费门槛永远不限制本地处理能力（不限文件大小、不限批量）。         |

## 3. 现状盘点（2026-09-29）

**已具备**

- Studio 壳：工具目录（按 manifest 推导分类 / 标签）、en/zh 双语（016）、零账号。
- 10 个插件：图片 6（optimize、privacy、mosaic、adjust、watermark、background-remover）、PDF 1（toolkit：页面管理、水印、页码）、视频 2（compress、resize）、AI 1（ai-chat，Labs）。
- 共享核心：`image-core`、`video-core`（probe / plan / convert）、`watermark-core`、`model-core`（模型下载与缓存）、`plugin-sdk`（manifest schema、worker 协议）、`i18n`。
- 规范化流程：每个功能 spec → plan → TDD → 浏览器验证记录。

**缺口（按阻塞程度排序）**

1. **能力被锁在 UI 里**：没有 headless `process()`，无法串联、无法给 AI 调用、无法做 CLI。所有「平台化」目标都卡在这一步。
2. **没有工作流**：用户每次都要逐个工具手动操作。战略文档的核心场景（商品图片一条龙）还做不到。
3. **没有复用**：参数不能保存（017 解决）。
4. **权限只是声明**：manifest 的 `network` / `permissions` 只用于展示，运行时并不强制。
5. **只有官方插件**：插件在 monorepo 内编译进 Studio，没有第三方加载与沙箱。
6. **度量未闭环**：010 统计管线尚处 Draft，北极星指标还算不出来。

一句话：**工具数量超前于战略文档的第 1 阶段，平台能力落后于第 2–3 阶段。**接下来的重心应从「加工具」转到「让已有能力可组合」。

## 4. 理想终态

### 4.1 用户看到的

打开 app.dabang.dev，首屏是一个**文件工作区**，而不是工具列表：

1. 拖入文件 → 工作区识别类型，给出动作：Optimize / Convert / Clean / Extract / Analyze / Automate。
2. 选一个动作，或直接用一句话描述：「把这些商品图统一成 1200px 白底 WebP，去掉定位信息，打包」。
3. 系统在本地生成工作流 → 预览第一张的结果 → 一键跑完整批 → 下载。
4. 这条工作流可以保存、命名、导出分享，下次一键复用；AI Agent（Claude、Cursor 等）通过 MCP 也能直接调用它。

每一步都显示「本地处理 · 0 字节上传」。

### 4.2 架构分层

```
L5 生态      Hub · 第三方插件与引擎适配器 · 签名与审核 · 收益分成
L4 Agent 接口 自然语言 → 工作流 · Local Runtime 内置 MCP Server（stdio / Streamable HTTP）· WebMCP
L3 工作流    能力组成的管线（DAG）· 保存 / 分享 / 批量与目录监听执行 · 预设
L2 工具 UI   同一套 Studio 薄 UI（Web 体验 / Self-Hosted / Tauri 桌面三端复用）
L1 能力      Capability 契约 · zod optionsSchema · 可插拔 ExecutionBackend（browser / native-local）
L0 运行时    双后端：Browser（Web Worker · Wasm · WebGPU · WebCodecs）
                    Native Local Runtime（Bun/Hono · 目录白名单 · FFmpeg · Whisper · Ollama 代理）
```

原则：**上层只依赖下层的契约**。工具 UI 调用能力，工作流编排能力，Agent 生成工作流；任何一层都不绕过 L1 直接处理文件。

### 4.3 L1 能力契约（018 的目标形态）

```ts
type Capability<O> = {
  id: string; // "dev.dabang.image.resize"
  optionsSchema: ZodType<O>; // JSON-only，字段带 describe，可导出 JSON Schema
  inputs: string[];
  outputs: string[]; // MIME
  runtime: "any" | "browser-only"; // browser-only：依赖 WebCodecs / WebGPU
  process(
    input: FileLike,
    options: O,
    ctx: { signal: AbortSignal; onProgress(p: number): void },
  ): Promise<FileLike[]>;
};
```

一个插件可以提供多个能力（pdf-toolkit 提供合并、拆分、加水印……）。**能力是组合的最小单位，插件是分发的最小单位。**

## 5. 「合格的 Dabang 工具」标准（Definition of Done）

新工具或新切片合并前逐条核对，写进该 spec 的 Success Criteria：

**隐私与信任**

- [ ] 核心路径零网络请求，已在 Network 面板验证；需要模型的，只在用户明确触发时一次性下载，并在 manifest 如实声明。
- [ ] 不读取与任务无关的数据；不写入除自身命名空间外的存储。
- [ ] 依赖许可证兼容：禁止 AGPL / GPL 的 Wasm 库进入核心（参见 pdf-toolkit 路线中排除的 mupdf、Ghostscript）。

**能力**

- [ ] 处理逻辑在 Worker 中，不阻塞 UI；提供 `process()` 与 zod `optionsSchema`（018 起）。
- [ ] 支持批量；每一项可单独失败、单独重试，不拖垮整批。
- [ ] 可取消；有进度；错误以**错误码**从 Worker 传出，UI 负责本地化。
- [ ] 标明大文件行为：内存上限、超限时的明确提示，而不是崩溃白屏。

**体验**

- [ ] 首屏：拖入 → 主按钮；默认值直接可用；高级参数折叠。
- [ ] 从打开页面到拿到第一个结果 < 60 秒（战略文档的激活指标）。
- [ ] en / zh 文案完整；键盘可操作；有可见的焦点与状态提示。
- [ ] 结果可逐个下载，也可打包 ZIP。

**工程**

- [ ] `bun run test` 通过；核心逻辑单测覆盖；UI 关键路径有组件测试。
- [ ] `browser-verification.md` 记录 Chrome / Firefox / Safari 的实测结果与已知缺口。
- [ ] 共享逻辑第二次被用到时抽到 `packages/*-core`（watermark-core 的先例），第一次不预先抽象。

## 6. 工具规划

### 6.1 选题标准

一个新工具值得做，至少满足前三条：

1. **文件进、文件出**：处理用户手里的文件，而不是做一个「在线小工具」（战略文档明确不做工具导航站）。
2. **浏览器本地可行**：有成熟的 Wasm / WebCodecs / WebGPU 方案，体积可接受，许可证兼容。
3. **隐私敏感**：文件越私密，「不上传」越有价值（证件、合同、医疗、内部文档、原始照片）。
4. **可被工作流复用**：能成为管线中的一步，而不是只能单独使用。
5. **需求频次高**：搜索量或用户反馈证明有人反复需要。

### 6.2 能力地图

状态：✅ 已有 · ▶ 下一批 · ◇ 之后 · ○ 探索

| 领域      | 能力                                 | 状态 | 技术路线 / 备注                                              |
| --------- | ------------------------------------ | ---- | ------------------------------------------------------------ |
| 图片      | 缩放 + WebP 编码                     | ✅   | image-optimize（Rust/Wasm + libwebp）                        |
| 图片      | 清除 EXIF / 定位                     | ✅   | image-privacy                                                |
| 图片      | 打码 / 人脸打码                      | ✅   | image-mosaic                                                 |
| 图片      | 调色                                 | ✅   | image-adjust                                                 |
| 图片      | 水印                                 | ✅   | image-watermark / watermark-core                             |
| 图片      | 抠图                                 | ✅   | background-remover（ONNX，按需下载模型）                     |
| 图片      | 多格式互转（AVIF / JPEG / PNG 输出） | ▶    | jsquash 系列编码器；补齐 optimize 只出 WebP 的缺口           |
| 图片      | HEIC → JPG                           | ▶    | libheif Wasm；iPhone 用户高频刚需，隐私敏感                  |
| 图片      | 裁剪 / 统一比例 / 白底               | ▶    | 电商场景核心步骤；与抠图组合成「商品图工作流」               |
| 图片      | 超分辨率放大                         | ◇    | ONNX 模型，WebGPU 优先                                       |
| 图片      | OCR 文字提取                         | ◇    | tesseract.js 或 PaddleOCR ONNX；与 PDF OCR 共用              |
| PDF       | 页面管理 / 水印 / 页码               | ✅   | pdf-toolkit（014、015）                                      |
| PDF       | 元数据查看与清除                     | ▶    | pdf-lib；与 image-privacy 构成「清理」动作                   |
| PDF       | 无损压缩 / 加解密 / 修复             | ▶    | qpdf-wasm（Apache-2.0）                                      |
| PDF       | 签名放置 / 自由拖拽定位              | ◇    | 依赖页面预览交互（015 已推迟的部分）                         |
| PDF       | OCR（扫描件可搜索）                  | ◇    | tesseract.js，语言包经 model-core 按需下载                   |
| PDF       | PDF → 文本 / Markdown                | ◇    | pdfjs 文本层；为 AI 摘要做输入                               |
| 视频      | 压缩 / 分辨率                        | ✅   | video-compress / video-resize（mediabunny）                  |
| 视频      | 画面裁剪（拖拽定位）                 | ▶    | 007 已有设计方向                                             |
| 视频      | 剪切时间段 / 转 GIF / 提取音频       | ▶    | mediabunny + WebCodecs                                       |
| 音频      | 转码 / 压缩 / 音量标准化             | ◇    | WebCodecs AudioEncoder                                       |
| 音频/视频 | 语音转字幕（SRT）                    | ◇    | Whisper（transformers.js，WebGPU）；本地 AI 的杀手级场景     |
| 数据      | CSV / Excel 查看、筛选、转换         | ○    | DuckDB-Wasm；验证「数据」类是否有需求                        |
| 数据      | 表格脱敏（手机号 / 身份证）          | ○    | 规则 + 本地正则；隐私价值高                                  |
| AI        | 本地聊天                             | ✅   | ai-chat（Labs）                                              |
| AI        | 文档摘要 / 问答                      | ○    | 依赖 PDF → 文本与本地 LLM；AI 的角色是组织能力，不是聊天入口 |

**明确不做**：Office ↔ PDF（LibreOffice Wasm 过大）、依赖 AGPL 库的功能、去除他人水印这类有侵权用途的工具、纯文本小工具（Base64、JSON 格式化之类的工具导航站内容）。

### 6.3 首批工作流（018 内置模板 / 019 自定义）

工作流是平台价值的试金石。先用这三条跑通，全部由已有或「下一批」能力组成：

1. **电商商品图**：HEIC→JPG → 抠图 → 白底统一比例 → 缩放 1200px → WebP → 清除 EXIF → ZIP
2. **对外发送前清理**：图片清 EXIF + PDF 清元数据 + 可选加水印 → ZIP
3. **扫描件归档**：图片 → PDF → OCR → 压缩 → 加页码

## 7. 平台路线（建议顺序）

| 编号 | 切片                                                                                                                                       | 解锁什么                                                               | 对应战略阶段          |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- | --------------------- |
| 017  | Pro 授权 + 预设                                                                                                                            | 第一笔收入；参数契约（zod）与离线 ES256 验签                           | 4（提前的最小商业化） |
| 018  | 工作流引擎 + 5 个图片场景模板（含图片领域的 headless 能力）                                                                                | 兑现首页承诺；模板免费运行                                             | 2                     |
| 019  | **Local Runtime MVP + 内置 MCP**（Bun CLI / Docker 托管 Studio、目录白名单、原生 FFmpeg + whisper.cpp + Ollama 代理、内置对外 MCP Server） | 突破浏览器算力/内存上限；打通“本地 AI 多媒体自动化”与自托管/Agent 获客 | 2 + 5（合并原 020）   |
| 020  | 自定义工作流编辑器（Pro，复制模板编辑、增删排序步骤、保存、JSON 导入导出）                                                                 | 一次覆盖 Browser 与 Local Runtime 双端的 Pro 核心价值                  | 2                     |
| 021  | Tauri v2 桌面客户端（封装 Studio + Local Runtime、托盘、全局快捷键、右键菜单、文件夹监听）                                                 | 面向非技术创作者/卖家双击即用；解锁桌面 Pro 自动化                     | 3                     |
| 022  | 文件工作区首页（先拖文件/目录、再选动作）                                                                                                  | 从「工具列表」变成「工作空间」                                         | 2                     |
| 023  | 运行时权限强制 + 插件沙箱 + 外部 MCP 节点消费（v2）                                                                                        | 为第三方插件与外部本地能力建立信任与互通基础                           | 3                     |
| 024  | 插件 SDK & 引擎适配器模板公开 + 文档站                                                                                                     | 外部开发者 15 分钟接入新能力/引擎                                      | 3                     |
| 025  | Hub（能力与引擎目录、安装、评分）                                                                                                          | UGC 生态                                                               | 4                     |
| 026+ | 自然语言 → 工作流；WebMCP                                                                                                                  | AI 组织能力                                                            | 5                     |

工具切片（6.2 的 ▶ 项）与平台切片**交替进行**：每做完一个平台切片，就用 1–2 个新工具验证它。例如 018 之后先做 HEIC→JPG，并直接按 headless 契约写。

## 8. 工程最佳实践

- **切片小而完整**：一个 spec 只解决一件事，合并时可用、可验证；不留半成品开关。
- **契约先行**：manifest、worker 协议、optionsSchema、导出格式都先定义 zod schema 与版本号，再写实现；外部数据（存储、导入文件、API 响应）一律先校验再使用。
- **Worker 只说错误码**：本地化在 UI 层（016 约定）。
- **延迟抽象**：第二次复用时才抽共享包；不为「架构完整」建空包（战略文档第十七节）。
- **依赖审查**：新依赖先确认许可证、体积、是否能在 Worker 中运行、是否有网络行为。
- **性能预算**：Studio 首屏 JS 不因新增工具而增长（路由级代码分割）；大模型只按需下载并缓存。
- **跨浏览器**：Chrome 为基线；Firefox、Safari 的差异写进 browser-verification，不静默降级。
- **文档即交接**：spec 要写到「另一个 AI 或开发者冷启动也能实现」的程度。

## 9. 商业化边界

- **免费永远包含全部本地处理能力**：不限文件大小、不限批量、不加水印、不限次数。
- **Pro 为效率与组织付费**：无限预设（017）、工作流（019）、自动化与 Agent 高级工具（020+）、未来可选的云端增强。
- **Developer / Team** 按战略文档第十二节，待生态出现后再设计。
- 定价与门槛调整必须回到本节检查：凡是「让免费用户处理不了文件」的方案一律否决。

## 10. 衡量

- **北极星**：Weekly Successful Local Jobs（每周成功完成的本地任务数）。前提是 010 统计管线落地。
- **激活**：60 秒内完成第一次处理。
- **复用**：使用预设 / 工作流完成的任务占比（017、019 之后新增，衡量 Pro 价值是否成立）。
- **质量**：各插件处理成功率、崩溃率、各浏览器兼容度。
- **生态**（023 之后）：第三方插件数、从模板到跑通的时间。

## 11. 已拍板的决定（2026-09-29；2026-12-10 修订）

1. **~~010 统计先于 018~~（2026-10-01 调整，2026-12-10 再次重排）**：`018` 与 `010-min` 均已落地。按 ADR-003，2 周浏览器版冷启动与 **`019-local-runtime-mvp`** 并行推进；自定义工作流编辑器顺延为 `020`（双端共享），原独立 `020 (@dabang/mcp)` 合并进 `019` 内置 MCP Server。
2. **双轨漏斗与交付顺序（2026-12-10，ADR-003）**：`dabang.dev` 做纯营销官网与能力目录，`app.dabang.dev` 保留浏览器零安装体验入口；Native 侧先交付自托管 Local Runtime（Bun CLI / Docker 托管 Studio），跑通后再用 Tauri v2 套壳桌面端。
3. **开源范围（2026-12-10 调整为 Open-Core）**：开源 Local Runtime 内核、引擎适配器、`plugin-sdk` 与 `workflow-core`（赢得自托管与开发者社区可审计信任）；自定义工作流编辑器（020）、文件夹监听自动化与后续 Tauri 桌面高级特性继续用 017 离线 ES256 License 变现。
4. **付费界线（2026-10-01 延续）**：内置场景模板与单次本地处理永久免费（含 Local Runtime 基础多媒体能力）；自定义工作流（020）、批量自动化/目录监听与桌面高级特性为 Pro；017 单工具预设保持免费 1 个 / Pro 不限。
5. **首批 Native 必杀场景与引擎策略（2026-12-10）**：v1 聚焦「本地 AI 多媒体自动化流水线」（原生 FFmpeg + whisper.cpp 字幕 + 本机 Ollama / LM Studio 翻译与摘要 + 目录批处理），采用分层混合供应（重服务只探测对接、核心二进制 PATH 优先+按需静态包、Docker 预装镜像）。
6. **图片浏览器工具补齐**：HEIC→JPG → 多格式互转 → 裁剪 / 白底统一比例，按冷启动反馈穿插推进，全部遵循 headless `Capability` 契约。
