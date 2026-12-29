# 首选商业化模块评估与首期 MVP 规划 (MVP Plan)

**评估日期：** 2026-12-29  
**对应任务：** 评估书任务四（选择首个商业化能力）与第九节（首期 MVP 验收标准）

---

## 1. 首个商业化能力模块加权评分（P0 候选对比）

严格按照评估书任务四的 6 项权重标准，对 3 个 P0 候选模块进行 10 分制实证评估：

| 评估维度               |     权重 |                                                                                             **PDF Kit (`PDF Pro`)** |                                                      Image Kit (`Image Pro`) |                                                               QA Kit (`QA Pro`) |
| ---------------------- | -------: | ------------------------------------------------------------------------------------------------------------------: | ---------------------------------------------------------------------------: | ------------------------------------------------------------------------------: |
| 市场需求及已有付费证据 |      25% |                      **9.5**（Adobe Acrobat / Docparser / Smallpdf 验证极强付费意愿，合同/发票/财务文档强隐私刚需） |      7.5（TinyPNG / Claid 验证需求，但开发者端免费替代品 `sharp`/Pillow 多） |                 9.0（Percy / Chromatic 验证高 ARPU，切中 Vibe Coding 验证刚需） |
| 当前代码和能力复用程度 |      20% | **9.0**（`plugins/pdf-toolkit` 26 个单测纯 `pdf-lib` + 已建 `qpdf`/`ocrmypdf`/`tesseract` 适配器 + Starter Recipe） | **9.5**（已有 `strip-exif`/`optimize-wasm`/`imagemagick`/7 插件/5 电商模板） |                             2.0（仓库当前零 Playwright/视觉 Diff/布局检测代码） |
| AI Agent 调用价值      |      20% |           **9.0**（Agent 临时写 Python 处理扫描/加密/旋转/CJK/表格 PDF 故障率极高、极耗 Token，确定性封装收益最大） |                   7.5（有价值，但 Agent 写单步 Pillow/`sharp` 脚本相对容易） |            **9.5**（对 Claude Code / Cursor 前端开发者的视觉/布局自检价值极高） |
| 开发及维护成本         |      15% |                                       **8.5**（70% 能力纯 JS 零二进制依赖，Win/Mac/Linux 一致性高；OCR 为渐进增强） |          8.0（纯 Wasm 好维护，但抠图/HEIC 需处理 Node ONNX 与 Rust CI 重编） |           4.5（Playwright/Chromium 体积大、跨 OS 字体渲染差异导致误报、维护重） |
| 差异化竞争能力         |      10% |                          **8.0**（零上传隐私 + 零外部依赖核心 + 离线 OCR + Studio `/review/<jobId>` 复核 + 买断价） |                         6.5（面临 `sharp`/ImageMagick/Squoosh 激烈免费竞争） | 8.5（结合 `/review/<jobId>` 视觉基线复核差异化强，但需超越免费 Playwright MCP） |
| 目标用户触达难度       |      10% |                                               **8.5**（同时覆盖 P1 开发者 + P2 RAG/n8n 自动化 + P3 电商/法务/行政） |                             8.0（依赖 `app.dabang.dev` 与电商/前端社区触达） |                                          9.0（直击 P1 AI 编程社区，传播效率高） |
| **加权总分**           | **100%** |                                                                                               **8.90 / 10（首选）** |                                                    **7.93 / 10（第二顺位）** |                                                 **6.98 / 10（高客单第三顺位）** |

### 决策结论与取舍说明

1. **为什么首期选择 `PDF Kit (PDF Pro)`？**
   - **投入产出比最高**：现有仓库已经沉淀了最难的 PDF 页面坐标/旋转/合并/拆分/页码/水印纯 JS 核心（26 个测试）以及 `qpdf`/`ocrmypdf`/`tesseract` 适配器，只需 2–3 周即可补齐 Agent 最刚需的抽取、脱敏、压缩、对比与直调接口。
   - **最容易跑出有说服力的 A/B Benchmark**：真实业务中的 PDF 往往包含扫描页、加密权限、混合旋转角度、多页发票表格和敏感 PII；Agent 自行拼装 Python 环境和库极易报错重试，而 Dabang PDF Kit 一次调用即可输出可复核的结构化 JSON 与产物。
   - **商业需求已被充分验证且客单合理**：本地买断 $19–39 远低于 Adobe Acrobat 订阅费，且对企业/独立开发者处理合同、财报、发票具备天然的“0 字节上传”隐私刚需。
2. **为什么暂不选其他模块作为首期商业 MVP？**
   - **`Image Kit`**：虽然代码复用最高（9.5），但开发者的单买付费意愿明显低于 PDF；最合理的定位是**保留 `image.strip-exif` 与 `image.optimize-wasm` 在免费底座中作为零依赖演示能力**，验证完 PDF Pro 闭环后再将 `HEIC + ONNX 抠图 + 电商批量管线` 打包为 `Image Pro`。
   - **`QA Kit`**：市场潜力与 ARPU 极高（$29–79），是极佳的**第二/三顺位产品**，但从零开发 Playwright 浏览器托管与跨平台视觉回归稳定器周期长、风险高，不适合作为首期验证商业闭环的最小切口。
   - **`Video / Audio Kit`（P1）**：仓库虽已有 FFmpeg + whisper.cpp + Ollama 管线，但重度依赖用户本机安装原生二进制与大模型，冷启动摩擦大，继续作为开源底座亮点与自托管传播案例保留。
   - **`Document / Web / Data Kit`（P1–P2）**：待 PDF Pro 验证需求后再按优先级逐个启动。

---

## 2. 首期 MVP 范围：`Dabang Local Core + PDF Kit (PDF Pro)`

### 2.1 能力清单与免费/付费分层

| 能力 ID              | CLI 快捷命令                | MCP Tool                    | 依赖引擎                       | 分层        | 核心输出（JSON 结构化 + 产物）                                                                                                            |
| -------------------- | --------------------------- | --------------------------- | ------------------------------ | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `pdf.info`           | `dabang pdf info`           | `dabang_pdf_info`           | 无（纯 JS）                    | **Free**    | 页数、每页尺寸/旋转、加密状态、是否含文本层（扫描件检测）、元数据、文件大小                                                               |
| `pdf.merge`          | `dabang pdf merge`          | `dabang_pdf_merge`          | 无（纯 JS）                    | **Free**    | 合并多份 PDF（支持 `file-set` N-to-1），返回合并后总页数、来源页码映射与 `sha256`                                                         |
| `pdf.split`          | `dabang pdf split`          | `dabang_pdf_split`          | 无（纯 JS）                    | **Free**    | 按页码范围/单页/固定间隔拆分，输出独立 PDF 列表及字节统计                                                                                 |
| `pdf.extract-text`   | `dabang pdf extract-text`   | `dabang_pdf_extract_text`   | 无（`pdfjs-dist` Node）        | **Free**    | 按页输出结构化文本 JSON/Markdown、字符数、低文本页预警（提示需 OCR）                                                                      |
| `pdf.strip-metadata` | `dabang pdf strip-metadata` | `dabang_pdf_strip_metadata` | 无（纯 JS）                    | **Free**    | 清除 Author/Creator/Producer/XMP 隐私元数据，返回清除前后差异报告                                                                         |
| `pdf.organize`       | `dabang pdf organize`       | `dabang_pdf_organize`       | 无（纯 JS）                    | **PDF Pro** | 批量重排、删除、旋转、插入空白页，完整保留可见坐标与旋转叠加语义                                                                          |
| `pdf.watermark`      | `dabang pdf watermark`      | `dabang_pdf_watermark`      | 无（纯 JS）                    | **PDF Pro** | 批量添加文字/平铺水印（含透明度、旋转角、页范围），复用嵌入对象控制体积                                                                   |
| `pdf.page-numbers`   | `dabang pdf page-numbers`   | `dabang_pdf_page_numbers`   | 无（纯 JS）                    | **PDF Pro** | 矢量 Helvetica 或模板化页码（支持起止页、位置、边距、颜色）                                                                               |
| `pdf.compress`       | `dabang pdf compress`       | `dabang_pdf_compress`       | 无（纯 JS）+ 可选 `qpdf`       | **PDF Pro** | 对象流压缩、快速 Web 线性化与体积优化，返回压缩前后字节数与节省率                                                                         |
| `pdf.ocr`            | `dabang pdf ocr`            | `dabang_pdf_ocr`            | `ocrmypdf` / `tesseract`       | **PDF Pro** | 自动跳过已有文本页、为扫描页生成可搜索文本层并输出每页 OCR 覆盖摘要                                                                       |
| `pdf.extract-tables` | `dabang pdf extract-tables` | `dabang_pdf_extract_tables` | 无（坐标聚类算法）             | **PDF Pro** | 基于 `pdfjs-dist` 文本坐标行/列聚类抽取结构化表格为 JSON/CSV（附置信度与警告）                                                            |
| `pdf.redact`         | `dabang pdf redact`         | `dabang_pdf_redact`         | 无（`pdfjs-dist` + `pdf-lib`） | **PDF Pro** | 基于正则/关键词（手机号、身份证、邮箱、银行卡、自定义模式）执行敏感信息定位与遮盖，输出脱敏审计报告（命中页、类型、次数，**不回显原文**） |
| `pdf.diff`           | `dabang pdf diff`           | `dabang_pdf_diff`           | 无（纯 JS）                    | **PDF Pro** | 对比两份 PDF（`file-set` / `named-map`）的页数、逐页文本增删与元数据变更，输出机器可读 Diff JSON                                          |

> **关键设计原则**：13 项能力中有 **12 项纯 JS 零外部二进制依赖即可开箱运行**，彻底消除用户的环境配置门槛；仅 `pdf.ocr` 渐进依赖本机 `ocrmypdf` / `tesseract`（且支持通过 `dabang doctor` 一键检查和安装指引）。

### 2.2 接口调用形态（CLI + MCP + Skill + Review UI）

1. **CLI 无头直调（同步与批量）**：

   ```bash
   # 查看扫描件与结构信息
   dabang pdf info --dir ./docs --input "contracts/*.pdf" --json

   # 多文件合并（N-to-1 file-set）
   dabang pdf merge --dir ./docs --input "invoices/*.pdf" --out merged.pdf --json

   # 敏感信息脱敏（返回审计 JSON 与 Studio 复核链接）
   dabang pdf redact --dir ./docs --input "contract.pdf" --preset pii-cn --json

   # 复合 Recipe DAG（扫描件 OCR -> 压缩 -> 加页码）
   dabang run pdf-ocr-optimize --dir ./docs --input "scans/*.pdf" --json
   ```

2. **MCP 接入（Claude Code / Codex / Cursor）**：
   - 通过 `dabang mcp --dir <workspace>` 自动暴露 `dabang_pdf_*` 全套工具及 `dabang_validate_recipe` / `dabang_run_recipe` / `dabang_job_status` / `dabang_job_cancel`。
3. **官方 Agent Skill 更新**：
   - 更新 `skills/dabang/SKILL.md`，为 Agent 提供清晰决策树：**单步确定性操作优先直调 `dabang_pdf_*` / `dabang pdf <cmd>`；多步批量管线使用 Recipe v2 DAG；最终交付产物路径 + `reviewUrl`**。
4. **人机复核闭环**：
   - 任何涉及内容修改（如 `redact` 脱敏、`ocr`、`watermark`、`diff`）的任务均写入隔离目录 `dabang-output/<jobId>/`，并生成 `.dabang-job.json` 与 `reviewUrl`（可选在 `dabang serve` 打开 Studio 视觉检查）。

---

## 3. 首期 MVP 10 项最低验收标准（映射评估书第九节）

以下每一条均绑定具体的自动化或可演示验证手段，全部打勾方可进入第四阶段公开发布：

- [ ] **1. 至少一个完整、可独立运行的专业能力模块**：`@repo/kit-pdf` 完整实现上述 13 项能力（5 项免费 + 8 项 Pro），脱离 `apps/studio` 独立通过单元测试与集成测试。
- [ ] **2. 支持不依赖 GUI 的 CLI 调用方式**：`npx dabang pdf <action>` 与 `npx dabang exec <cap-id>` 在无头终端（无显示器/无浏览器）下完整运行，支持单文件与多文件批处理。
- [ ] **3. 支持 MCP 或至少一种主流 Agent 的 Skill 接入**：通过 `dabang mcp`（stdio）在 Claude Code / Cursor 中实测发现并调用 `dabang_pdf_*` 工具，同时 `dabang skill install` 正确安装更新后的 Skill。
- [ ] **4. 提供一致的结构化执行结果**：CLI `--json`、MCP 返回值与 Local API 均严格遵循 `ExecutionResultEnvelope v1`（经 Zod Schema 校验测试覆盖）。
- [ ] **5. 支持明确的错误信息、退出状态及产物路径**：覆盖成功 (`0`)、执行失败 (`1`)、参数校验失败 (`2`)、依赖缺失 (`3`)、未授权/需审批 (`4`) 五类退出码，且每份产物返回 `relPath`、`size`、`sha256`。
- [ ] **6. 提供基础自动化测试与安装说明**：`kit-pdf` 与 `local-runtime` 新增单元/集成测试全部通过；提供清晰 README 与快速上手指南（含 `npx dabang` 零配置体验及 `ocrmypdf`/`qpdf` 可选安装说明）。
- [ ] **7. 能够在至少一个目标操作系统真实运行**：在 GitHub Actions 跑通 `ubuntu-latest` + `windows-latest` + `macos-latest` 三平台 Node 20+ 隔离 tarball 冒烟测试。
- [ ] **8. 完成至少三个真实任务的执行 Benchmark**：按 [BENCHMARK-SPEC.md](./BENCHMARK-SPEC.md) 完成 5 个真实 PDF 任务的 A/B 对照测试并公开原始数据与报告。
- [ ] **9. 能够演示 Agent 调用、执行及结果验证的完整流程**：录制/保存真实端到端对话与执行日志（Claude Code / Codex 接收自然语言需求 → 调 `dabang` MCP/CLI → 读取结构化结果校验完整性 → 交付产物与复核信息）。
- [ ] **10. 具备向真实用户分发和收集反馈的条件**：发布 `dabang@0.2.0` 至 npm、上线 `PDF Pro` Creem 结账测试与生产商品、`dabang license import` 离线激活全链路跑通、官网与 GitHub Issue 反馈通道就绪。
