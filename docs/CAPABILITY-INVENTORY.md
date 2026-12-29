# Dabang Local 现有能力分类清单 (Capability Inventory)

**评估日期：** 2026-12-29  
**对应任务：** 评估书任务二（现有能力分类）

分类标准：

- **KEEP**：直接保留，无须重大修改。
- **EXTRACT**：提取核心逻辑为独立、无 UI 依赖的能力模块。
- **REFACTOR**：保留核心业务价值，重构内部架构或接口以匹配目标架构。
- **REPLACE**：更换不适合新架构的技术实现或修复实质性空壳实现。
- **REMOVE**：已不符合新战略方向，建议淘汰或从主构建链路剥离。
- **BUILD**：新战略明确需要但当前仓库缺失的模块。

---

## 1. 运行时核心与基础设施 (`apps/local-runtime` & `packages/workflow-core` & `packages/local-engines`)

| 模块 / 文件                                                 | 分类         | 判断依据                                                                                                                                                                                                         | 预估工作量     | 风险 | 影响范围                                 |
| ----------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ---- | ---------------------------------------- |
| `WorkspaceGuard` (`security/workspace-guard.ts`)            | **KEEP**     | 已完整覆盖 canonical `realpath` 隔离、防符号链接/循环逃逸、Windows 大小写处理、`.dabang` 写保护，14 项安全测试验证                                                                                               | 0 天           | 低   | 全运行时文件安全                         |
| `TrustStore` (`security/trust-store.ts`)                    | **KEEP**     | SHA-256 + 源路径绑定信任库，默认拒绝未授权第三方适配器，设计完备                                                                                                                                                 | 0 天           | 低   | 第三方适配器执行安全                     |
| `security/auth.ts` (Token + Anti-DNS-Rebinding)             | **KEEP**     | 256-bit 会话令牌、Host/Origin 校验、精细化 SSE/下载查询参数白名单                                                                                                                                                | 0 天           | 低   | Local HTTP API 与 MCP HTTP               |
| `spawnSafe` (`local-engines/src/process.ts`)                | **KEEP**     | 禁 shell 注入、AbortSignal、超时与 SIGTERM/SIGKILL 清理；仅需补充文档/策略说明 Windows 原生可执行文件约束                                                                                                        | 0.5 天         | 低   | 所有 CLI 适配器                          |
| `validateRecipe` & `runRecipeDag` (`workflow-core`)         | **KEEP**     | `<50ms` 零 Token 静态校验、Kahn 拓扑排序、机器可读 `diagnostics`、条件执行与局部重跑均已完备                                                                                                                     | 0 天           | 低   | Recipe v2 编排层                         |
| `skill-installer.ts` & `skills/dabang/`                     | **REFACTOR** | 安装器架构完备（Claude/Codex/Cursor/`~/.agents`）；需同步更新 Skill 文档以优先引导单能力直调（`dabang exec` / Kit 子命令）+ Recipe 组合                                                                          | 1–2 天         | 低   | Agent 发现与调用成功率                   |
| `JobManager` (`jobs/manager.ts`)                            | **REFACTOR** | 异步队列、取消、SSE、`.dabang-job.json`、局部重跑极佳；**必须扩展支持 `batch: "all"` (`file-set`) 以支持 N-to-1 操作（如 PDF 合并、双图对比）**，并增加统一执行统计字段（`inputBytes`/`outputBytes`/`warnings`） | 3 天           | 中   | 所有批处理与多输入能力                   |
| `jobs/runner.ts` + `harness/registry.ts`                    | **REFACTOR** | **消除双执行路径重复**：将 `runner.ts` 的 611 行硬编码分支统一收敛到 `CapabilityRegistry` + `harness/registry.ts`，实现一次注册供 CLI/MCP/API/Recipe 共用                                                        | 3–4 天         | 中   | 全部原生能力执行路径                     |
| `cli.ts` & `config.ts`                                      | **REFACTOR** | 保留现有 14 个子命令；**新增直调语法** `dabang exec <cap-id>` 及套件子命令（如 `dabang pdf <action>`），提供标准化 JSON 信封与明确退出码（`0/1/2/3/4`）                                                          | 3 天           | 低   | 开发者与 Agent CLI 体验                  |
| `mcp/server.ts` & `mcp/registry-bridge.ts`                  | **REFACTOR** | MCP 协议层保留；重构 `registry-bridge.ts` 动态从 `CapabilityRegistry` 暴露所有受信任 Kit 与内置声明式能力，消除仅暴露 8 个硬编码能力的限制                                                                       | 2–3 天         | 中   | Claude/Cursor/Codex MCP 接入             |
| `license/offline-verify.ts` + `studio/worker/pro-routes.ts` | **REFACTOR** | 保留 Creem + 离线 ES256 JWS 架构；将二元 `free \| pro` 升级为 `entitlements: string[]`（如 `pdf-pro`, `image-pro`, `bundle-pro`），向后兼容 v1 Token                                                             | 2 天           | 中   | 所有商业化套件授权校验                   |
| `automation/*` (`Watch Folder` + `Cron`)                    | **KEEP**     | 已完成且含幂等账本与防循环保护，归入 Pro 自动化增值特性保留，当前 MVP 阶段不追加开发                                                                                                                             | 0 天           | 低   | Pro 自动化用户                           |
| `engines/download-manager.ts`                               | **REFACTOR** | 现有下载器仅硬编码 `whisper-cpp`；后续重构为通用 `Dependency & Kit Manager`，支持按需下载模型/可分发二进制与校验                                                                                                 | 3–5 天（二期） | 中   | 模块化安装与包体控制                     |
| `local-http` 适配器执行路径                                 | **REPLACE**  | 当前仅存在 Schema 定义而无真实执行分支（调用直接报错）；需在 `local-engines` 补齐真实的受限 loopback HTTP 执行器与探测逻辑，或暂从公开 Schema 隐藏直至实现                                                       | 2 天           | 中   | 本地 HTTP 服务集成（ComfyUI/FastAPI 等） |
| `scripts/build-npm.ts` (npm 打包脚本)                       | **REFACTOR** | 当前把完整 `apps/studio/dist` 强制打入 `dabang` 包；拆分为轻量核心 CLI/MCP 包 + 可选按需 Studio UI 静态资源（或独立 `@dabang/studio-ui` 包）                                                                     | 2 天           | 低   | npm 安装速度与 CI 体积                   |

---

## 2. 现有能力与声明式适配器

| 能力 / 适配器                                                       | 分类        | 判断依据                                                                                                                                                                  | 预估工作量              | 风险 | 影响范围                   |
| ------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ---- | -------------------------- |
| `qpdf.adapter.yaml` (`linearize`, `extract-pages`, `decrypt`)       | **KEEP**    | Apache-2.0、参数带严格正则白名单、零注入风险，直接作为 PDF Kit 的原生增强引擎                                                                                             | 0.5 天（纳入 Kit 注册） | 低   | PDF Kit                    |
| `ocrmypdf.adapter.yaml` (`add-text-layer`)                          | **KEEP**    | MPL-2.0 外部调用安全，已搭配 `pdf-ocr-optimize.recipe.yaml`，作为 PDF Pro OCR 引擎                                                                                        | 0.5 天                  | 低   | PDF Kit                    |
| `tesseract.adapter.yaml` (`ocr-text`, `ocr-tsv`)                    | **KEEP**    | Apache-2.0，支持图片 OCR 纯文本与 TSV 置信度框，服务 PDF/Image Kit                                                                                                        | 0.5 天                  | 低   | PDF / Image Kit            |
| `imagemagick.adapter.yaml` (`convert`, `to-jpeg`, `watermark-text`) | **KEEP**    | 已做好防 `@` 文件读取与 `%`/`\` 转义注入正则加固，直接服务 Image Kit                                                                                                      | 0 天                    | 低   | Image Kit                  |
| `pandoc.adapter.yaml` (`to-markdown`)                               | **KEEP**    | 开启 `--sandbox`，GPL 仅通过用户本机子进程调用，服务未来 Document Kit                                                                                                     | 0 天                    | 低   | Document Kit (P1)          |
| `ffmpeg.*` + `whisper.transcribe` + `llm.*` (6 个内置能力)          | **KEEP**    | 成熟度高、测试充分，保留为开源免费媒体/AI 能力，暂不作为首个付费商业模块投入                                                                                              | 0 天                    | 低   | Video / Audio Kit (P1)     |
| `image.strip-exif` & `image.optimize-wasm`                          | **EXTRACT** | 当前由 `packages/local-engines` 反向导入 `plugins/image-privacy` 与 `plugins/image-optimize`；提取纯逻辑到 `packages/kit-image`（或 `packages/image-core`），反转依赖方向 | 2 天                    | 低   | Image Kit 与浏览器插件共享 |

---

## 3. 浏览器插件与前端应用 (`plugins/*` & `apps/*`)

| 模块                                                                                | 分类                                            | 判断依据                                                                                                                                                        | 预估工作量                | 风险 | 影响范围                                  |
| ----------------------------------------------------------------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ---- | ----------------------------------------- |
| `plugins/pdf-toolkit`                                                               | **EXTRACT**                                     | 26 个测试文件；`src/lib/` 中的合并、拆分、重组/旋转/插页、水印、页码纯 `pdf-lib` 逻辑提取为 `@repo/kit-pdf` 核心，同时供 CLI/MCP/API 与 Studio 浏览器插件复用   | 3–4 天                    | 低   | **首期 MVP (PDF Kit)** 与 Studio PDF 工具 |
| `plugins/image-optimize`, `image-privacy`                                           | **EXTRACT**                                     | 将 Rust/Wasm 封装与纯 TS 字节级 EXIF 剥离提取至共享能力层，消除 `local-engines -> plugins/*` 反向依赖；Rust/Wasm 补充 CI 构建任务                               | 2–3 天                    | 中   | Image Kit 与 Studio                       |
| `plugins/image-convert`, `image-resize`, `image-watermark`, `image-adjust`          | **KEEP**（二期 EXTRACT）                        | 在 `app.dabang.dev` 浏览器零安装漏斗中运行良好；二期做 Image Pro 时再统一抽离无头 Node/Wasm 逻辑                                                                | 0 天（MVP 期）            | 低   | Studio 浏览器获客漏斗                     |
| `plugins/background-remover`, `image-mosaic`, `packages/segment-core`, `model-core` | **KEEP**（二期评估）                            | 依赖 `onnxruntime-web`；二期如纳入 Image Pro 无头执行，需切换或并行支持 `onnxruntime-node`                                                                      | 0 天（MVP 期）            | 中   | Studio AI 图片工具                        |
| `plugins/video-compress`, `video-resize`, `packages/video-core`                     | **KEEP**                                        | 绑定 WebCodecs / `mediabunny`（MPL-2.0），作为浏览器端轻体验保留；Native 端由 `ffmpeg` 覆盖                                                                     | 0 天                      | 低   | Studio 视频工具                           |
| `plugins/ai-chat`                                                                   | **REMOVE**                                      | 已在 `package.json` 标记 `deprecated`；与 Ollama/LM Studio 正面撞车、非“确定性执行”定位、增加 `@mlc-ai/web-llm` 依赖与维护噪音                                  | 0.5 天                    | 极低 | 从 Studio 路由与依赖中彻底移除            |
| `apps/studio`（含 `/review/<jobId>` 与 `/pro`）                                     | **KEEP**                                        | 承担两大不可替代角色：① `app.dabang.dev` 零安装试玩与获客入口；② Agent 执行后的可视化人机复核面（`/review/<jobId>`）与 Pro 激活页                               | 1 天（适配 Kit 授权展示） | 低   | 用户转化与人机验收体验                    |
| `apps/web`（营销官网）                                                              | **KEEP**                                        | 面向开发者的产品官网，后续更新定位文案为“The Local Execution Engine for AI Agents”并展示 Benchmark 与 PDF Pro                                                   | 1–2 天                    | 低   | 获客与转化                                |
| `apps/api`, `apps/app`, `apps/email`, `db/`                                         | **REMOVE**（从 Dabang Local 主工作区隔离/归档） | 早期 SaaS 脚手架与 Landing Admin，与 Dabang Local 本地执行引擎无关，但拖慢全仓 `bun install`、`tsc --build` 与 CI 认知负担；建议独立分支/归档或移出默认构建任务 | 1 天                      | 低   | 仓库维护效率与贡献者上手成本              |

---

## 4. 新战略缺失模块 (`BUILD`)

| 模块                                                                                                                  | 分类      | 定位与职责                                                                                                                    | 优先级                | 预估工作量 | 风险                                      |
| --------------------------------------------------------------------------------------------------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------- | ---------- | ----------------------------------------- |
| **Unified Capability Kit SPI & CLI Direct Exec** (`dabang exec` + `dabang pdf ...`)                                   | **BUILD** | 统一静态/动态能力注册协议、套件元信息、直接子命令路由与标准化 JSON 执行信封（状态、错误码、产物列表、字节/耗时统计）          | **P0 (MVP)**          | 4–5 天     | 低                                        |
| **PDF Kit 补全能力** (`pdf.info`, `pdf.extract-text`, `pdf.extract-tables`, `pdf.redact`, `pdf.compress`, `pdf.diff`) | **BUILD** | 在提取的 `pdf-lib` 核心之上补齐 AI Agent 最刚需的只读抽取、脱敏、智能压缩与差异比对能力，形成完整可售的 `PDF Pro`             | **P0 (MVP)**          | 6–8 天     | 中（表格抽取与扫描件边界需重点测试）      |
| **A/B Benchmark 自动化框架** (`benchmarks/`)                                                                          | **BUILD** | 可复现对比 A 组（Agent 手写脚本）vs B 组（Agent 调用 Dabang Local），自动记录 Token、调用次数、重试次数、耗时、成功率与质量分 | **P0 (MVP)**          | 3–4 天     | 低                                        |
| **Open-Core Pro Kit 分发与安装机制** (`dabang kit install/list/update`)                                               | **BUILD** | 将付费 Pro 能力包与 MIT 开源底座物理分离，支持模块化按需安装、升级与离线 ES256 授权校验                                       | **P1（MVP 后）**      | 5–7 天     | 中                                        |
| **QA Kit (`QA Pro`)**                                                                                                 | **BUILD** | 网页截图、DOM/控制台/布局溢出检测、像素/视觉回归 Diff、基线管理 + Studio `/review/<jobId>` 可视化对比                         | **P1（第二/三顺位）** | 12–15 天   | 高（Playwright 体积与跨平台字体渲染差异） |
| **Document Kit / Web Kit / Data Kit**                                                                                 | **BUILD** | 分别覆盖办公文档深度抽取、网站技术 SEO 诊断/变化监控、CSV/Excel 清洗脱敏                                                      | **P1–P2**             | 待排期     | 中                                        |
| **跨平台 CI 矩阵（Windows + macOS + Linux）**                                                                         | **BUILD** | 在 `release-npm.yml` 与核心测试流水线加入 Win/Mac 真实环境冒烟验证                                                            | **P0 (MVP)**          | 1–2 天     | 低                                        |
