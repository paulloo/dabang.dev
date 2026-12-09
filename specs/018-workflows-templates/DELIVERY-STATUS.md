# ⚠️ 018 交付状态更正（2026-10-18）

**结论：本 spec 的规格已完成且质量很高，但实现尚未开始。此前被误判为已交付。**

## 核实结果

| spec 承诺的交付物 | 实际状态（git 全历史核实） |
|---|---|
| `packages/workflow-core/` | ❌ 从未创建 |
| `packages/segment-core/` | ❌ 从未创建 |
| `apps/studio/routes/workflows/` | ❌ 不存在 |
| `apps/studio/workers/workflow.worker.ts` | ❌ 不存在 |
| `browser-verification.md` | ❌ 不存在 |
| Success Criteria（8 条） | ❌ 一条未勾选 |

**根因**：2026-10-12 的提交 `2abb7f16` 标题为 `Merge branch '018-workflows-templates'`，
但其实际内容是 **shop-assistant 功能的 21 个文件**。分支名与内容不符，
该合并被误当作 018 的交付。

## 更正后的状态

`In Review` —— 规格通过评审，实现待排期。

`spec.md` 顶部的 Status 字段因文件写入限制暂未同步，**以本文件与 `specs/README.md` 为准**。

## 实现任务清单

见 [`tasks.md`](./tasks.md)：共 30 项任务（T001–T030），按平台级能力估算 **8–12 天**，
须**独占一个迭代**，不得与 019 并行。

## 门禁规则

在 `tasks.md` 全部勾选 **且** `browser-verification.md` 记录齐全之前：

- [ ] 本 spec 不得标记为 `Shipped`
- [ ] 首页「工作流/模板」入口不得改为可用状态
- [ ] 不得创建 019 的分支（019 依赖本 spec 的 `Workflow` 数据结构）

## 仍然悬空的事项

- [ ] spec 的 3 个 Open Questions（OQ-001 缩放方案 / OQ-002 亚马逊长边 / OQ-003 去背景边距）—— 任务 T002
- [ ] FR-016 模板参数表的「复核」列 5 行全部为「待」—— 任务 T022
- [ ] 首页对用户的「即将推出」承诺需在实现前保持，或同步改为延期说明