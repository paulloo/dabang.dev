# Dabang Local 目标架构与差距分析 (Target Architecture & Gap Analysis)

**评估日期：** 2026-12-29  
**对应任务：** 评估书任务三（架构差距分析）与第五节（产品架构方向）

---

## 1. 现有架构 vs 目标架构：9 维差距分析

| #   | 评估维度                          | 当前代码现状（证据）                                                                                                                                                                                           | 与目标架构的差距                                                                                       | 补齐优先级与方案                                                                                                                 |
| --- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **脱离 UI 独立执行**              | `apps/local-runtime` 已 100% 脱离 UI 运行；**但** `plugins/pdf-toolkit`、`plugins/image-*`（除 `strip-exif` / `optimize-wasm` 外）的核心逻辑仍留在 React 插件包内，且 `build-npm.ts` 强制捆绑整个 Studio SPA。 | **中度差距**：核心 PDF 逻辑未抽离；CLI 分发包耦合前端产物。                                            | **P0**：提取 `@repo/kit-pdf` 纯逻辑；将 Studio UI 改为可选内嵌或独立包。                                                         |
| 2   | **统一能力注册与发现机制**        | `harness/registry.ts` 聚合了 8 个硬编码 `NATIVE_CAPABILITY_DESCRIPTORS` + 声明式 `*.adapter.yaml`；但缺乏“能力套件（Kit）”分组、版本、授权归属（`free` vs `entitlement`）元数据。                              | **中度差距**：无 Kit 层级抽象；`runner.ts` 未接入注册表；浏览器插件与原生能力契约割裂。                | **P0**：建立统一 `CapabilityRegistry` + `KitManifest`，所有内置/Kit/声明式能力单一来源注册。                                     |
| 3   | **统一任务执行协议**              | Recipe v2 已通过 `runRecipeDag` 统一；但单能力同步调用走 `jobs/runner.ts`，且不支持 `batch: "all"` (`file-set`) 多文件聚合输入。                                                                               | **中度差距**：存在两套执行器代码；不支持 N-to-1 任务（如 `pdf.merge`、`qa.diff`）。                    | **P0**：废除 `jobs/runner.ts` 硬编码路由，收敛至单一执行器，补齐 `file-set` 聚合执行。                                           |
| 4   | **CLI 与 MCP 调用同一份业务逻辑** | MCP 的 `dabang_run_recipe` 与 CLI 的 `dabang run` 共用 `JobManager`；**但** CLI 无单能力直调命令，MCP 也未暴露声明式 Adapter 能力（如 `qpdf.*`/`ocrmypdf.*`）。                                                | **中度差距**：CLI 与 MCP 的工具面不对等；Agent 单步任务被迫写 YAML。                                   | **P0**：新增统一 `ExecutionService.invokeCapability()`，自动同时映射为 CLI (`dabang exec` / `dabang <kit> <cmd>`) 与 MCP Tools。 |
| 5   | **结构化输出与错误恢复**          | 已有 26 个标准 `WorkflowErrorCode`、`--json` 输出与 `validateRecipe` 诊断；**但** CLI 退出码较粗（仅 `0/1/2`），缺少统一的执行统计信封（输入/输出体积、耗时、警告、可复核摘要/指标）。                         | **轻度差距**：框架已备，输出信封与退出码语义不够精细。                                                 | **P0**：定义 `ExecutionResultEnvelope v1`，规范退出码（0=成功、1=任务/执行失败、2=参数/校验错误、3=缺少依赖、4=需授权/信任）。   |
| 6   | **异步任务、超时、取消与进度**    | `JobManager` + `spawnSafe` 已具备异步队列、并发控制、单步超时、`AbortController` 取消、SSE 实时进度与 `.dabang-job.json` 持久化。                                                                              | **极小差距（已达标）**：仅需在 `batch: "all"` 任务中透传分阶段进度。                                   | **KEEP / 微调**。                                                                                                                |
| 7   | **按模块安装、升级与授权**        | `offline-verify.ts` 仅有全局 `free \| pro`；`download-manager.ts` 仅支持 `whisper-cpp` 模型；无 `dabang kit install` 与 `dabang update`。                                                                      | **高度差距**：核心商业化缺口，无法按 PDF Pro / Image Pro / QA Pro 独立授权与按需安装。                 | **P0（授权）+ P1（按需安装/升级）**：P0 升级 ES256 `entitlements[]`；P1 实现 Kit 按需安装与更新器。                              |
| 8   | **本地权限与数据隐私边界**        | `WorkspaceGuard` + `TrustStore` + `spawnSafe` + 零遥测 + `--approve-destructive` 已达到生产级水准。                                                                                                            | **极小差距（行业领先）**：需补充 `local-http` 执行时的严格 loopback 强制与新 Kit 的只读/写入权限声明。 | **KEEP**（作为核心差异化卖点）。                                                                                                 |
| 9   | **执行可测试性与性能评估**        | 已有 221 个单元/组件测试文件；**但**缺少 Agent A/B Benchmark 自动化框架、跨平台（Win/Mac）CI 测试矩阵与标准验收测试集。                                                                                        | **中度差距**：单测强，但缺端到端 Agent 效能证明与多 OS CI。                                            | **P0**：建设 `benchmarks/` 框架 + GitHub Actions Win/Mac/Linux 矩阵。                                                            |

---

## 2. 目标架构设计（四层解耦模型）

保留现有 `packages/workflow-core` 与 `apps/local-runtime` 的稳定核心，收敛为清晰的四层架构：

```mermaid
flowchart TB
    subgraph Interfaces["Interfaces 层（多端薄壳，零业务逻辑）"]
        CLI["CLI (dabang exec / kit / run / validate)"]
        MCP["MCP Server (stdio + Streamable HTTP)"]
        Skills["Agent Skills (Claude / Codex / Cursor)"]
        API["Local HTTP API (/api/v1/* + SSE)"]
        UI["Studio UI (/review/jobId & app.dabang.dev)"]
    end

    subgraph Core["Core Runtime 层（统一调度与安全底座）"]
        Registry["Capability & Kit Registry"]
        Executor["Unified Execution Engine (Single + DAG + FileSet)"]
        Jobs["Async Job Manager & Artifact Manifest"]
        Security["WorkspaceGuard + TrustStore + SpawnSafe"]
        License["Entitlement License Manager (Offline ES256)"]
        Deps["Dependency & Kit Manager (P1)"]
    end

    subgraph Capabilities["Capabilities 层（独立、无 UI、双端可复用套件）"]
        PDF["@repo/kit-pdf (P0 MVP)"]
        IMG["@repo/kit-image (P0 Free / P1 Pro)"]
        QA["@repo/kit-qa (P1)"]
        MEDIA["Media / Doc / Web / Data Kits (P1-P2)"]
    end

    subgraph Infra["Infrastructure 层（本地算力与外部工具）"]
        Pure["Pure TS / Rust Wasm (零外部依赖)"]
        CLIAdapters["Declarative CLI Adapters (qpdf / ocrmypdf / tesseract / magick / pandoc)"]
        LocalAI["Local Models (whisper.cpp / Ollama / LM Studio / ONNX)"]
        ExtMCP["External Local MCP / Optional Cloud"]
    end

    Interfaces --> Core
    Core --> Capabilities
    Capabilities --> Infra
```

---

## 3. 核心契约设计（增量演进，不破坏现有 Recipe v2）

### 3.1 统一 Capability Kit 契约

在现有 `packages/workflow-core/src/capability.ts` 基础上扩展 `KitManifest` 与 `CapabilitySpec`：

```ts
export type CapabilityInputMode = "per-file" | "file-set" | "named-map";

export type CapabilityEntitlement =
  | "free"
  | "pdf-pro"
  | "image-pro"
  | "video-pro"
  | "qa-pro"
  | "automation-pro";

export interface KitCapabilityDefinition {
  id: string; // 如 "pdf.merge", "pdf.ocr", "pdf.extract-text"
  kit: string; // 如 "pdf", "image", "qa"
  cliAlias?: string; // 如 "merge" -> `dabang pdf merge`
  title: string;
  description: string;
  entitlement: CapabilityEntitlement;
  inputMode: CapabilityInputMode; // per-file | file-set (支持 N-to-1) | named-map
  input?: Kind;
  inputs?: Record<string, Kind>;
  output: Kind;
  requiredEngines: string[]; // [] 表示零外部依赖纯 JS/Wasm
  permissions: {
    filesystem: "read-only" | "workspace-write";
    network: "none" | "localhost-only" | "outbound";
  };
  optionsSchema: ZodType;
  execute(ctx: ExecutionContext): Promise<CapabilityExecutionOutput>;
}
```

**关键收益**：

- **一次注册，五端可用**：新增 `pdf.merge` 后，自动获得 `dabang pdf merge`、`dabang exec pdf.merge`、MCP Tool `dabang_pdf_merge`、Recipe v2 步骤 `uses: pdf.merge`、Local API `POST /api/v1/capabilities/pdf.merge/run`，以及 Studio 浏览器插件同源算法复用。
- **彻底消除 `runner.ts` 重复**：所有 8 个旧原生能力、`kit-pdf`、`kit-image` 与 5 个声明式 Adapter 均作为 `KitCapabilityDefinition` 注册进同一 `CapabilityRegistry`。

### 3.2 统一结构化输出信封（`ExecutionResultEnvelope v1`）

所有 CLI (`--json`)、MCP Tool 返回与 Local API 同步/异步终态统一遵守以下 JSON 契约，确保 AI Agent 无需解析自由文本即可验证结果：

```json
{
  "schemaVersion": "1.0",
  "ok": true,
  "capability": "pdf.ocr",
  "jobId": "job_9f2a1b4c8d0e",
  "status": "done",
  "exitCode": 0,
  "summary": "Processed 2 PDF file(s): added searchable OCR text layer (eng+chi_sim), 14 pages total.",
  "stats": {
    "durationMs": 4820,
    "localComputeMs": 4790,
    "inputCount": 2,
    "inputBytes": 3841024,
    "outputCount": 2,
    "outputBytes": 2190440
  },
  "artifacts": [
    {
      "name": "contract.ocr.pdf",
      "relPath": "dabang-output/job_9f2a1b4c8d0e/contract.ocr.pdf",
      "kind": "file-ref",
      "mime": "application/pdf",
      "size": 1095220,
      "sha256": "e3b0c442...",
      "metadata": { "pages": 7, "ocrAppliedPages": 7, "skippedTextPages": 0 }
    }
  ],
  "warnings": [],
  "error": null,
  "reviewUrl": "http://127.0.0.1:4173/review/job_9f2a1b4c8d0e"
}
```

失败时统一返回：

- `ok: false`
- `error: { code: WorkflowErrorCode, message: string, hint: string, upgradeUrl?: string }`
- 规范 CLI 退出码：
  - `0`：全部成功
  - `1`：部分或全部文件处理失败（可查看 `items[].errorCode` 恢复）
  - `2`：参数 / Recipe 静态校验失败（Agent 读 `diagnostics` 一次自愈）
  - `3`：缺少外部依赖引擎（附带平台安装命令 `installHint`）
  - `4`：需要人类授权（`adapter_untrusted`、`approval_required` 或 `license_required`）

### 3.3 离线模块授权架构（ES256 JWS v2）

沿用现有零联网 P-256 ES256 签名体系，将 Payload 从 `v: 1` 平滑演进为兼容 `v: 1 | 2`：

```ts
// v1（既有 017/021 客户，自动映射为全量 Pro 权益，零破坏升级）
{ v: 1, key, instanceId, productId, mode, iat }

// v2（支持独立模块与组合包授权）
{
  v: 2,
  key: string,
  instanceId: string,
  productId: string,
  entitlements: ("pdf-pro" | "image-pro" | "video-pro" | "qa-pro" | "automation-pro")[],
  edition: "kit" | "bundle" | "enterprise",
  mode: "test" | "prod",
  iat: number,
  exp?: number // 买断版无 exp；订阅/企业版可选 exp
}
```

### 3.4 安全与可控执行不变量（沿用并强化）

1. **Workspace 强隔离**：任何 Kit 读写路径必须经 `WorkspaceGuard.resolveRead` / `resolveWrite` 规范路径校验，默认写入隔离目录 `dabang-output/<jobId>/`，严禁默认覆盖源文件。
2. **零隐式联网**：`PDF Kit` 与 `Image Kit` 所有操作默认 `network: "none"`；若未来提供可选云端 OCR/解析，必须显式参数开启并在执行前披露费用。
3. **无 Shell 注入**：外部 CLI 严格通过 `spawnSafe`（`shell: false`）执行；参数经 Zod + 正则白名单验证。
4. **可验证性**：每个产物携带 `sha256`、精确字节数、结构化元信息（如 PDF 页数、提取字符数、脱敏命中项数）与可选 Studio `/review/<jobId>` 视觉复核链接。
