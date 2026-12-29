# Dabang Local 重构与迁移方案 (Refactoring Proposal)

**评估日期：** 2026-12-29  
**对应任务：** 评估书任务五（制定重构与迁移方案）

---

## 1. 四种候选方案对比评估

| 维度                | 方案 A：渐进式改造                                                 | **方案 B：架构分层重构（推荐）**                                                         | 方案 C：新旧系统并行                              | 方案 D：全面重构                    |
| ------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | ------------------------------------------------- | ----------------------------------- |
| 核心做法            | 保持现有目录和 `runner.ts`，仅在旁边补新命令                       | 保留已验证核心实现，重组为 `Core / Interfaces / Capabilities / Infra` 四层并提取独立 Kit | 新建全新独立 Runtime 仓库，双轨并行逐步迁移旧功能 | 推倒重写 Runtime、DAG、安全层与工具 |
| 复用现有资产比例    | ~85%（但保留技术债）                                               | **~75–80%（清债且零浪费）**                                                              | ~30%（大量重复建设）                              | <15%（抛弃 221 个测试）             |
| 解决 5 大结构性卡点 | ❌ 无法根治 `runner.ts` 重复与 `local-engines -> plugins` 反向依赖 | ✅ 一次根治双执行器、反向依赖、`file-set` 缺失与直调缺失                                 | ✅ 可解决但双倍维护                               | ✅ 可解决但周期过长                 |
| 首期 MVP 上线周期   | 2–3 周（但架构脆弱）                                               | **3–4 周（稳健可商业化）**                                                               | 8–12 周                                           | 16–24 周                            |
| 回归风险            | 低                                                                 | **低–中（由 221 个现有单测护航）**                                                       | 中（双系统状态/配置同步难）                       | 极高（需重踩安全/跨平台/打包坑）    |
| 结论                | 不推荐：短期省力但会锁死多 Kit 商业化                              | **强烈推荐**                                                                             | 不推荐：小团队无法双线维护                        | **坚决否决**                        |

### 为什么坚决否决方案 D（全面重构）？

1. **安全与协议底座已完成最难的 80%**：`WorkspaceGuard`、`TrustStore`、`spawnSafe`、`DabangMcpServer`、Recipe v2 静态校验器、Creem + ES256 离线签名系统均已通过真实测试并发布至 npm（`dabang@0.1.4`）。这些属于耗时极高、边角极多的基础设施，全面重写没有任何业务收益。
2. **核心 PDF/Image 业务算法已经过 26+ 测试文件验证**：`plugins/pdf-toolkit/src/lib/` 中的旋转坐标系处理、跨页对象拷贝隔离、页面范围解析、无损 EXIF 字节手术都是高价值存量资产，直接提取即可复用。
3. **符合战略红线**：评估书第十三节明确规定“不为追求技术架构完美而无限期推迟产品发布”。

---

## 2. 方案 B 详细分层重构设计

### 2.1 目标包结构演进（在当前 Monorepo 内平滑重组）

```text
packages/
├── workflow-core/           # KEEP + 微调：Recipe v2 DAG、Capability/Kit 类型契约、ExecutionEnvelope
├── local-engines/           # REFACTOR：仅保留引擎探测、spawnSafe、声明式 Adapter 加载与执行（移除对 plugins/* 的反向依赖！）
├── kit-pdf/                 # EXTRACT + BUILD（新包）：纯 JS/TS pdf-lib 核心 + pdfjs Node 文本抽取 + qpdf/ocrmypdf 增强适配
├── kit-image/               # EXTRACT（新包）：从 plugins/image-privacy 与 image-optimize 提取纯无头能力
├── kit-qa/                  # BUILD（二期新包）：Playwright 截图 + 视觉回归 + 布局/控制台诊断
└── (image-core / watermark-core / video-core / plugin-sdk / ...) # KEEP：继续服务 apps/studio 浏览器插件

apps/
├── local-runtime/           # REFACTOR：统一 CapabilityRegistry + 单一执行引擎 + CLI 直调 + 动态 MCP + ES256 Entitlements
├── studio/                  # KEEP：作为浏览器试玩漏斗与 /review/<jobId> 验收面，改为消费 @repo/kit-pdf 与 @repo/kit-image
└── web/                     # KEEP：产品官网与 Benchmark 展示

benchmarks/                  # BUILD（新目录）：A/B 对照测试夹具、运行器与报告生成
```

> **依赖方向铁律**：`apps/*` → `packages/kit-*` → `packages/workflow-core` / `packages/local-engines`。严禁任何 `packages/*` 反向依赖 `plugins/*` 或 `apps/*`。

### 2.2 五项核心重构动作（精确到文件）

#### 动作 1：统一执行引擎，消除双路径重复

- **改动范围**：`apps/local-runtime/src/jobs/runner.ts`、`apps/local-runtime/src/harness/registry.ts`、`apps/local-runtime/src/jobs/manager.ts`。
- **具体方案**：
  1. 在 `harness/registry.ts` 建立统一 `CapabilityRegistry`，支持注册三种来源：Kit 内置 TS 能力、核心媒体能力、声明式 Adapter 能力。
  2. 将 `jobs/runner.ts` 中 8 个原生能力的单步逻辑迁移为标准 `KitCapabilityDefinition`（3 个旧媒体模板直接走 `normalizeWorkflowToRecipe` 复用 DAG 引擎），彻底删除 `jobs/runner.ts` 重复的 611 行分支。
  3. 扩展 `JobManager.pump()`：当 `inputMode === "file-set"` 或 Recipe 声明 `batch: "all"` 时，将全部匹配文件作为 `FileSetValue` 一次性传入能力（解锁 `pdf.merge` 与未来 `qa.diff`）。
  4. 为所有结果统一产出 `ExecutionResultEnvelope v1`（含 `sha256`、`durationMs`、`inputBytes`、`outputBytes`、`warnings`）。

#### 动作 2：打通 CLI 直调与全量动态 MCP 暴露

- **改动范围**：`apps/local-runtime/src/cli.ts`、`config.ts`、`mcp/registry-bridge.ts`。
- **具体方案**：
  1. CLI 新增 `dabang exec <capability-id> --dir <ws> --input <glob> [--opt k=v] [--json]`，以及 Kit 快捷子命令（如 `dabang pdf merge/split/info/extract/ocr/compress/redact/diff ...`）。
  2. `McpRegistryBridge` 改为从 `CapabilityRegistry` 动态生成 MCP Tools，将所有受信任 Kit 能力与内置声明式适配器（`pdf.*`、`qpdf.*`、`ocrmypdf.*`、`image.*`、`tesseract.*`、`pandoc.*`）统一暴露为可直接调用的 MCP Tool，并支持同步（单文件快速任务）与异步（批处理返回 `jobId + reviewUrl`）双模式。
  3. 修复 `local-http` 适配器执行缺口：在 `packages/local-engines/src/adapters/` 补充 `local-http-runtime.ts`（强制 loopback 白名单探测与执行），或在 MVP 完成前从 Schema 文档中标明 `experimental`。

#### 动作 3：提取 `@repo/kit-pdf` 与 `@repo/kit-image`（零破坏 Studio）

- **改动范围**：`plugins/pdf-toolkit/src/lib/*` → `packages/kit-pdf/src/*`；`plugins/image-privacy/src/lib/strip.ts` + `plugins/image-optimize/src/wasm/*` → `packages/kit-image/src/*`。
- **具体方案**：
  1. 将 `plugins/pdf-toolkit/src/lib/` 中零 DOM 依赖的 `pdf-load.ts`、`merge.ts`、`split.ts`、`organize.ts`、`page-range.ts`、`page-edits.ts`、`page-guard.ts`、`visible-space.ts`、`stamp-page-numbers.ts`、`stamp-watermark.ts`、`page-number-layout.ts`、`page-number-options.ts` 迁入 `packages/kit-pdf`。
  2. `plugins/pdf-toolkit` 保留 React UI、DOM 缩略图与 `OffscreenCanvas` 栅格化适配器，内部改为 `import { mergePdfs, splitPdf, ... } from "@repo/kit-pdf"`，**确保原有 26 个插件测试 100% 继续通过**。
  3. 将 `image-privacy/strip.ts` 与 `image-optimize` Wasm 迁入 `packages/kit-image`，`packages/local-engines` 解除对 `plugins/*` 的反向依赖。

#### 动作 4：升级模块化离线授权（Open-Core 友好）

- **改动范围**：`apps/local-runtime/src/license/offline-verify.ts`、`apps/studio/worker/pro-routes.ts`、`apps/studio/worker/config.ts`。
- **具体方案**：
  1. 升级 JWS Payload 支持 `v: 2`（含 `entitlements: string[]`），向下兼容现有 `v: 1`（自动授予全量历史 Pro 权益）。
  2. Cloudflare Worker 接受 `PRO_PRODUCT_CATALOG_JSON` 映射多个 Creem `productId` 到对应 `entitlements`（如 `pdf-pro`、`bundle-pro`）。
  3. 制定物理隔离策略：开源 MIT 底座（`dabang`）包含免费基础能力与开放 SPI；付费 `PDF Pro` 增强实现独立于商业包或私有模块目录打包发布（详见 [COMMERCIALIZATION-PLAN.md](./COMMERCIALIZATION-PLAN.md)）。

#### 动作 5：仓库清理、合规修复与跨平台 CI

- **清理**：移除已废弃的 `plugins/ai-chat`；将无关 SaaS 模板（`apps/api`、`apps/app`、`apps/email`、`db/`）从默认开发/测试主流程中隔离。
- **合规修复**：立即修正 `infra/docker/local-runtime.Dockerfile` 中 Debian `ffmpeg` 的许可证标签（由错误标注的 `LGPL-2.1+` 改为准确的 `GPL-2.0+ (Debian ffmpeg)` 或改用明确 LGPL 静态构建）。
- **分发瘦身**：调整 `apps/local-runtime/scripts/build-npm.ts`，支持轻量核心 CLI/MCP 分发，并新增 GitHub Actions `windows-latest` + `macos-latest` + `ubuntu-latest` 三平台冒烟测试矩阵。

---

## 3. 分阶段迁移与里程碑（对齐评估书第十一节）

| 阶段                                   | 周期      | 核心目标                                                                                                | 关键可验证产出                                                          | 准出闸门（Gate）                      |
| -------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------- |
| **第一阶段：现状评估**                 | 已完成    | 完成全仓盘点、差距分析、技术债与许可证审计                                                              | 本套 8 份评估文档                                                       | 项目发起人审批方向与方案 B            |
| **第二阶段：核心解耦与协议冻结**       | 第 1 周   | 完成执行引擎收敛、`file-set` 支持、CLI 直调与动态 MCP、`kit-pdf` 核心提取                               | 现有 206+ 单测全绿；`dabang pdf merge/split/info` 在 Win/Mac/Linux 跑通 | 三平台 CI 通过；无重复执行器          |
| **第三阶段：PDF Kit MVP 实现**         | 第 2–3 周 | 补齐 PDF 专业能力（文本/表格抽取、智能 OCR、脱敏、压缩、对比）、ES256 套件授权、Skill 更新              | 可独立分发的 `dabang` + `PDF Pro` MVP；完整单测 + 安装文档              | 满足 MVP 10 项最低验收标准            |
| **第四阶段：Benchmark 与真实用户验证** | 第 4–5 周 | 跑通 5 个真实任务 A/B Benchmark；面向 20–50 名种子开发者与自动化用户发放试用与早鸟付费                  | 公开 Benchmark 报告、真实用户反馈、首批付费订单验证                     | 验证显著成本/成功率优势及真实付费意愿 |
| **第五阶段：商业化迭代与模块扩张**     | 第 6 周+  | 按付费反馈迭代 `PDF Pro`；建设按需 `dabang kit install/update`；启动第二模块（`QA Pro` 或 `Image Pro`） | 自动化分发与更新体系、多套件 Bundle 授权                                | 单模块复购/口碑稳定后再扩第二个 Kit   |

---

## 4. 迁移风险与缓解措施

| 风险                                                            | 概率 | 影响 | 缓解措施                                                                                                                                                                                      |
| --------------------------------------------------------------- | ---- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 提取 `kit-pdf` 时破坏 `apps/studio` 浏览器 PDF 插件             | 中   | 中   | 先迁移纯函数并保留原插件导出兼容层，每步跑全量 26 个 `pdf-toolkit` 单测与 `studio:build`                                                                                                      |
| `pdfjs-dist` 在 Node/Bun 无头模式下的 Worker/字体/CMap 加载异常 | 中   | 高   | 在提取阶段即建立含中文/扫描/加密/旋转真实 PDF 夹具的集成测试，在 Win/Mac/Linux 三平台 CI 运行                                                                                                 |
| 动态暴露过多 MCP Tools 导致 Agent 上下文膨胀                    | 中   | 中   | 按需分组暴露 + 提供元发现工具（`dabang_list_capabilities`）+ 控制默认核心工具数在 15–25 个以内                                                                                                |
| 外部 CLI（`ocrmypdf`/`qpdf`）在用户本机未安装导致首体验中断     | 高   | 高   | 70% 核心能力（`info/merge/split/organize/extract-text/watermark/page-numbers/strip-metadata/redact`）纯 JS 零依赖即开即用；OCR 缺失时返回结构化 `engine_missing` + 精确一键安装命令与降级提示 |
