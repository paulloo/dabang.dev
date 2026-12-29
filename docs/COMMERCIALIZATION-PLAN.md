# Dabang Local 商业化落地方案 (Commercialization Plan)

**文档版本：** v1.0  
**制定日期：** 2026-12-29  
**对应任务：** 评估书第七节（商业模式）、第十二节问题 6/7 及第十三节（战略边界）

---

## 1. 商业模式定位：卖“经过验证的确定性本地执行能力”，而非提示词

- **不卖提示词**：`skills/dabang/` 与 MCP 接入配置全部 MIT 开源免费，用于最大化 Claude Code / Codex / Cursor / OpenCode 生态传播。
- **不限基础试用门槛**：保留免费基础底座与核心免费能力（无文件大小上限、无强制水印、无账号登录墙），延续“Trust Before Growth”原则。
- **付费买什么**：用户为**高价值专业能力套件（稳定算法、边角处理、跨平台测试、结构化可复核输出、持续安全更新与节省的调试时间/云端成本）**付费，而非为“解锁本地文件读写”付费。

---

## 2. 产品矩阵与定价测试假设

### 2.1 免费基础层（Free Core — MIT 开源）

- `dabang` Core Runtime（CLI + MCP Server + Local API + 安全沙箱 `WorkspaceGuard` / `TrustStore`）
- Recipe v2 DAG 静态校验器与运行器
- 官方 Agent Skills 与自动化安装器（`dabang skill install`）
- 免费基础能力：
  - **PDF Free**：`pdf.info`、`pdf.merge`、`pdf.split`、`pdf.extract-text`、`pdf.strip-metadata`
  - **Image Free**：`image.strip-exif`、`image.optimize-wasm`
  - **开源声明式 Adapter 接入**：用户自行接入 `qpdf`、`pandoc`、`tesseract`、`ffmpeg`、`whisper.cpp`、`ollama` 等开源工具
- 基础 Studio `/review/<jobId>` 验收面与 `app.dabang.dev` 浏览器零安装入口

### 2.2 专业付费套件（独立买断优先 + 按量云端明确隔离）

| 产品                    | 定位与核心包含能力                                                                                                                                                  |                        首测目标价格 | 授权模式                                           | 推出阶段                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------: | -------------------------------------------------- | ------------------------- |
| **PDF Pro**（首期主力） | `pdf.organize`, `pdf.watermark`, `pdf.page-numbers`, `pdf.compress`, `pdf.ocr`（智能跳过/批量报告）, `pdf.extract-tables`, `pdf.redact`（PII 脱敏审计）, `pdf.diff` | **$19（早鸟测试）→ $29–39（标准）** | 单人终身买断（含 1 年更新，多设备激活上限如 3 台） | **MVP 首期**              |
| **Image Pro**           | HEIC/RAW 转换、本地 ONNX 智能抠图、电商白底规范化管线、批量复合水印、AVIF/JPEG/WebP 全格式优化                                                                      |                              $19–39 | 单人终身买断                                       | 第二阶段                  |
| **QA Pro**              | 无头浏览器截图、视觉像素/结构回归 Diff、DOM 溢出/死链/控制台报错 JSON 断言、基线管理 + Studio 对比复核                                                              |                              $29–79 | 单人买断或年度更新许可                             | 第二/三阶段（高 ARPU）    |
| **Video Pro**           | 高级视频批处理管线、硬件加速转码预设、自动字幕样式/多语种烧录 + Watch Folder 自动化                                                                                 |                              $29–59 | 单人买断                                           | 第三阶段                  |
| **Professional Bundle** | 包含全部专业套件 + Pro 持续自动化（Watch Folder / Cron / 无限 Recipe 库同步）                                                                                       |                             $79–129 | 全家桶买断（含 1 年更新）                          | 拥有 ≥2 个 Pro 套件后上线 |
| **Enterprise / Team**   | 多席位团队授权、私有部署包、离线内网签发、定制私有 Adapter/Kit 与 SLA                                                                                               |                          按需求报价 | 年度合同                                           | 收到真实企业询单后启动    |

> **定价与费用透明原则**：所有本地确定性工具优先采用**买断制**（消除独立开发者订阅疲劳）；若未来引入任何会产生云端 API/模型费用的可选增强能力，必须独立开关、按量计费并在调用前明确披露费用，绝不静默扣费。

---

## 3. 用最少代码跑通完整商业闭环（< 200 行增量代码）

仓库已具备成熟的 **Creem（Merchant of Record，全球收款与税务合规）+ Cloudflare Worker 签名服务 + 本机零联网 ES256 JWS 验签**（代码位于 `apps/studio/worker/pro-routes.ts`、`apps/studio/worker/creem.ts` 与 `apps/local-runtime/src/license/offline-verify.ts`）。

无需建设用户账号系统、无需自建支付网关、无需联网心跳服务器，仅需 **4 处极小改动** 即可跑通完整商业闭环：

1. **Creem 后台配置商品**（0 行代码）：
   - 在 Creem 创建 `Dabang PDF Pro` 买断商品（启用 License Key 自动生成，激活上限 3 台设备），获取 `product_id`（测试环境 + 生产环境）。
2. **Cloudflare Worker 扩展多商品映射**（`apps/studio/worker/config.ts` & `pro-routes.ts`，约 60 行）：
   - 支持 `PRO_PRODUCT_CATALOG_JSON`（例如 `{"prod_pdf_xxx": ["pdf-pro"], "prod_bundle_xxx": ["pdf-pro","image-pro","automation-pro"]}`）。
   - `/checkout` 接受可选 `product: "pdf-pro" | "bundle-pro"` 参数；`/claim` 与 `/activate` 签发含 `entitlements[]` 的 ES256 JWS v2（同时完全兼容现有 v1 Token）。
3. **Runtime 升级按权益校验**（`apps/local-runtime/src/license/offline-verify.ts`，约 50 行）：
   - 升级 `verifyOfflineProToken()` 解析 `v: 1 | 2` Payload，返回 `entitlements: readonly string[]`（v1 自动享有历史 Pro 权益）。
   - 提供 `hasEntitlement(status, "pdf-pro")`，并在执行受保护能力前校验；未授权时返回结构化错误：
     ```json
     {
       "ok": false,
       "exitCode": 4,
       "error": {
         "code": "license_required",
         "requiredEntitlement": "pdf-pro",
         "message": "Capability 'pdf.redact' requires a Dabang PDF Pro license.",
         "hint": "Purchase at https://app.dabang.dev/pro?kit=pdf-pro and run `dabang license import --token <jws>` (works 100% offline)."
       }
     }
     ```
4. **购买与离线激活无缝桥接**（`apps/studio/routes/pro/`，约 40 行）：
   - 复用现有 `17332f7` 已完成的 `/pro` 页面与离线 Token 复制粘贴桥接，增加 `PDF Pro` 权益展示与一键复制 `dabang license import --token ...` 命令。

**完整用户旅程**：
`npx dabang pdf extract-text`（免费零摩擦体验） → 用户/Agent 调用 `dabang pdf redact` 或 `pdf.extract-tables` → 返回清晰结构化引导与 Benchmark 价值说明 → 点击前往 Creem 支付（$19 早鸟） → 获取离线 ES256 Token → 运行 `dabang license import --token <jws>` → 100% 离线永久解锁。

---

## 4. Open-Core 知识产权边界（必须提前决策）

当前 `dabang.dev` 主仓库与 `dabang` npm 包采用 **MIT 许可证**。若将 `PDF Pro` 的核心算法源码直接提交在公开 MIT 仓库中，仅靠 `if (!hasEntitlement(...))` 判断，任何人均可合法 fork 并删掉校验行免费发布。

建议采取**务实的双层 Open-Core 策略**（不引入反人类 DRM，同时建立真实商业壁垒）：

1. **MVP 验证期（第 1–6 周，低摩擦优先）**：
   - 将 Pro 套件源码放入独立**商业私有包 / 私有仓库**（`@dabang/kit-pdf-pro`），使用商业源代码协议（Source-Available / Commercial EULA）而非 MIT；通过独立构建产物（编译混淆后的 ESM/Wasm 模块）按需安装至 `~/.dabang/kits/`，由开源 MIT 的 `dabang` Core Runtime 通过标准 Kit SPI 动态加载并执行 ES256 签名验证。
   - **同时保持透明与信任**：Pro 包依然坚持 **0 遥测、0 联网、纯本地执行**，由 `WorkspaceGuard` 统一管控文件边界，并公布安全审计清单。
2. **长期商业壁垒不在“防破解”，而在“持续交付价值”**：
   - 高质量边界用例维护（各国发票模板、复杂跨页表格、新版本 PDF 规范与 CJK 字体兼容）；
   - 随开源生态更新的跨平台免配置预编译包与安全补丁；
   - 企业发票、合规审计支持与团队多席位授权。

---

## 5. 首批种子用户获取与验证路径

1. **开源与 Agent 生态原生分发（P1 精准触达）**：
   - 在 GitHub / Hacker News / Reddit (`r/ClaudeAI`, `r/LocalLLaMA`, `r/cursor`, `r/selfhosted`) / V2EX / X 发布**公开可复现的 PDF A/B Benchmark 报告**（用真实 Token/耗时/成功率数据说话，不吹嘘）。
   - 提交至主流 MCP Server 目录（Smithery、Glama、awesome-mcp-servers）与 Agent Skills 目录。
2. **自有流量转化**：
   - 在 `app.dabang.dev` 的 `pdf-toolkit` 浏览器工具页新增轻提示：“在 Claude Code / Cursor 中批量自动化处理 100 份 PDF？安装 `npx dabang`”。
   - 在 `dabang.dev` 官网首页切换为核心新定位与 Benchmark 卡片。
3. **验证指标与决策闸门（进入第五阶段前提）**：
   - **安装验证**：发布后 30 天内 `dabang` npm 周下载量与 `dabang skill install` / MCP 接入反馈 ≥ 100 名真实活跃开发者。
   - **付费意愿验证**：在早鸟期（$19）完成 **≥ 15–30 笔真实非亲友付费订单**（或有效企业咨询 ≥ 3 家），并收集 ≥ 10 份结构化用户访谈反馈。
   - 若验证未达预期：根据用户反馈判断是定价问题、安装摩擦问题还是场景需求偏差，再决定迭代 `PDF Pro` 还是切入高 ARPU 的 `QA Pro`（避免盲目同时铺开 8 个 Kit）。

---

## 6. 风险登记表（技术、市场、合规与维护）

| 风险类别       | 风险描述                                                                           | 严重度 | 应对方案                                                                                                                                                                          |
| -------------- | ---------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **商业/IP**    | MIT 主仓直接混入付费代码导致零成本白嫖                                             | 高     | 严守 Open-Core 物理分离：MIT Core + 独立商业 Kit 包加载                                                                                                                           |
| **合规/法务**  | `local-runtime.Dockerfile` 将 Debian GPL `ffmpeg` 误标为 LGPL；误捆绑 GPL `pandoc` | 高     | 立即修正 Docker 标签；商业发行物绝不内嵌 GPL 二进制，仅通过外部子进程调用                                                                                                         |
| **市场竞争**   | 用户认为 Claude Code 写个 Python 脚本也能合并 PDF                                  | 高     | 免费层覆盖简单合并/拆分引流；付费 `PDF Pro` 聚焦 Agent 脚本最易翻车的复合难题（旋转/扫描判断、离线 OCR、表格抽取、合规脱敏审计、版本 Diff + 视觉复核），用公开 Benchmark 证明 ROI |
| **跨平台维护** | Windows 上 `ocrmypdf`/Tesseract 安装困难；当前 CI 无 Win/Mac 矩阵                  | 中高   | 12/13 项 PDF 能力纯 JS 零外部依赖；立即补齐 GitHub Actions Win/Mac/Linux 三平台 CI                                                                                                |
| **分发体积**   | 当前 `dabang` npm 包强制内嵌 Studio SPA，拖慢无头 Agent `npx` 冷启动               | 中     | 将 Studio UI 与核心 CLI/MCP 解耦或按需拉取，保持核心 CLI 包体轻量化                                                                                                               |
| **授权体验**   | 离线 Token 激活步骤过繁导致购买后流失                                              | 中     | 提供浏览器支付成功页一键复制完整命令 + `dabang license status` 清晰自检；预留单命令本地回调激活优化空间                                                                           |
