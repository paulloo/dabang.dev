# 018 交付状态追踪（更新于 2026-12-09）

**结论：核心代码、5 个内置图片模板、Studio 路由/Worker 集成以及单元/组件测试均已完成并通过；尚待真实多浏览器人工验证（T029）与规格复核后方可标为 `Shipped`。**

## 核实结果

| spec 承诺的交付物 | 实际状态（2026-12-09 核实） |
|---|---|
| `packages/workflow-core/` | ✅ 已实现（契约、5 项能力、运行器、5 个内置模板；`npx tsc -b` 与 Vitest 全绿） |
| `packages/segment-core/` | ✅ 已实现（从 `background-remover` 抽离配置/预处理/后处理/会话；`npx tsc -b` 与测试全绿） |
| `apps/studio/workers/workflow.worker.ts` | ✅ 已实现（含 `workflow-handler.ts`，按需动态加载 `segment-core` / ORT；`workflow-handler.test.ts` 全绿） |
| `apps/studio/routes/workflows/` & `components/workflows/` | ✅ 已实现（`/workflows`、`/workflows/$templateId` 与首页入口；组件测试与 `studio:build` 全绿） |
| `plugins/background-remover` 回归 | ✅ 已迁移至 `@repo/segment-core`，现有测试全绿 |
| `browser-verification.md` | ❌ 待执行 T029（需在真实 Chrome / Firefox / Safari 手动验证并建档） |
| Success Criteria（8 条） | ⏸ 部分满足（单元测试、typecheck、background-remover 回归与首页入口已就绪；浏览器实测与 FR-016 官方复核待完成） |

> 注：2026-10-18 审计发现的历史误判（`2abb7f16` 夹带 shop-assistant）已于 2026-12-09 彻底清理，Shop Assistant 已抽离至独立项目 `dabang-shop-assistant`。

## 当前状态

`In Progress` —— 代码实现与自动化单测/组件测试完成，等待多浏览器人工验证（T029）。

`spec.md` 与 `specs/README.md` 已同步为 `In Progress`。

## 实现任务清单

见 [`tasks.md`](./tasks.md)：共 30 项任务（T001–T030），Phase 1–6 开发与自动化测试（除 T002 / T022 规格复核外）已全部完成，仅剩 Phase 7 真实浏览器实测（T029）与最终收口（T030）。

## 门禁规则

在 `tasks.md` 全部勾选 **且** `browser-verification.md` 记录齐全之前：

- [ ] 本 spec 不得标记为 `Shipped`
- [ ] 不得创建 019 的分支（019 依赖本 spec 的 `Workflow` 数据结构并需先完成 018 验收）
- [x] 首页「工作流/模板」入口已接通真实路由，PDF 知识库保留「即将推出」且不可点击

## 仍然悬空的事项

- [ ] **T029** 真实多浏览器（Chrome / Firefox / Safari）手动验证并记录 `browser-verification.md`（US1–US6、去背景首次下载与缓存命中、20 张图性能 < 60s、Network 面板零上传且只请求一次模型）
- [ ] **T002** spec 的 3 个 Open Questions（OQ-001 缩放方案 / OQ-002 亚马逊长边 / OQ-003 去背景边距）—— 依赖 T029 实测后定稿
- [ ] **T022** FR-016 模板参数表的「复核」列对照各平台官方卖家帮助逐条确认
- [ ] **T030** 完成上述事项并将 `specs/README.md` 与 `spec.md` 状态升为 `Shipped`
