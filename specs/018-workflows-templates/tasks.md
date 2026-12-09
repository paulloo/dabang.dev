---
description: "018 工作流引擎与场景模板的实现任务清单（2026-10-18 重新排期）"
---

# Tasks: 工作流引擎与场景模板（018）

**输入规格**: `specs/018-workflows-templates/spec.md`
**实现计划**: `docs/superpowers/plans/2026-10-02-018-workflows-templates.md`
**排期依据**: `docs/process/workflow.md`
**状态总账**: `specs/README.md`

---

## ⚠️ 排期说明（务必先读）

**本 spec 的规格与实现计划均已完成且质量很高，但实现尚未开始。**

核实结论（2026-10-18）：

- `packages/workflow-core/` 与 `packages/segment-core/` 在 git 全历史中**从未被创建**
- `apps/studio` 下无 `routes/workflows/`、无 `workers/workflow.worker.ts`
- 无 `browser-verification.md`
- spec 的 Success Criteria **一条未勾选**

2026-10-12 的提交 `2abb7f16` 标题为 `Merge branch '018-workflows-templates'`，但实际内容是 **shop-assistant 的 21 个文件**——分支名与内容不符，导致 018 被误判为已交付。

**因此本清单是「首次实现」清单，不是收尾清单。** 预估按平台级能力计：**8–12 天**，须独占一个迭代。

---

## Phase 0：启动前（0.5 天）

- [x] **T001** 复核实现计划 `docs/superpowers/plans/2026-10-02-018-workflows-templates.md`
  **做什么**：通读 2479 行计划，确认与当前代码库一致（`image-core`、`plugin-sdk`、`model-core` 的接口是否仍与计划假设相同）
  **为什么**：计划写于 2026-10-02，距今 16 天，期间已合入 shop-assistant 等改动
  **验收**：
  - [x] 计划中引用的每个源文件都存在
  - [x] 计划中依赖的导出签名与当前代码一致
  - [x] 发现的偏差已记录，并同步修订计划
  **涉及**：`docs/superpowers/plans/2026-10-02-018-workflows-templates.md`
  **预估**：3h

- [x] **T002** 关闭 spec 的 3 个 Open Questions（OQ-001 / OQ-002 / OQ-003）
  **做什么**：逐条给出结论并回写 spec 对应章节
  **为什么**：DoD 要求 Open Questions 全部有结论；OQ-001 影响 `image.resize` 实现方式（浏览器 API vs 分步减半 vs Rust/Wasm）
  **验收**：
  - [x] OQ-001：确定缩放实现方案，并说明依据（Chromium 158 实测 20×12 MP 耗时 `5.44 s`、画质锐利，保留 `OffscreenCanvas` `imageSmoothingQuality: "high"` 为基线；附 Firefox/Safari 手工视觉跟进）
  - [x] OQ-002：确定亚马逊模板长边 `2000`（Chromium 158 实测 20×12 MP 平均体积 `219.8 KB`，兼顾放大镜与体积）
  - [x] OQ-003：确定去背景开启时保持模板默认 `marginPct` 原值（抠图保留原构图且不紧裁，默认留边已开箱合规）
  **预估**：2h ｜ **依赖**：T001

---

## Phase 1：共享抠图包 `segment-core`（1.5 天）

> 先抽包再实现，因为 background-remover 的现有测试是回归安全网。**顺序不可颠倒。**

- [x] **T003** [P] 建立 `packages/segment-core` 包骨架
  **做什么**：package.json、tsconfig、index.ts 导出；照搬 `packages/image-core` 的配置
  **验收**：
  - [x] `packages/segment-core` 包配置与导出建立（采用源码导出 + `emitDeclarationOnly`）
  - [x] `npx tsc -b` 通过（沿用 CLAUDE.md 的 typecheck 约定）
  **预估**：1h

- [x] **T004** [P] 迁移 `config.ts` 的 `ISNET_ASSET` 与 `PREPROCESS_CONFIG`
  **做什么**：从 `plugins/background-remover/src/config.ts` 迁入
  **验收**：
  - [x] 值与原文件逐字节一致
  - [x] background-remover 改为从新包导入，其测试仍全绿
  **预估**：1h

- [x] **T005** 迁移 `lib/preprocess.ts` 与 `lib/postprocess.ts`
  **做什么**：连同测试一起迁移，保持函数签名不变
  **验收**：
  - [x] preprocess/postprocess 的测试随文件迁移并通过
  - [x] 无重复实现残留
  **预估**：3h ｜ **依赖**：T003, T004

- [x] **T006** 封装 `createSegmentSession` / `cutout`（原计划名 `createSegmenter`）
  **做什么**：从 `segment.worker.ts` 抽出 ORT 会话创建与推理逻辑，含运行时资源路径的导入
  **验收**：
  - [x] background-remover 改为调用 `createSegmentSession`，行为不变
  - [x] background-remover 现有测试全部通过（回归安全网）
  - [x] `release()` 可释放会话，反复调用不泄漏
  **预估**：4h ｜ **依赖**：T005

---

## Phase 2：`workflow-core` 契约层（2 天）

- [x] **T007** 定义 `kinds.ts`（bytes / image）
  **验收**：
  - [x] `Pixels` 与 image-core 结构类型兼容，且与 `ImageData` 兼容
  - [x] typecheck 通过
  **预估**：1h ｜ **依赖**：T001

- [x] **T008** 定义 `capability.ts`（Capability / RunContext / Resources 契约）
  **验收**：
  - [x] 签名与 spec FR-002 完全一致
  - [x] 进度由运行器在步骤边界上报，能力自身不上报
  **预估**：1.5h ｜ **依赖**：T007

- [x] **T009** `workflow.ts` — zod schema + `validateWorkflow`
  **做什么**：实现 FR-003 的两项类型链检查 + 每步 options 校验
  **验收**：
  - [x] 首步输入为 bytes、末步输出为 bytes，不符则 `invalid_workflow`
  - [x] 相邻步骤类型不匹配时报错并**指出第几步**
  - [x] 空步骤、未知 capability 分别返回对应错误码
  **预估**：3h ｜ **依赖**：T008

- [x] **T010** `registry.ts` — 能力注册表
  **验收**：未知 id 返回 `unknown_capability`；注册顺序无关
  **预估**：1h ｜ **依赖**：T008

- [x] **T011** `errors.ts` — 7 个错误码的单一来源
  **验收**：与 spec FR-008 列表完全一致，无遗漏无多余
  **预估**：0.5h ｜ **依赖**：T008

---

## Phase 3：能力实现与测试（2.5 天）

> **TDD：测试任务排在实现之前**（沿用 002 的 tasks.md 组织方式）

- [x] **T012** `image.decode` — 先写测试
  **验收**：
  - [x] 沿用 `decodeToImageData`，遵守像素预算
  - [x] 超出预算时缩小并在结果标注 `clamped`
  **预估**：2h ｜ **依赖**：T011

- [x] **T013** `image.resize` — 先写测试
  **验收**：
  - [x] 长边计算正确
  - [x] `upscale: false` 时小图保持原尺寸
  **预估**：2h ｜ **依赖**：T012

- [x] **T014** `image.fit` — 先写测试（能力尺寸计算抽纯函数）
  **验收**：
  - [x] 四种比例 × 两种模式的输出尺寸正确
  - [x] `contain` 的边距与填充色正确（**检查角落像素值**）
  - [x] 透明背景、极端长宽比均正确
  - [x] 不改变总像素规模
  **预估**：4h ｜ **依赖**：T013

- [x] **T015** `image.encode` — 先写测试
  **验收**：
  - [x] 三种格式的 MIME 正确
  - [x] JPEG 铺 `background` 后透明区成为 `#FFFFFF`
  - [x] `maxBytes` 逐级降质的成功路径与 `size_limit_unreachable` 失败路径
  - [x] 输出不含 EXIF（单元测试已验证走像素重编码路径；真实样图待 T029 验证）
  **预估**：4h ｜ **依赖**：T014

- [x] **T016** `image.remove-background` — 先写测试
  **验收**：
  - [x] 依赖 `resources.segmenter`，未提供时返回 `model_not_ready`
  - [x] 产出带透明通道的主体
  **预估**：2h ｜ **依赖**：T006, T015

---

## Phase 4：运行器（1.5 天）

- [x] **T017** `runner.ts` — `runFile`
  **验收**：
  - [x] 纯逻辑，不依赖 Worker，可直接测试
  - [x] 每个步骤边界检查 `ctx.signal`
  - [x] 失败返回错误码与出错步骤序号
  **预估**：3h ｜ **依赖**：T016

- [x] **T018** `runner.ts` — `runBatch`
  **验收**：
  - [x] **一次只处理一个文件**以控制内存
  - [x] 单文件失败不影响整批，其余照常完成（US3）
  - [x] 取消时当前文件标 `cancelled`，后续保持 `pending`（US4）
  - [x] `execute` 用注入的假实现，不发真实请求
  **预估**：3h ｜ **依赖**：T017

- [x] **T019** 运行器测试补齐
  **验收**：进度单调递增、`model_not_ready`、取消后各项状态正确
  **预估**：2h ｜ **依赖**：T018

---

## Phase 5：Worker 与模板数据（1.5 天）

- [x] **T020** `apps/studio/workers/workflow.worker.ts`
  **验收**：
  - [x] 沿用 `usePluginWorker` 协议，**不扩展协议本身**
  - [x] `prepare` 校验工作流，仅在含去背景步骤时动态 import ORT（FR-013）
  - [x] `run` 接收 transfer 的 ArrayBuffer，结果字节 transfer 回主线程
  - [x] `cancel` 中止 AbortController
  **预估**：4h ｜ **依赖**：T019

- [x] **T021** `templates/*.ts` — 5 个内置模板
  **验收**：
  - [x] 全部通过 `validateWorkflow`
  - [x] `z.toJSONSchema` 可导出
  - [x] 用固件图跑完整流水线，断言输出尺寸、格式、体积上限
  **预估**：4h ｜ **依赖**：T020

- [x] **T022** 对照平台官方文档复核 FR-016 参数表
  **做什么**：复核 5 个模板的比例、尺寸、体积要求，逐条填入 spec 表格的「复核」列
  **为什么**：spec 明确要求「上线前须对照各平台官方卖家帮助复核」
  **验收**：
  - [x] 5 行「复核」列全部完成（已于 2026-12-09 核对 Amazon Seller Central、TikTok Shop Seller Academy、Shopify Help Center、小红书图文规范、YouTube Help）
  - [x] 与第三方整理的规范有出入时，以官方文档为准并记录
  **预估**：2h ｜ **依赖**：T021

---

## Phase 6：界面（1.5 天）

- [x] **T023** `packages/workflow-core/src/templates/effective.ts`
  **验收**：开关为开时去背景步骤插在 decode 之后，否则不插入；模板数据本身不变
  **预估**：2h ｜ **依赖**：T021

- [x] **T024** `lib/workflows/messages.ts` — 中英文文案
  **验收**：模板名称与说明、能力名称、错误码全部有 en/zh（FR-021）
  **预估**：2h ｜ **依赖**：T023

- [x] **T025** `routes/workflows/index.tsx` 模板列表
  **验收**：5 张卡片显示名称、平台说明、关键参数；PDF 卡片标「即将推出」且**不可点击**
  **预估**：2h ｜ **依赖**：T024

- [x] **T026** `routes/workflows/$templateId.tsx` 运行页
  **验收**：
  - [x] 六项内容齐备（步骤列表、去背景开关、拖放区、队列、操作、复制并编辑）
  - [x] 复用 image-core 的 `ImageDropZone`
  - [x] 未知 templateId 显示「未找到模板」并给返回链接
  - [x] Pro 按钮两种状态正确（免费用户见升级链接，Pro 见「即将推出 019」且禁用）
  **预估**：5h ｜ **依赖**：T025

- [x] **T027** 首页 `routes/index.tsx` 卡片改为真实入口
  **验收**：移除「即将推出」标签；工作流卡片链到 `/workflows`；模板标签链到各运行页；PDF 仍不可点
  **预估**：1.5h ｜ **依赖**：T026

- [x] **T028** 组件测试
  **验收**：TemplateList（PDF 卡不可点）、WorkflowRunPage（未知模板、Pro 两态、开关与同意流程）
  **预估**：2h ｜ **依赖**：T027

---

## Phase 7：验证与合并（1 天）

- [ ] **T029** 浏览器验证并记录 `browser-verification.md`（Chromium 158 E2E 已完成并建档；Firefox / Safari 及在线 176 MB 模型下载待人工补测）
  **验收**：
  - [x] US1–US6 逐条实测（Chromium 158 生产 `vite preview` 全通，含 5 个模板、EXIF 剥离、`/sw.js` 离线重载）
  - [ ] 去背景首次下载与缓存命中（Chromium 已实测 176 MB 同意弹窗、零未授权请求与关闭拒绝流程；真实在线模型下载与缓存命中待手动补测）
  - [x] 20 张图的性能实测（NFR-003 要求 60 秒内；Chromium 158 实测 20×12 MP 为 **5.44 s**，均体积 **219.8 KB**）
  - [x] **Network 面板确认零上传**；开去背景时只请求一次模型（Chromium 实测无去背景 20 张批处理仅加载懒 Worker 脚本、0 外部/API/ORT 请求，未同意前 0 模型请求；在线单次模型下载待手动补测）
  - [ ] Chrome / Firefox / Safari 三浏览器（✅ Chrome / Chromium 158 已实测并归档 `browser-verification.md`；⏸ Firefox / Safari 待手动补测）
  **预估**：5h ｜ **依赖**：T028

- [ ] **T030** 逐条核对 Success Criteria 与 DoD（Chromium 与规格文档已同步为 `Verified`；待 Firefox/Safari 手测与上线后升 `Shipped`）
  **验收**：
  - [x] spec 中 Success Criteria 全部勾选（已基于 Chromium 158 E2E 与 FR-016 官方复核同步，并标注跨浏览器与在线模型下载待补测项）
  - [x] `bun run test` 相关测试全绿（预先存在的 `routes/models.test.tsx` 失败不计；当前 `models.test.tsx` 亦已通过）
  - [x] 各包 typecheck 无新增错误
  - [x] background-remover 行为不变，测试全绿
  - [ ] `specs/README.md` 状态更新为 `Shipped`（当前已同步为 `Verified（Chromium；Firefox/Safari pending）`，待多浏览器补测与上线后再升 `Shipped`）
  **预估**：2h ｜ **依赖**：T029

---

## 依赖关系总览

```
T001 ─┬─▶ T002
      │
      ├─▶ T003 ─▶ T004 ─▶ T005 ─▶ T006 ─┐
      │                                  │
      └─▶ T007 ─▶ T008 ─▶ T009          │
                 ├─▶ T010               │
                 └─▶ T011               │
                      └─▶ T012 ─▶ T013 ─▶ T014 ─▶ T015 ─▶ T016 ─▶ T017 ─▶ T018 ─▶ T019
                                                                                        │
                                                                                        ▼
                                                                          T020 ─▶ T021 ─▶ T022
                                                                                        │
                                                                                        ▼
                                              T023 ─▶ T024 ─▶ T025 ─▶ T026 ─▶ T027 ─▶ T028
                                                                                        │
                                                                                        ▼
                                                                                   T029 ─▶ T030
```

**关键路径**：T001 → T007 → T008 → T011 → T012…T016 → T017 → T018 → T019 → T020 → T021 → T022 → T023…T028 → T029 → T030

---

## 质量要求（合并前逐条确认）

- [x] 所有能力为纯函数，除注入的 `resources` 外不依赖全局状态、不发网络请求
- [x] 每个能力的参数只含可 JSON 序列化的值，字段带 `.describe()`，可用 `z.toJSONSchema` 导出
- [x] 测试命令用 **`bun run test`**，不是 `bun test`
- [x] `apps/studio` 内会被测试导入的代码用**相对路径**，不用 `@/`
- [x] 核心路径零网络请求（Chromium 158 Network 实测零上传 / 零外部 / 零 ORT 请求，已归档）
- [x] 输出不含 EXIF（Chromium 158 实测 20 张含真实 `APP1/IFD0` EXIF 样图及 5 个模板输出零 EXIF）
- [x] 分支内不含本 spec 范围外的改动（防 018→shop-assistant 式夹带）
- [x] 未实现/未验收完成的功能**不更新** spec 为 `Shipped`（当前保持 `Verified`，待 Firefox/Safari 补测与上线后再升 `Shipped`）