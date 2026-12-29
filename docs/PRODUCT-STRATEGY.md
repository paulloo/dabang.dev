# Dabang Local 产品战略与评估总纲 (Product Strategy)

**文档版本：** v1.0  
**制定日期：** 2026-12-29  
**适用范围：** `Dabang.dev` Monorepo — Dabang Local 产品线  
**状态：** 评估完成，待决策审批（本阶段未实施代码重构）

---

## 1. 新产品定位与战略演进

### 1.1 一句话定位

- **英文定位：** **Dabang Local — The Local Execution Engine for AI Agents.**
- **中文定位：** **面向 AI Agent 的本地执行引擎与专业能力平台。**
- **核心价值主张：** 让 AI Agent 不必重复编写、调试脆弱的临时脚本，而是直接发现、调用并组合经过验证的确定性本地执行能力。
- **终极分工：** **大模型负责理解、推理与决策；Dabang Local 负责高效、可靠、安全地在用户本机执行与交付可验证产物。**

### 1.2 与现有 ADR-003 / ADR-004 的战略衔接

通过盘点仓库实际代码发现，Dabang Local 并非停留在“纯浏览器 GUI 工具箱”阶段——在过去数月通过 `spec 017`–`021` 与 [ADR-003](./adr/003-local-runtime-platform.md)、[ADR-004](./adr/004-ai-first-workflow-harness.md)，团队已经完成了从浏览器工具箱向 **AI-First Local Workflow Harness** 的关键跃迁（已发布 `dabang@0.1.4` npm 包、内置 MCP Server、Agent Skill、Recipe v2 DAG 引擎与离线 ES256 授权基础设施）。

本次战略调整并非推翻 ADR-003/004，而是完成**商业化聚焦与产品形态收敛**：

| 维度         | 原有演进路线（ADR-004）                                  | 新战略调整（v1.0）                                                              | 变化本质                                                       |
| ------------ | -------------------------------------------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| 核心叙事     | AI-First Local Workflow Harness（偏工作流编排框架）      | **The Local Execution Engine for AI Agents**（偏开箱即用的专业能力平台）        | 从“卖编排语法”转向“卖确定性专业能力”                           |
| 调用门槛     | 需编写/编译 Recipe v2 YAML 再执行                        | **双入口：单能力直调（CLI/MCP） + Recipe DAG 组合**                             | 大幅降低单步任务的 Agent Token 与认知成本                      |
| 能力组织     | 分散在 12 个浏览器插件 + 8 个内置能力 + 5 个 CLI Adapter | **统一能力套件（Capability Kits：PDF / Image / QA / …）**                       | 一次开发，同时服务 CLI / MCP / Skills / Local API / Studio UI  |
| 商业化抓手   | 单一 Pro 档位（Watch Folder / Cron / 无限保存 Recipe）   | **免费底座 + 独立专业能力套件买断授权（如 PDF Pro $19–39）+ 组合包**            | 从“靠后台自动化变现”升级为“靠已验证付费需求的高频专业能力变现” |
| 图形界面角色 | 主产品入口 + `/review/<jobId>`                           | **保留作为零安装获客漏斗（`app.dabang.dev`）与人机验收面（`/review/<jobId>`）** | UI 不再锁死业务逻辑，成为差异化复核优势                        |

---

## 2. 目标用户优先级

1. **P1 — AI 编程与独立开发者**：Claude Code、Codex、Cursor、OpenCode、OpenClaw、Vibe Coding 开发者及小型团队。高频刚需：文档/PDF 解析与处理、前端视觉回归与截图验证、图片资产优化、确定性 CLI/MCP 工具链。
2. **P2 — AI 自动化与 RAG 开发者**：MCP 开发者、n8n/工作流开发者、企业私有化 Agent/RAG 工程师。高频刚需：零上传本地隐私处理、标准化 JSON 输入输出、批处理与错误恢复。
3. **P3 — 垂直行业专业用户**：跨境电商卖家、内容创作者、SEO/建站服务商、法务/财务/行政文档处理人员及强隐私组织。

---

## 3. 项目负责人评估总结（回答 7 个核心问题）

以下结论全部基于对当前仓库代码、221 个测试文件与真实构建链路的逐项审计（详见证据见各分册文档）：

### Q1：当前项目有多少能力可以直接复用？

**约 65%–70% 的核心底座与能力代码可直接复用**，包括：

- **执行底座（可直接复用，~85% 就绪）**：`apps/local-runtime` 的 `WorkspaceGuard`（规范路径防逃逸）、`TrustStore`（SHA-256 信任锁定）、`spawnSafe`（禁 shell 注入与超时/取消清理）、`JobManager`（异步队列、取消、SSE、`.dabang-job.json` 持久化、局部重跑）、`DabangMcpServer`（stdio + Streamable HTTP）、`skill-installer`、离线 ES256 验签与 Creem 支付闭环。
- **工作流与引擎层（~80% 就绪）**：`packages/workflow-core` 的 Recipe v2 DAG 静态校验器（`<50ms` 零 Token 报错修复）与运行器；`packages/local-engines` 的 8 个原生能力 + 5 个内置声明式 CLI Adapter（`qpdf`、`ocrmypdf`、`imagemagick`、`pandoc`、`tesseract`）。
- **业务纯逻辑（需提取解耦，~75% 可复用）**：`plugins/pdf-toolkit/src/lib/*` 中基于纯 `pdf-lib`（零 DOM 依赖、26 个测试文件）的合并/拆分/重组/旋转/插空白页/水印/页码逻辑；`plugins/image-privacy` 纯字节级 EXIF 清除；`plugins/image-optimize` Rust/Wasm 缩放与 WebP 编码；`packages/local-engines` 的 FFmpeg/Whisper/Ollama 管线。
- 详细统计见 [CURRENT-STATE-ASSESSMENT.md](./CURRENT-STATE-ASSESSMENT.md) 与 [CAPABILITY-INVENTORY.md](./CAPABILITY-INVENTORY.md)。

### Q2：现有架构是否适合向 Agent 原生平台演进？

**适合，但存在 5 个结构性卡点必须先打通：**

1. **缺少单能力直调接口**：CLI 只能跑 Recipe（无 `dabang pdf merge` / `dabang exec <cap>`）；MCP 仅自动暴露 8 个硬编码原生能力，5 个声明式 Adapter 能力未暴露为独立 MCP Tool。
2. **双执行路径重复**：`apps/local-runtime/src/jobs/runner.ts`（611 行）与 `harness/registry.ts`（839 行）重复维护了原生能力执行逻辑。
3. **不支持 N-to-1 批处理（`batch: "all"` / `file-set`）**：`JobManager` 目前只能逐文件循环，导致 `pdf.merge`（多文件合一）、`qa.diff`（双图对比）无法在现行 DAG Runner 中直接运行。
4. **纯核心逻辑滞留在 React 插件包内**：`pdf-toolkit` 核心在 `plugins/` 下；`packages/local-engines` 甚至反向依赖 `plugins/image-optimize` 和 `plugins/image-privacy`。
5. **授权模型为单一全局 Pro 开关**：当前 ES256 JWS 仅支持单 `productId` 的 `free | pro` 二元切换，尚不支持按能力套件（`pdf-pro` / `image-pro` / `bundle-pro`）分模块授权。

- 详细 9 维差距分析见 [TARGET-ARCHITECTURE.md](./TARGET-ARCHITECTURE.md)。

### Q3：哪些功能应该保留、提取、重构或淘汰？

- **KEEP（保留）**：`WorkspaceGuard`、`TrustStore`、`spawnSafe`、`DabangMcpServer`、Recipe v2 静态校验器、`skill-installer`、Creem+ES256 支付验签基础设施、`Studio /review/<jobId>`、`qpdf`/`ocrmypdf`/`imagemagick`/`pandoc`/`tesseract` 适配器。
- **EXTRACT（提取为独立能力模块）**：从 `plugins/pdf-toolkit/src/lib/` 提取 `@repo/kit-pdf`（纯 Node/Bun/Browser 可用）；从 `plugins/image-privacy` 与 `plugins/image-optimize` 提取纯能力进入 `@repo/kit-image` 消除反向依赖。
- **REFACTOR（重构实现）**：合并 `jobs/runner.ts` 到 `harness/registry.ts`；扩展 `JobManager` 支持 `batch: "all"` (`file-set`)；统一 CLI/MCP 能力发现与直接调用；将 ES256 License 扩展为 `entitlements[]` 套件授权；剥离 npm 包中强制内嵌的完整 Studio UI 静态资源以瘦身。
- **REPLACE / FIX（修复或替换）**：补齐 `local-http` 声明式适配器真实执行器（当前仅有 Schema 无执行分支）；修复 `local-runtime.Dockerfile` 中 Debian `ffmpeg` 的 GPL 许可证标注错误。
- **REMOVE（淘汰/归档）**：彻底下线已标记 `deprecated` 的 `plugins/ai-chat`；将仓库内无关的 SaaS 模板线（`apps/api`、`apps/app`、`apps/email`、`db/`）与 Dabang Local 构建/发布链路隔离或拆仓。
- **BUILD（新建）**：`dabang exec` / Kit 子命令直调层、PDF Kit 补全能力（信息提取/文本表格抽取/脱敏/压缩/差异对比）、A/B Benchmark 自动化套件、后续 `QA Kit`、按需模块安装器。
- 完整清单见 [CAPABILITY-INVENTORY.md](./CAPABILITY-INVENTORY.md)。

### Q4：是否有必要全面重构，依据是什么？

**完全没有必要全面重构（明确否决方案 D），推荐采用方案 B（架构分层重构）。**

- **依据 1（沉没资产高质量）**：现有运行时和工作流核心已有 31 个测试文件 / 206 个单元测试全部 2 秒内通过（全仓 221 个测试文件），且已经历安全加固（`hardening.test.ts` 14 项安全用例，覆盖符号链接逃逸、Host 头劫持、SVG/HTML 沙箱、参数注入）。
- **依据 2（发布与支付链路已跑通）**：`dabang@0.1.4` npm OIDC 自动发布流、Node 20+/Bun 1.3+ 双兼容打包、Creem 结账与 Cloudflare Worker 离线签名链路均已上线验证。
- **依据 3（改造成本可控）**：采用方案 B 仅需约 3–4 周即可完成核心解耦、单能力直调、PDF Kit 封装与按套件授权改造；全面重构将浪费 3–6 个月重新踩一遍已解决的安全、打包与协议坑，严重违背“不为架构完美推迟发布”的战略边界。
- 详细对比见 [REFACTORING-PROPOSAL.md](./REFACTORING-PROPOSAL.md)。

### Q5：第一个值得开发和销售的能力模块是什么？

**首选 `PDF Kit (PDF Pro)`（加权得分 8.90 / 10）**，高于 `Image Kit`（7.93 / 10）与 `QA Kit`（6.98 / 10）。

- **为什么选 PDF Kit**：① 市场付费意愿最强且被 Adobe Acrobat / Docparser / Smallpdf 充分验证，强隐私刚需（合同、发票、财务/法务文件）；② 现有代码复用极高（纯 `pdf-lib` 26 个测试文件 + 已有 `qpdf`/`ocrmypdf`/`tesseract` 适配器）；③ AI Agent 调用痛点极深（临时写 Python 处理加密/旋转/扫描/中文 PDF 极易失败且耗 Token），Benchmark 优势最显著；④ 零原生依赖即可覆盖 70% 核心能力，Win/Mac/Linux 维护成本最低。
- **为什么暂不选其他**：`Image Kit` 在开发者侧免费替代品多（`sharp`/Pillow），单卖差异化弱，适合作为免费展示层 + 第二款付费套件；`QA Kit` 虽然客单价高且切中 Vibe Coding 痛点，但当前仓库零代码基础且依赖重型 Playwright/Chromium，作为首期 MVP 交付风险过大，排在第二/三顺位。
- 详细加权打分与 MVP 范围见 [MVP-PLAN.md](./MVP-PLAN.md)。

### Q6：如何用最少代码完成完整商业闭环？

利用现有 **Creem + Cloudflare Worker + 离线 ES256 JWS** 基础设施，仅需 **< 200 行增量代码** 即可跑通“安装 → 免费试用 → 触发 Pro 能力引导购买 → 离线激活 → 解锁”完整闭环：

1. 在 `apps/studio/worker/pro-routes.ts` 将单 `productId` 改为 `productCatalog` 映射表（支持 `pdf-pro` / `bundle-pro` 签发含 `entitlements: string[]` 的 ES256 JWS v2，向后兼容 v1）。
2. 在 `apps/local-runtime/src/license/offline-verify.ts` 新增 `hasEntitlement(status, "pdf-pro")`，CLI/MCP 未授权时返回结构化错误码 `license_required` + 购买链接与离线激活命令 `dabang license import --token <jws>`。
3. 将 `PDF Kit` 免费基础操作（`info` / `merge` / `split` / `extract-text`）纳入免费层，将专业能力（`ocr` 批处理、`redact` 脱敏、`extract-tables`、`compress` 智能压缩、`diff` 对比、`watermark`/`page-numbers` 批处理）设为 `pdf-pro` 授权模块（$19–29 首发早鸟买断价）。

- 详细闭环设计见 [COMMERCIALIZATION-PLAN.md](./COMMERCIALIZATION-PLAN.md)。

### Q7：哪些技术、市场及维护风险需要提前解决？

1. **MIT 开源与付费模块边界冲突（最高商业风险）**：当前仓库与 `dabang` npm 包为 MIT 协议，若 Pro 业务逻辑直接放进 MIT 包中，任何人可合法移除校验行免费分发。**对策**：必须明确 Open-Core 边界——Core Runtime/协议/基础能力保持 MIT，Pro Kit 独立为商业源码/闭源分发包（独立仓库或私有包构建产物），仅通过统一 Capability SPI 加载。
2. **Docker 镜像与外部工具许可证合规风险（法律风险）**：`infra/docker/local-runtime.Dockerfile` 将 Debian `apt install ffmpeg` 标注为 `LGPL-2.1+`，但 Debian 默认构建启用了 `--enable-gpl`（`libx264`/`libx265`）；此外 `pandoc` 为 GPL-2.0+。**对策**：禁止将 GPL 二进制打包进商业分发物，坚持外部子进程调用策略，并立即修正 Docker 镜像许可证标签。
3. **跨平台验证盲区（维护风险）**：当前 CI 仅在 `ubuntu-latest` 运行，Windows/macOS 缺乏自动化冒烟测试，且 `spawnSafe` 禁止 `.cmd/.bat` 在 Windows 上可能影响部分第三方 CLI。**对策**：MVP 阶段在 GitHub Actions 增加 Windows/macOS 矩阵测试，并优先保证 PDF Kit 核心纯 JS 零二进制依赖。
4. **“薄封装”同质化风险（市场风险）**：若只做 `qpdf` 的简单参数转发，容易被 Agent 直接调 `qpdf` 替代。**对策**：在 PDF Kit 中交付**复合确定性能力**（如自动检测是否扫描件再决定 OCR、结构化 JSON 表格/字段抽取、自动脱敏+坐标报告、语义差异报告 + Studio `/review/<jobId>` 可视化复核）。

---

## 4. 战略边界（当前阶段明确不做）

- **不同时开发多个能力套件**：集中资源把 `PDF Kit` 做到真实 Benchmark 验证与首笔付费收入。
- **不建设庞大 Skills 商城或云端托管平台**：Skills 仅作为开源发现与编排入口，不单独售卖提示词。
- **不自研大模型、不维护通用聊天应用**：彻底淘汰 `plugins/ai-chat`。
- **不复制 Adobe Acrobat 全套 GUI 编辑器**：GUI 聚焦于轻量零安装试玩与 `/review/<jobId>` 交互验收。
- **在验证付费意愿前不投入复杂企业级授权/SSO/浮标服务器**：沿用现有 Creem + 离线 ES256 JWS。
- **不发布未经公开 Benchmark 验证的 Token 节省营销承诺**。

---

## 5. 文档索引

| 文档                                                         | 对应任务               | 核心内容                                                                             |
| ------------------------------------------------------------ | ---------------------- | ------------------------------------------------------------------------------------ |
| [CURRENT-STATE-ASSESSMENT.md](./CURRENT-STATE-ASSESSMENT.md) | 任务一：现状盘点       | 架构、功能成熟度、UI 耦合、依赖、CLI/MCP/Skills、跨平台、CI/测试、技术债与许可证审计 |
| [CAPABILITY-INVENTORY.md](./CAPABILITY-INVENTORY.md)         | 任务二：现有能力分类   | 全仓模块 `KEEP / EXTRACT / REFACTOR / REPLACE / REMOVE / BUILD` 逐项分级             |
| [TARGET-ARCHITECTURE.md](./TARGET-ARCHITECTURE.md)           | 任务三：架构差距分析   | 9 项架构差距评估、四层目标架构、Kit 契约、权限与模块化授权设计                       |
| [REFACTORING-PROPOSAL.md](./REFACTORING-PROPOSAL.md)         | 任务五：重构与迁移方案 | 方案 A/B/C/D 对比、方案 B 详细分层演进路线与风险缓解                                 |
| [MVP-PLAN.md](./MVP-PLAN.md)                                 | 任务四 + 第九节        | 首选商业模块加权打分、PDF Kit MVP 规格与 10 项验收清单                               |
| [BENCHMARK-SPEC.md](./BENCHMARK-SPEC.md)                     | 第十节                 | A/B 组对照测试协议、5 个真实 PDF 任务、指标采集与公开披露规范                        |
| [COMMERCIALIZATION-PLAN.md](./COMMERCIALIZATION-PLAN.md)     | 第七节 + 商业闭环      | 免费/付费边界、定价策略、Open-Core 知识产权边界与最小代码变现路径                    |
