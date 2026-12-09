# 018 交付状态追踪（更新于 2026-12-09）

**结论：核心代码、5 个内置图片模板、Studio 路由/Worker 集成、NFR-004 入口包体积优化、FR-016 官方复核以及 Chromium 158 生产构建端到端验证均已完成；当前状态为 `Verified (Chromium; Firefox/Safari pending)`，待 Firefox / Safari 人工补测、在线 176 MB 模型下载实测及上线稳定后方可升为 `Shipped`。**

## 核实结果

| spec 承诺的交付物 | 实际状态（2026-12-09 核实） |
|---|---|
| `packages/workflow-core/` | ✅ 已实现（契约、5 项能力、运行器、5 个内置模板；`npx tsc -b` 与 Vitest 全绿） |
| `packages/segment-core/` | ✅ 已实现（含 `@repo/segment-core/config` 纯配置子路径，消除 Studio 首屏 ORT 泄露，根入口 JS `508.4 KB → 395.3 KB` / `-22.3%`） |
| `apps/studio/workers/workflow.worker.ts` | ✅ 已实现（含 `workflow-handler.ts`，按需动态加载 `segment-core` / ORT；`workflow-handler.test.ts` 与生产构建按需分包全绿） |
| `apps/studio/routes/workflows/` & `components/workflows/` | ✅ 已实现（`/workflows`、`/workflows/$templateId` 与首页入口；组件测试与 `studio:build` 全绿） |
| `plugins/background-remover` 回归 | ✅ 已迁移至 `@repo/segment-core`，现有测试全绿 |
| `browser-verification.md` | ✅ Chromium 158 实测已归档（US1–US6、20×12 MP 耗时 `5.44 s`、零 EXIF、零上传、5 模板输出、`/sw.js` 离线重载全通）；Firefox / Safari 与在线 176 MB 模型下载待人工补测 |
| FR-016 平台官方复核（`T022`） | ✅ 已完成（2026-12-09 对照 5 个平台官方文档逐条核对通过） |
| Open Questions（`T002`） | ✅ 已定稿（OQ-001 保留 `OffscreenCanvas` high 质量基线并跟进 Firefox/Safari；OQ-002 保留 `2000`；OQ-003 保留默认 `marginPct`） |
| Success Criteria（8 条） | ✅ 已全部核对勾选（标注跨浏览器及在线 176 MB 下载手测跟进） |

> 注：2026-10-18 审计发现的历史误判（`2abb7f16` 夹带 shop-assistant）已于 2026-12-09 彻底清理，Shop Assistant 已抽离至独立项目 `dabang-shop-assistant`。

## 当前状态

`Verified` —— 代码实现、单测/组件测试、FR-016 官方复核、OQ-001~003 结论与 Chromium 158 生产构建 E2E 验证均已完成；等待 Firefox / Safari 人工补测与在线模型下载终验。

`spec.md` 与 `specs/README.md` 已同步为 `Verified`。

## 实现任务清单

见 [`tasks.md`](./tasks.md)：共 30 项任务（T001–T030），Phase 1–6、`T002`、`T022` 与 `T029` Chromium 实测切片均已完成，仅余 Firefox / Safari 跨浏览器与在线 176 MB 下载手测补齐及最终上线升为 `Shipped`（`T030`）。

## 门禁规则

在剩余跨浏览器人工补测完成 **且** 上线后：

- [ ] 本 spec 暂维持 `Verified`，待 Firefox / Safari 补测与发布回归通过后再升为 `Shipped`
- [ ] 不得创建 019 的分支（019 依赖本 spec 的 `Workflow` 数据结构，且须按发布门禁完成上线后 2 周观察）
- [x] 首页「工作流/模板」入口已接通真实路由，PDF 知识库保留「即将推出」且不可点击

## 仍然悬空的事项

- [ ] **T029 剩余人工补测**：Firefox（桌面端）与 Safari（macOS / iOS）人工验证（含 OQ-001 `OffscreenCanvas` 缩放视觉效果与 Worker 兼容性），以及真实在线 176 MB ISNet 模型首次下载与缓存命中手测
- [ ] **T030 最终升态**：完成上述补测并按 `docs/release-checklist.md` 上线回归后，将 `specs/README.md` 与 `spec.md` 状态升为 `Shipped`
