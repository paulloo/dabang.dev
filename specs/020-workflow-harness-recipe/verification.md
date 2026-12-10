# Verification Record: AI-First Workflow Harness 与声明式 Recipe（020）

**Spec**: `specs/020-workflow-harness-recipe/spec.md`  
**Plan**: `specs/020-workflow-harness-recipe/plan.md`  
**Branch**: `020-workflow-harness-recipe`  
**Date**: 2026-12-10  
**Environment**: Windows 11 (`win32/x64`, 31.8 GB RAM, 28 CPUs), Bun 1.4.5, Vitest 4.0.18, FFmpeg 2026-01-14, whisper-cli (`ggml-small`), Ollama `127.0.0.1:11434`, Pandoc 2.12

---

## 1. 自动化测试与静态检查

| 检查项                       | 命令                                                                                                                                       | 结果                               | 备注                                                                                                                                                                                                                           |
| :--------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `workflow-core` 单测         | `bun run test -- packages/workflow-core --run`                                                                                             | ✅ 16 files / 107 passed           | 含 `dag.test.ts`（DAG 校验、环检测、v1 归一化、多输入 `mux` 局部重跑、100 节点 `<50ms` 校验）                                                                                                                                  |
| `local-engines` 单测         | `bun run test -- packages/local-engines --run`                                                                                             | ✅ 3 files / 48 passed             | 含 `declarative-adapters.test.ts`（`pandoc.adapter.yaml`、`template-argv` 注入防护、`external-mcp` stdio 与公网阻断、Strata/Ollama/LM Studio 探测与硬件推荐）                                                                  |
| `local-runtime` 单测         | `bun run test -- apps/local-runtime --run`                                                                                                 | ✅ 2 files / 14 passed (1 skipped) | 含 `harness.test.ts`（SHA-256 信任锁定与 1 字节篡改拦截、异构 `pandoc + Ollama + external-mcp` 异步 MCP、多输入视频字幕烧录 DAG + 禁覆盖原文件 + `/review` 编辑与局部重跑 `mux`）；1 条 skipped 为 Windows 管理员 symlink 权限 |
| `studio` 变更域单测          | `bun run test -- apps/studio/routes/review/ apps/studio/lib/workflows/describe-step.test.ts apps/studio/lib/plugin-registry.test.ts --run` | ✅ 3 files / 18 passed             | 覆盖 `/review/$jobId` 字幕保存+局部重跑、图片 Before/After 滑块、全部新 `WORKFLOW_ERROR_CODES` en/zh 词条校验、`dev.dabang.ai.chat` 从主目录移除                                                                               |
| 复合 TypeScript 检查         | `bunx tsc --build packages/workflow-core packages/local-engines apps/local-runtime` & `bun studio:typecheck`                               | ✅ 0 errors                        | —                                                                                                                                                                                                                              |
| ESLint（全部 46 个变更文件） | `bunx eslint --max-warnings=0 <46 touched files>`                                                                                          | ✅ 0 errors, 0 warnings            | 仓库其余未触碰文件存在 2 个历史遗留 lint error（`apps/api/lib/email.ts`, `apps/app/components/auth/login-dialog.tsx`）                                                                                                         |
| Studio 生产构建 + 资产检查   | `bun studio:build` (`vite build && bun scripts/check-dist-assets.ts`)                                                                      | ✅ Passed                          | `routeTree.gen.ts` 已自动生成 `/review/$jobId` 懒加载路由；移除 `ai-chat` 入口后根包零回归                                                                                                                                     |

> 注：全量跑 `apps/studio` 时，未改动文件 `apps/studio/components/pro/ProSuccessPage.test.tsx` 中有 1 条既有重试定时用例偶现 `called 2 times`（与 `020` 无关，单独记录待后续排查）。

---

## 2. 本机真实环境 CLI 与异构 DAG 端到端实测

### 2.1 `local:doctor --json` + `local:adapters --json` + `local:validate`

- `bun run local:doctor -- --json`：成功输出本机硬件画像（`win32/x64`, `31.8 GB RAM`, `recommendedWhisperModel: "ggml-base"`）、Ollama（16 个真实本地模型）/ LM Studio / Strata 三方探测结果及 `ffmpeg` / `whisper-cpp` 状态。
- `bun run local:adapters -- --json`：成功发现 5 个适配器，其中零代码声明式 `packages/local-engines/adapters/pandoc.adapter.yaml` 实测探测到宿主机 **`pandoc 2.12`**（`available: true`, `trust: "builtin"`, SHA-256 已计算，`loadErrors: []`）。
- `bun run local:validate -- video-subtitles-translate-burn --json`：退出码 `0`，`ok: true`，`executionOrder: ["extract", "transcribe", "translate", "mux"]`，`diagnostics: []`。

### 2.2 真实异构 DAG 端到端实测（零代码 `pandoc` CLI + 真实本机 Ollama）

- 输入：临时隔离工作区 `sample.html` + 声明式 Recipe `digest.yaml`（`pandoc.to-markdown` → `llm.summarize-transcript` 调用本机 Ollama `gemma3:1b-it-qat`）。
- 执行命令：`bun run local:run -- <tmp>/digest.yaml --dir <tmp> --input "*.html" --json`
- 实测结果（退出码 `0`）：
  - `to_md`（`pandoc.to-markdown`）：`done`（`103 ms`），产出 `sample.to_md.md`（`146 B`, `text/markdown`）；
  - `summarize`（`llm.summarize-transcript`）：`done`（`10,433 ms`），产出 `sample.summary.md`（`367 B`, `role: "review-primary"`）；
  - 自动写入隔离输出目录 `dabang-output/<jobId>/` 与 `.dabang-job.json`，并返回 `reviewUrl: "http://127.0.0.1:4173/review/<jobId>"`。

### 2.3 Windows 宿主机 FFmpeg 字幕硬烧录（`burn`）与软封装（`soft`）实测

- 输入：含空格与 Windows 盘符路径的 MP4（`Sample Clip I How it works.mp4`）+ 中英双语字幕（`你好世界 / Hello Dabang`）。
- **`burn` 硬烧录模式**：
  - 成功输出 `h264`（`yuv420p`, `+faststart`）+ `aac`，进度回调正常触发；
  - `signalstats` 帧像素亮度验证：原视频 `YMAX=29` → 烧录后 `YMAX=243`，证明中英文字幕像素已真正压制进视频画面（微信 / 手机相册 / 浏览器无需字幕轨即可直接显示）。
- **`soft` 软封装模式**：
  - 成功无重编码封装 `mov_text` 字幕轨，且 `disposition.default = 1`。

---

## 3. 待人工补测项（升为 `Verified` 前）

- [ ] 浏览器打开真实运行的 `http://127.0.0.1:4173/review/<jobId>`，实测真实 MP4 跑通 `video-subtitles-translate-burn` 并在界面完成字幕双栏改字 + 一键重新封装。
- [ ] 在 Claude Code / Codex 宿主中加载 `skills/dabang-local/SKILL.md` 完成一次自然语言驱动的真实对话验收。
