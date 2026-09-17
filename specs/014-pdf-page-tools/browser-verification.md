# 014 — 浏览器验证记录

> **执行记录（2026-09-17）**：由 Claude 用 Playwright（`playwright-core`，装在会话临时目录，
> 不入库）驱动真实 Chromium 二进制自动执行。所有数值为实测，未估算。

| 项 | 值 |
|---|---|
| 浏览器 | Google Chrome for Testing 153.0.8010.12（`chrome-linux64`，headless） |
| 系统 | Linux 5.15.167.4-microsoft-standard-WSL2 |
| 构建 | `bun studio:build` 产物，`vite preview` 本地起服务（生产构建，非 dev） |
| 代码版本 | `014-pdf-page-tools-impl` 分支，commit `ba0af61` |
| 视口 | 1280×900；布局补测 390×844 |

**测试文件**（按 `plan.md` Task 9 Step 1 的脚本生成）：

- `200-pages.pdf`：200 页 A4，每页彩色矩形 + 大号页码，**51 KB**。
- `rotated-scan.pdf`：3 页横版 842×595，第 2 页带 `/Rotate 90`。

**与 spec 条件的差异**：PERF-001 规定「200 页 / 20MB」，本次文档只有 51 KB，页面内容简单，
解析与光栅化成本都远低于真实扫描件。V1–V3 的数据只能证明管线本身不卡，**不能**代替
真实 20MB 扫描件的测量——见文末「未覆盖」。

---

## 结果

| # | 检查 | 实测 | 结论 |
|---|---|---|---|
| V1 | 拖入 `200-pages.pdf` 后切到「页面编辑」，到首张缩略图出现 | 275–328 ms（三次运行）；1.5 s 后已出 28–35 张 | 通过（< 2000 ms） |
| V2 | 快速滚到底再滚回顶（各 40 次 900px 滚轮），`PerformanceObserver('longtask')` | 长任务 0 个，最长 0 ms | 通过（< 200 ms）。headless 下数据偏乐观，见「未覆盖」 |
| V3 | 滚动结束后缩略图数、`performance.memory.usedJSHeapSize` | 200/200 张就绪；JS 堆 10 MB | 通过。缩略图 Blob 不计入 JS 堆，堆外内存未测 |
| V4 | `rotated-scan.pdf` 缩略图方向 | 原始尺寸依次为 240×170、**170×240**、240×170；截图中第 2 页「UP 2」按 `/Rotate 90` 竖排显示 | 通过：pdf.js 已应用页面自身旋转 |
| V5 | 第 2 页右转、第 1 页后插入空白页、删除第 3 页，导出后用 pdf-lib 读回 | 文件名 `rotated-scan-已编辑.pdf`；3 页：`842×595 /Rotate 0`、空白页 `842×595 /Rotate 0`、原第 2 页 **`/Rotate 180`** | 通过：旋转叠加在原 `/Rotate 90` 上（90+90），空白页与参考页同尺寸 |
| V6 | 键盘路径：聚焦「将第 1 页右转 90 度」按 Enter → 聚焦删除按钮按 Enter → 焦点离开后 Ctrl+Z | `aria-live` 播报「第 1 页已右转，现为 90 度」；卡片数 2 → 3；播报「已撤销」 | 通过。未测从页面顶部连续 Tab 到卡片的完整路径 |
| V7 | 有未导出编辑时切换到另一文件 | 弹出 `切换文件会丢弃当前的页面编辑，继续吗？`；确认后显示新文件 3 张卡片；旧文件的 blob URL `fetch` 失败（已 revoke） | 通过 |
| V8 | 全程网络请求来源 | 仅 `http://localhost:4317` 与 `blob:`；无外部请求 | 通过。本次文档未触发 `/_studio/pdfjs/` 字体 / CMap 请求 |
| V9 | 其余三模式 | 拆分网格 3 格均出缩略图，`1,3` 导出 2 页；重排 `3,1` 导出 2 页；转图片第 2 页导出 `rotated-scan-第2页.png` | 通过 |
| V10 | Safari 缩略图 MIME（OQ-001） | — | **未验证**：Linux 上无法运行 Safari |
| V11 | 「更多」菜单：在 `200-pages.pdf` 第 2 页卡片展开 | 菜单可见，95×128px 浮在下方卡片之上；`elementFromPoint` 命中「在第 2 页后插入空白页」按钮本身（未被遮挡）；点击后卡片 200 → 201 | 通过 |
| V12 | 鼠标拖拽排序：把第 6 张卡片（原第 5 页）拖到第 1 张上 | 前 6 张顺序 `1,2,空白,3,4,5` → `5,1,2,空白,3,4` | 通过（桌面鼠标；触屏见 OQ-004） |

补充布局检查（1280 与 390 宽）：`.organize-card` 无横向溢出、页面无横向滚动条，截图人工确认卡片、缩略图、按钮不重叠。

### 验证过程中发现并修复的缺陷

1. **样式表损坏（commit `ba0af61`）**。T5 / T8 的样式改动以第一个 `.pdf-note {` 为锚点，而它位于
   `.page-grid` 之前的选择器列表里，导致一段规则被复制（旧的 `.page-grid button` 规则反而后出现并生效），
   且 `.pdf-dropzone span, .pdf-list span, .pdf-note` 选择器列表被截断。单测与构建都无法发现，
   只在截图中暴露。已从 T5 之前的样式表重建。
2. **卡片溢出列宽（同一 commit）**。卡片操作区四个按钮的最小内容宽度约 152px，大于 132px 的网格列，
   卡片内部轨道被撑开，缩略图与相邻卡片重叠。改为 `grid-template-columns: minmax(0, 1fr)`、
   `min-width: 0`，按钮均分宽度；同时 `align-content: start`，避免同行矮卡片把高度摊给按钮。

### 其他观察

- 控制台有一条 `404`：`/favicon.ico`。`apps/studio/index.html` 自创建起就引用该文件但仓库中不存在，
  与本切片无关，未处理。
- 控制台有一条 `net::ERR_FILE_NOT_FOUND`：来自 V7 故意 `fetch` 已 revoke 的 blob URL，属预期。

---

## Open Questions 结论

- **OQ-001（Safari WebP 编码）**：**未验证**。Chromium 下缩略图正常出图；`thumbnail-renderer.ts` 在 WebP 不可用时回退 JPEG，Safari 实际走哪条路径需在 macOS 上确认。
- **OQ-002（>1000 页 DOM 卡顿）**：**未验证**。只测了 200 页，未出现长任务。
- **OQ-003（长期持有 `PDFDocumentProxy` 的内存增长）**：**部分验证**。200 页滚到底后 JS 堆 10 MB；pdf.js worker 内存与 Blob 堆外内存未测量。
- **OQ-004（触屏拖拽）**：**未验证**。前移 / 后移按钮可用（组件测试覆盖），触屏设备未测。

## 未覆盖（需人工补测）

- 真实 20MB 级扫描件的 PERF-001 / PERF-003，最好在非 headless 的中端笔记本上用 DevTools Performance 面板录制。
- Firefox、Safari（含 iOS）全部条目。
- 屏幕阅读器实际朗读（本次仅检查了 `aria-live` 区域文本）。
