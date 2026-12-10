# Feature Specification: Image Privacy Plugin (EXIF/GPS Stripping)

**Feature Branch**: `005-image-privacy`
**Created**: 2026-07-25
**Status**: Shipped
**Input**: 补齐 Dabang Local 图片场景三件套的最后一件。战略文档第七节要求 Image Optimize + Image Batch + Image Privacy；批处理已折叠进 `image-optimize`，本切片交付独立的 **Image Privacy** 插件——无损查看并剥离 JPEG/PNG/WebP 的 EXIF/GPS/相机等敏感元数据。004 spec 已把 Image Privacy 记为 documented gap，本切片填补它。

## Overview

Image Privacy 让用户在浏览器本地：**导入图片 → 看到自己泄露了什么 → 一键无损剥离 → 下载干净副本**。

它是隐私品牌承诺最直接的体现，且与 Image Optimize 有本质区别：

- Image Optimize 把图片**重编码成 WebP**，改变像素与格式（元数据是顺带丢弃的副作用）。
- Image Privacy **保持像素与格式不变**，只精确删除元数据字节段，输出可继续被浏览器解码的干净副本。

行为模型为 **先看后清（view-then-clean）**：先展示探测到的敏感元数据与风险等级，用户确认后再剥离。

## Goals

- 让"注重隐私的知识工作者、创作者、跨境电商卖家"在上传/分享图片前，一键去除位置与设备指纹。
- 复用现有 Studio 插件架构（manifest / Web Worker / TanStack 路由 / fflate ZIP），验证平台可扩展性，而非另起一套技术。
- 全程本地、离线可用、无网络权限。

## Non-Goals（本切片不做）

- 选择性保留/删除单个字段（第一版为"全清"；先审查再选择性清除留待后续）。
- TIFF / HEIC / RAW 等相机原图格式。
- 写入水印、写入版权信息等"添加元数据"能力。
- 跨插件工作流编排、场景模板、账户、付费。

## User Scenarios

### US-1：卖家去除商品图定位
跨境电商卖家把手机拍的商品图拖进 Image Privacy，看到红色徽章提示"包含 GPS 坐标（住址级）+ iPhone 15 Pro + 拍摄时间"，点 "Clean all"，下载不含任何定位与设备信息、画质完全一致的副本，直接上架。

### US-2：批量清理素材
创作者一次拖入 20 张图，列表逐行显示各自的风险徽章，一键清理后打包为 ZIP 下载，文件名带 `-clean` 后缀、保持原扩展名。

### US-3：确认某图本来就干净
用户拖入一张截图，绿色徽章显示"未发现敏感元数据"，理解无需处理，建立对工具"如实呈现"的信任。

## Functional Requirements

- **FR-001** 插件 MUST 接受 `image/jpeg`、`image/png`、`image/webp`，单张或多张。
- **FR-002** 导入后 MUST 对每个文件读取并展示元数据报告：是否含 GPS（及经纬度）、相机 Make/Model、拍摄时间、软件、敏感字段总数。
- **FR-003** 每行 MUST 显示风险徽章：🔴 含 GPS / 🟡 含相机或时间等指纹 / 🟢 未发现敏感元数据；并可展开查看完整字段列表。
- **FR-004** 剥离 MUST 无损：输出保持原格式与原图像数据字节，仅移除元数据；结果 MUST 仍可被浏览器解码。
- **FR-005** 剥离范围：JPEG 删 `APP1`–`APP15` 与 `COM` 段；PNG 删 `eXIf`/`tEXt`/`iTXt`/`zTXt`/`tIME` chunk；WebP(RIFF) 删 `EXIF`/`XMP ` chunk 并修正容器长度。保留所有图像数据段/chunk。
- **FR-006** 单文件 MUST 支持直接下载；多文件 MUST 支持 `zipSync` 打包下载，文件名加 `-clean` 后缀、保持原扩展名。
- **FR-007** 元数据读取与剥离 MUST 在 Web Worker 中进行，不阻塞主线程（沿用 `usePluginWorker`）。
- **FR-008** 单个文件失败（格式不支持/损坏/超限）MUST 不阻塞队列中其他文件；该行标记 error 并给出原因。
- **FR-009** 读取失败但格式可识别时，MUST 允许仍走保守剥离路径（按 magic bytes 判格式），并在报告中标注"无法读取但已剥离"。
- **FR-010** 插件 MUST 声明 `network: false`、`permissions: ["file:read"]`，并在卡片/页面用朴素语言披露"文件不离开本设备"。

## Non-Functional Requirements

- **NFR-001（隐私）** 无任何网络请求；无 telemetry；读取依赖（exifr）MUST 纯本地运行。
- **NFR-002（性能）** 单张 ≤10MB 图片从导入到出报告目标 <1s；剥离为字节操作，应显著快于重编码。
- **NFR-003（体积）** 新增运行时依赖仅 `exifr`（读取）与 `fflate`（已存在，ZIP）；剥离逻辑自研，无额外重依赖。
- **NFR-004（限制）** 复用 image-optimize 的单文件上限（100MB），超限拒绝并提示。

## Architecture

沿用 004 建立的 Studio 插件模式。

```
plugins/image-privacy/
├── manifest.json
├── package.json                  # @repo/plugin-image-privacy, deps: exifr, fflate, react
├── vite.config.ts                # 供 vitest.workspace.ts 发现
├── tsconfig.json                 # extends packages/typescript-config/react
├── src/
│   ├── index.ts                  # export + import "./styles.css"
│   ├── manifest.ts               # 类型化 re-export
│   ├── protocol.ts               # worker READ / STRIP 消息契约
│   ├── worker.ts                 # 处理 READ（exifr）与 STRIP（strip.ts）
│   ├── ImagePrivacyPlugin.tsx    # UI：dropzone + 报告列表 + Clean all + ZIP
│   ├── styles.css
│   └── lib/
│       ├── metadata.ts           # readMetadata(file) → MetadataReport（包 exifr）
│       ├── metadata.test.ts
│       ├── strip.ts              # stripMetadata(bytes, mime) → 分发 jpeg/png/webp
│       ├── strip.test.ts         # ★ TDD 核心
│       ├── privacy-batch.ts      # QueueItem/Summary/validateFile（镜像 image-batch.ts）
│       └── privacy-batch.test.ts
apps/studio/routes/image-privacy.tsx      # createFileRoute("/image-privacy")
apps/studio/lib/plugin-registry.ts        # 注册 manifest + pluginRoutes 映射
```

### 数据模型

```ts
type MetadataReport = {
  hasGps: boolean;
  gps?: { lat: number; lng: number };
  camera?: string;        // Make + Model
  takenAt?: string;       // DateTimeOriginal
  software?: string;
  tagCount: number;       // 敏感字段总数，驱动风险徽章
  readable: boolean;      // exifr 是否成功读取
  raw: Record<string, unknown>;
};

type RiskLevel = "gps" | "fingerprint" | "clean";

type QueueItem = {
  id: string;
  file: File;
  sourceUrl: string;
  report: MetadataReport | null;
  status: "reading" | "ready" | "cleaning" | "done" | "error";
  clean: { bytes: Uint8Array; url: string; size: number } | null;
  error: string | null;
};
```

### 数据流

1. 拖入/选择 → `validateFile` 过滤 → 每个 file `READ` 进 worker → exifr 解析 → 回填 `report`、算 `RiskLevel`。
2. UI 列表逐行：缩略图 + 风险徽章 + 可展开字段。
3. "Clean all" / 单行清 → `STRIP` 进 worker → `strip.ts` 无损剥离 → `clean`。
4. 下载：单文件直接下；多文件 `zipSync` → ZIP。

## Error Handling

- 不支持格式/损坏/超限 → 该行 error，不阻塞队列（FR-008）。
- exifr 抛错 → `readable: false`，剥离走 magic-bytes 保守路径（FR-009）。
- 剥离后无法解码（理论不应发生）→ 视为该文件失败，保留原文件不下载损坏结果。

## Testing Strategy

遵循 TDD 与 ≥80% 覆盖（项目规则）。沿用 004 惯例：纯逻辑用 Vitest 单测，React 组件靠 `tsc --noEmit` + `bun studio:dev` 手动冒烟。

- **strip.test.ts（核心）**：JPEG/PNG/WebP 各备"带元数据"字节 fixture →
  ① 断言目标段/chunk 被删；② 断言图像数据段字节与原图一致；③ 断言结果仍可解码（magic bytes + 结构完整）。含"本来就干净"的幂等用例，以及损坏输入的容错用例。
- **metadata.test.ts**：含 GPS 的 fixture → `hasGps=true` 且经纬度正确、`RiskLevel="gps"`；无 EXIF fixture → `tagCount=0`、`RiskLevel="clean"`；exifr 失败路径 → `readable=false`。
- **privacy-batch.test.ts**：`validateFile` 接受三格式、拒绝超限与非图片；`buildSummary` 统计正确。

## Success Criteria

- **SC-001** 三种格式各至少一张真实带 GPS 的图，剥离后经独立工具（如 exiftool 心智模型 / 二次 exifr 读取）确认无残留敏感元数据。
- **SC-002** 剥离前后图像像素数据字节完全一致（无损）。
- **SC-003** `bun install && bun studio:dev / build / test` 无需任何新工具链即可运行；无 Rust 依赖。
- **SC-004** 插件在 Studio 首页作为卡片出现，`/image-privacy` 路由可打开，网络披露文案正确显示"文件不离开本设备"。
- **SC-005** lib 单测覆盖 ≥80%。

## Constraints（继承 004）

- 任何重处理 MUST 在 Web Worker 内，绝不在主线程。
- 复用 `packages/ui`（shadcn/ui）与 Tailwind v4 tokens，不另建设计系统。
- 每个卡片/页面 MUST 用朴素语言披露网络访问与文件本地性。
- 遵循 per-package 惯例：`tsconfig` extends `packages/typescript-config/react`；新增 `plugins/image-privacy/vite.config.ts` 供 `vitest.workspace.ts` 发现。
- 不引入 `@testing-library/*`。
