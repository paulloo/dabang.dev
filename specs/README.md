# Dabang.dev Spec 组合总账

> 本文件是**所有 spec 的唯一状态权威来源**。任何 spec 的 `Status` 字段与本表冲突时，以本表为准，并立即修正 spec 文件。
> 维护人：高级项目经理 · 更新频率：每次迭代评审
> 建立日期：2026-10-18

---

## 1. 状态定义（唯一口径）

| 状态          | 含义                     | 进入条件           | 退出条件                         |
| ------------- | ------------------------ | ------------------ | -------------------------------- |
| `Draft`       | 规格撰写中，未评审       | spec.md 存在       | 用户场景与验收标准齐备，通过评审 |
| `In Review`   | 规格已完备，等待确认     | Draft 退出         | 获得明确批准（"同意实现"）       |
| `In Progress` | 代码实现中               | 批准通过，进入开发 | 代码完成且测试通过               |
| `Verified`    | 实现完成且浏览器验证通过 | 实现完成           | browser-verification.md 记录齐全 |
| `Shipped`     | 已合并到主干并上线       | 验证通过           | 合并后无回归                     |
| `Blocked`     | 被外部依赖或决策阻塞     | 发现阻塞           | 阻塞解除                         |
| `Abandoned`   | 明确不做                 | 决策记录           | 归档说明原因                     |

**铁律**：`Shipped` 和 `In Progress` 的 spec，其 `spec.md` 的 Status 字段必须同步更新。状态失真比没有状态更危险。

---

## 2. 组合总表

| #   | Spec                        | 状态                                                                                                                                                     | 依赖              | 计划文档 | 验证记录 | 首次提交   | 末次提交   |
| --- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | -------- | -------- | ---------- | ---------- |
| 001 | company-website             | Shipped                                                                                                                                                  | —                 | ✅       | —        | 2026-01-13 | 2026-01-13 |
| 002 | landingpage-admin           | Shipped                                                                                                                                                  | 001               | ✅       | —        | 2026-01-13 | 2026-01-13 |
| 003 | integrate-landingpage-admin | Shipped                                                                                                                                                  | 002               | ❌       | —        | 2026-01-13 | 2026-01-13 |
| 004 | dabang-local-studio         | Shipped                                                                                                                                                  | —                 | ✅       | —        | 2026-07-22 | 2026-07-25 |
| 005 | image-privacy               | Shipped                                                                                                                                                  | 004               | ✅       | —        | 2026-07-25 | 2026-07-25 |
| 006 | video-resize                | Shipped                                                                                                                                                  | 004               | ✅       | —        | 2026-07-27 | 2026-07-27 |
| 007 | video-crop-canvas           | Shipped                                                                                                                                                  | 004, 006          | ✅       | ✅       | 2026-07-29 | 2026-07-30 |
| 008 | pdf-toolkit                 | Shipped                                                                                                                                                  | 004               | ❌       | —        | 2026-08-03 | 2026-08-03 |
| 009 | background-remover          | Shipped                                                                                                                                                  | 004               | ❌       | —        | 2026-08-03 | 2026-08-03 |
| 010 | analytics                   | Shipped                                                                                                                                                  | 004               | ✅       | —        | 2026-08-05 | 2026-12-09 |
| 011 | image-adjust                | Shipped                                                                                                                                                  | 005               | ❌       | —        | 2026-08-12 | 2026-08-12 |
| 012 | image-mosaic                | Shipped                                                                                                                                                  | 005               | ✅       | ✅       | 2026-09-05 | 2026-09-05 |
| 013 | image-watermark             | Shipped                                                                                                                                                  | 005               | ✅       | ✅       | 2026-09-05 | 2026-09-08 |
| 014 | pdf-page-tools              | Shipped                                                                                                                                                  | 008               | ✅       | ✅       | 2026-09-17 | 2026-09-17 |
| 015 | pdf-watermark-page-numbers  | Verified                                                                                                                                                 | 013, 014          | ❌       | ✅       | 2026-09-17 | 2026-09-17 |
| 016 | i18n                        | **Shipped（档案缺失）**                                                                                                                                  | 004               | ❌       | ❌       | 2026-09-25 | 2026-09-25 |
| 017 | pro-license                 | Verified                                                                                                                                                 | 004, 013/015, 016 | ❌       | ✅       | 2026-09-29 | 2026-09-30 |
| 018 | workflows-templates         | **Verified**（Chromium 158 已实测；Firefox/Safari 待补测）                                                                                               | 017, 009, 016     | ✅       | ✅       | 2026-10-01 | 2026-12-09 |
| 019 | local-runtime-mvp           | In Progress（代码/385 单测/CLI+MCP 实测全通；待宿主机真实视频与 Docker 镜像补测）                                                                        | 017, 018          | ✅       | ✅       | 2026-12-10 | 2026-12-10 |
| 020 | workflow-harness-recipe     | In Progress（代码/单测/Studio 构建/真实 Pandoc+Ollama DAG/Windows 硬烧录/5 内置零代码 Adapter 与 Skill 分发全通；待真实浏览器交互与 Agent 宿主人工补测） | 018, 019          | ✅       | ✅       | 2026-12-10 | 2026-12-10 |
| 021 | pro-automation-recipes      | In Progress（代码/202 单测/Studio `+0.97 kB` 懒加载构建/Windows Watch Folder E2E 全通；待浏览器人工补测）                                                | 017, 020          | ✅       | ✅       | 2026-12-11 | 2026-12-11 |

---

## 3. 三个必须知晓的严重问题

### 🟢 P0（Chromium 158 端到端验证通过；Firefox/Safari 待补测）— 018 已进入 `Verified`

- **背景**：2026-10-18 审计发现 2026-10-12 提交 `2abb7f16`（`Merge branch '018-workflows-templates'`）实为 shop-assistant 改动，当时 018 尚未实现，已回退为 `In Review` 并按 `tasks.md` 重新排期。
- **进展（2026-12-09）**：已完成全部实现、Shop Assistant 独立抽离、NFR-004 Studio 首屏 ORT 剥离（`@repo/segment-core/config`，根入口 JS `-113.2 KB` / 零 `onnxruntime`）、`T022`（FR-016 五平台官方规范复核）、`T002`（OQ-001~003 定稿），并完成 **Chromium 158 生产构建端到端实测**（US1–US6、5 模板、20×12 MP 耗时 `5.44 s`、零 EXIF、零上传、`/sw.js` 离线重载全通，见 `018-workflows-templates/browser-verification.md`）。
- **当前门禁**：状态已同步为 **`Verified`**（Chromium 158 已实测；Firefox / Safari 与在线 176 MB ISNet 模型首次下载/缓存命中待人工补测）。完成补测并上线稳定后升为 `Shipped`。

### 🟠 P1 — 依赖断裂：016-i18n 目录不存在

017 与 018 均声明依赖 `016-i18n`，且 git 显示 `Merge branch '016-i18n'`（2026-09-25）已完成，但 `specs/` 下**没有 016 目录**。依赖无法追溯验证，后续 spec 引用 016 的文案约定时无处可查。

### 🟡 P2 — 流程覆盖率仅 50%

- 18 个 spec 中，**9 个有 plan.md，2 个有 tasks.md，6 个有 browser-verification.md**。
- 001/002 有完整 tasks.md 且全部勾选完成，**其余 16 个 spec 无任务分解记录**。无法回答"这个功能当初拆成了哪些任务、各自花了多久"，也就无法估算、无法复盘、无法改进。
- 003 的 `Created` 字段原为模板占位符 `[DATE]`，已于 2026-12-10 回填为 `2026-01-13`；该 spec 其余内容仍为空模板，补写或归档待 PM 决策。

---

## 4. 交付节奏实测（用于后续估算）

近 11 个 spec（004–018）的实际跨度：

| 类型                        | 实际耗时                   | 说明                       |
| --------------------------- | -------------------------- | -------------------------- |
| 单工具插件（005/006/011）   | 1–2 天                     | 复用共享 core，改动集中    |
| 中型功能（007/013/014/015） | 1–4 天                     | 含重构与浏览器验证         |
| 商业化功能（017）           | 2 天                       | 但事后追加 10+ 个 fix 提交 |
| 平台能力（018 规格）        | 1 天完成规格，**0 天实现** | 规格质量高，实现未发生     |

**可用的估算基线**：单个工具插件约 1–2 天；需要抽取共享包的重构约 3–4 天；跨端商业化功能约 5–8 天（含验证）。018 这类平台级能力，应按 **8–12 天**估算，而非 1 天。

---

## 5. 后续待办 spec（2026-12-10 按 ADR-004 重排）

| 编号 | 内容                                                           | 前置          | 备注                                                                                                                                                                                           |
| ---- | -------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 019  | **Local Runtime MVP + 内置 MCP**（`In Progress`）              | 017, 018      | 合并原 020 `@dabang/mcp`；先交付 Bun CLI / Docker 托管 Studio + FFmpeg/Whisper/Ollama + 无 DOM 图片能力                                                                                        |
| 020  | **AI-First Workflow Harness & 声明式 Recipe**（`In Progress`） | 018, 019      | 按 ADR-004：v2 声明式 DAG Recipe、零代码 `adapter.yaml`（CLI/HTTP/外部 MCP）、静态校验与分级信任、异步批量 MCP、官方 Agent Skill、Studio `/review/<jobId>`、收束 `ai-chat`（Open-Core 全免费） |
| 021  | **Pro 自动化与 Recipe 编排效率**（`In Progress`，Pro）         | 017, 020      | Watch Folder 监听、Cron 定时增量调度、Recipe/预设库与便携包同步、Studio Schema 驱动可视化编排/调试、ES256 离线凭证打通（见 `specs/021-pro-automation-recipes/`）                               |
| 022  | Tauri v2 桌面客户端                                            | 019, 020, 021 | 封装 Studio + Local Runtime，补齐托盘、全局快捷键、右键菜单、原生拖拽文件夹监听                                                                                                                |
| —    | PDF 知识库模板（已升级融入 020 文档 CLI + 本地 LLM 样板）      | 020           | 以零代码 `pandoc`/`markitdown` Adapter + 本地 LLM 摘要验证                                                                                                                                     |

> 010-analytics 已于 2026-12-09 完成 Studio 埋点、`/e` 采集管线与可观测性接入（`767be81`）并标记为 `Shipped`，解除 019/020 前置阻塞。

---

## 6. 维护规则

1. **状态变更即时更新**：spec 进入或离开 `In Progress` / `Verified` / `Shipped` 时，同步更新本表与 spec 文件。
2. **合并前对照**：任何标注 `Merge branch 'XXX'` 的提交，必须在本表中该 spec 为 `In Progress` 时才允许合并。
3. **分支名即契约**：分支名必须与实际内容对应，禁止在同名分支下夹带无关功能（018→shop-assistant 即为反例）。
4. **每季度复核**：清理 `Abandoned` 归档，重估 `Draft` 积压。

---

## 7. 状态字段修正的执行方式（2026-10-18 记录）

本表第 2 节的「组合总表」是**当前权威状态**。以下 spec 文件内的 `**Status**` 字段仍显示旧的 `Draft`，尚未同步：

| spec 文件               | 文件内现值                         | 应为                                                   |
| ----------------------- | ---------------------------------- | ------------------------------------------------------ |
| 001-company-website     | Shipped（✅ 已于 2026-12-10 同步） | Shipped                                                |
| 002-landingpage-admin   | Shipped（✅ 已于 2026-12-10 同步） | Shipped                                                |
| 004-dabang-local-studio | Shipped（✅ 已于 2026-12-10 同步） | Shipped                                                |
| 005-image-privacy       | Shipped（✅ 已于 2026-12-10 同步） | Shipped                                                |
| 006-video-resize        | Shipped（✅ 已于 2026-12-10 同步） | Shipped                                                |
| 007-video-crop-canvas   | Shipped（✅ 已于 2026-12-10 同步） | Shipped                                                |
| 008-pdf-toolkit         | Shipped（✅ 已于 2026-12-10 同步） | Shipped                                                |
| 009-background-remover  | Shipped（✅ 已于 2026-12-10 同步） | Shipped                                                |
| 010-analytics           | Shipped（已于 2026-12-09 同步）    | Shipped                                                |
| 014-pdf-page-tools      | Shipped（✅ 已于 2026-12-10 同步） | Shipped                                                |
| 018-workflows-templates | Verified（已于 2026-12-09 同步）   | Verified（Chromium 158 已实测；Firefox/Safari 待补测） |

**为何未直接改**：本工作区位于 WSL 挂载盘（`//wsl.localhost/...`），当前工具链对**已有文件的原地覆盖**受限
（`sed -i` 的 rename、`Edit` 的备份写入、脚本直写均被拒绝），仅支持创建新文件。
因此 018 的状态更正改以独立文件落盘：[`018-workflows-templates/DELIVERY-STATUS.md`](./018-workflows-templates/DELIVERY-STATUS.md)。

**执行记录（2026-12-10）**：上表 9 个仍为 `Draft` 的历史 spec（001/002/004/005/006/007/008/009/014）
已全部把 `**Status**` 字段同步为 `Shipped`（✅ 已于 2026-12-10 同步）；010、018 此前已同步。
**003-integrate-landingpage-admin 另需处理**：该 spec 从未被填写过，全文仍是模板占位符
（`[FEATURE NAME]`、`[DATE]`、`$ARGUMENTS`），无任何实际内容。其 `**Created**: [DATE]` 已回填为
`2026-01-13`（✅ 已于 2026-12-10 同步，与组合总表首次提交日期一致）；是否补写规格说明或标记为
`Abandoned` 并归档，仍待 PM 决策，本次不擅自变更其 `Status`。

---

## 8. 治理待办

| #   | 事项                                     | 建议动作                                                                                                                        | 优先级  |
| --- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------- |
| 1   | 018 待 Firefox/Safari 与在线模型下载补测 | 代码、单测、FR-016 复核、OQ 定稿及 Chromium 158 E2E 已完成（状态 `Verified`）；待 Firefox/Safari 手测与上线回归后升为 `Shipped` | 🟡 P2   |
| 2   | 其余历史 spec 状态字段失真               | ✅ 已于 2026-12-10 同步：9 个历史 spec（001/002/004/005/006/007/008/009/014）已改为 `Shipped`（010、018 此前已同步）            | ✅ 完成 |
| 3   | 003 为空模板                             | `Created` 已回填（见第 7 节）；补写规格或归档仍待 PM 决策                                                                       | 🟠 P1   |
| 4   | 016 档案                                 | ✅ 已于 2026-10-18 补写                                                                                                         | ✅ 完成 |
| 5   | 010-analytics 闭环                       | ✅ 已于 2026-12-09 完成 Studio 埋点与 `/e` 采集管线（`767be81`）                                                                | ✅ 完成 |
| 6   | 验证覆盖率 33%                           | DoD 强制浏览器验证                                                                                                              | 🟠 P1   |
| 7   | 003 的 `Created: [DATE]` 占位符          | ✅ 已于 2026-12-10 回填 2026-01-13                                                                                              | ✅ 完成 |
