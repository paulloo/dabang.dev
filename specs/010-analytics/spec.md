# Feature Specification: 隐私优先的产品统计（Analytics）

**Feature Branch**: `010-analytics`
**Created**: 2026-08-05
**Status**: Shipped
**Input**: 战略文档《Dabang.dev 产品战略与执行规划》第十六章已定义核心指标（北极星 = Weekly Successful Local Jobs），但代码库目前**零埋点**，这些指标一个都算不出来。本切片建立能真实测出这些指标的统计管线，且不违背 local-first 的隐私承诺。

## Overview

给 dabang.dev 官网和 app.dabang.dev（Studio）建立两套性质不同的统计：官网用 Cloudflare Web Analytics 拿流量基线（零埋点、零维护）；Studio 自建事件管线，测量**发生在浏览器内存里、没有任何页面跳转的"本地任务"**——这部分是所有第三方统计工具的盲区，也是本切片的核心价值。

统计的目的只有一个：回答"该继续投入哪个插件、哪里在坏"。任何不能支撑这个决策的字段都不采集。

## 隐私红线（决策前置）

**这一节是硬约束，实现时不得以"多采一点也无妨"为由突破。违反本节的 PR 一律拒绝。**

产品定位写明"文件默认不上传服务器""不通过数据锁定用户"。统计系统是这条承诺最容易被侵蚀的地方，因此红线以**代码白名单**形式落地，而不是文档里的君子协定。

### 绝不采集

| 项 | 原因 |
|---|---|
| 文件名 | 常含姓名、公司名、订单号 |
| 文件内容、缩略图、任何派生数据 | 违反核心承诺 |
| EXIF / GPS / 拍摄设备 | image-privacy 插件的存在就是为了清除它们 |
| AI 对话内容（ai-chat） | 同上 |
| **精确文件字节数** | 见下方说明 |
| 精确分辨率 | 与字节数组合可近似锁定具体文件 |
| 完整 referrer URL | 可能含私有页面路径与查询参数 |
| IP 地址落库 | Worker 内可见但绝不写入任何存储 |
| 原始 error message | 几乎必然把文件名带出来 |

**为什么精确字节数也不行**：精确字节数 + 时间戳几乎构成文件指纹，足以把"同一个文件出现在不同用户设备上"关联起来——这恰恰是产品承诺不做的事。因此文件大小**只上报分桶**。

### 允许采集

枚举值、分桶值、耗时数值、浏览器能力位。全部为低基数、不可逆推到个人的维度。

### 唯一的跨会话标识

`anon_id`：客户端生成的随机 UUID，存 localStorage，只发往自有域名，不用 cookie、不跨站、不关联任何个人信息。

这是本方案中唯一"能认出同一个人下周又来了"的机制，也是留存指标成立的前提。它必须：默认开启但**显式告知**、**一键关闭**、尊重 DNT/GPC、关闭时**完全不发起请求**（不是发了再丢弃）。

## Goals

- 让北极星指标 Weekly Successful Local Jobs 成为可以每周打开就看到的真实数字。
- 测出激活率（60 秒内完成首次处理）与次周留存。
- 按插件 × 浏览器切出质量指标，回答"哪个插件在哪个浏览器上一直在坏"。
- 插件作者**不写任何遥测代码**；第三方插件**无法伪造**自己的使用量与成功率。
- 全链路成本趋近于零（CF 免费额度内），无第三方脚本。

## Non-Goals（本切片不做）

- 会话回放、热力图、点击流。
- 用户级画像、分群、定向推送。
- A/B 实验框架。
- 官网与 Studio 的跨域归因（"这个用户从哪篇博客来、最后完成了任务"）。需要跨站标识，与隐私立场冲突。
- 实时看板。日级 rollup 足够支撑周决策。
- 反作弊 / 刷量防护。早期接受该风险，见「已知限制」。
- 插件市场的安装量、开发者数等生态指标。等 Hub 存在后再单独设计。

## 架构

```
dabang.dev (Astro/web worker)
  └── Cloudflare Web Analytics beacon        零埋点，只回答"人从哪来、看了几页"

app.dabang.dev (Studio SPA)
  ├── @repo/plugin-sdk 埋点
  │     ├── 自动：包裹 usePluginWorker.run()
  │     └── 显式：trackJob() 供不走 worker 协议的插件调用
  ├── 批量缓冲 → POST /e（同源，studio 自己的薄 Worker）
  │     └── zod 白名单校验 → Analytics Engine（原始事件，保留 3 个月）
  └── apps/api Cron（每日 03:00 UTC）
        └── AE SQL API → 聚合 → Neon PG（长期趋势 + 留存）
              └── apps/app /analytics 看板（tRPC 读 PG）
```

### 为什么给 studio 单独加一个薄 Worker

`apps/studio/wrangler.jsonc` 目前是纯静态资源配置，**没有 `main`**；`apps/api` 没有公网路由（仅通过 web worker 的 service binding 暴露）。因此采集端点需要新落点。

选择在 studio 内加 `worker.ts`（非 `/e` 请求转发给 `ASSETS` 绑定），理由：

1. **同源** —— 无 CORS 预检，省掉每次上报前的一次 OPTIONS 往返。
2. **不易被拦截** —— 独立第三方统计域名是广告拦截器的首要目标；同源路径存活率显著更高。
3. **不用给 api 开公网路由** —— 保持现有"api 只走 service binding"的安全边界不变。

路径取名 `/e`，避开 `analytics` / `track` / `collect` 等被拦截规则命中的关键词。

## "一个 Job" 的定义

**一个 job = 一次插件对一个输入的处理。**

批量压缩 10 张图 = **10 个 job**，每个 job 的 `batch_size` 字段记为 10。

这条口径必须先钉死。若按"一次批处理算一次"，用户一次拖 50 张图和一次处理 1 张图会被计为同等价值，导致北极星指标系统性低估产品的真实产出。

## 埋点位置

[`packages/plugin-sdk/src/use-plugin-worker.ts`](packages/plugin-sdk/src/use-plugin-worker.ts) 的 `run()` 已经完整区分了 `done` / `error` / 提前终止三种结局，是天然的收口点。

| 方式 | 覆盖插件 | 机制 |
|---|---|---|
| **自动** | image-optimize、image-privacy、pdf-toolkit、background-remover | 在 `usePluginWorker` 内包裹 `run()`，从返回的 `PluginWorkerResponse` 推出结果与耗时。**插件源码零改动** |
| **显式** | video-resize、video-compress、ai-chat | SDK 导出 `trackJob()`，在各自的 queue / convert 收口处调用。这三个不走 worker 协议 |

`plugin_id` 通过 SDK 提供的 React context 注入：Studio 的每个插件路由（`apps/studio/routes/*.tsx`）用 `<AnalyticsPluginProvider pluginId="...">` 包一层，钩子从 context 读取。**插件包本身一行不改**——归属信息由宿主提供，而不是插件自己声明，这也是"插件无法伪造身份"的实现基础。

**关键性质：计数发生在宿主，不是插件自报。** 未来第三方插件进入 Hub 时，无法伪造或刷高自己的成功率与使用量——这对插件市场的指标可信度是刚需，也是现在就把埋点放在 SDK 层而非插件层的根本原因。

`trackJob()` 的签名必须只接受枚举与数值，不接受任意对象，从类型层面堵死"顺手多传点东西"。

## 事件模型

只有 4 个事件。字段为白名单，插件不能传自由文本。

| 事件 | 触发时机 | 字段 |
|---|---|---|
| `session_start` | Studio 加载完成，每会话一次 | `browser`、`app_version`、`has_simd`、`has_webgpu`、`has_opfs` |
| `job_start` | 任务入队 | `plugin_id`、`job_type`、`size_bucket`?、`batch_size`? |
| `job_done` | 成功收口 | 同上 + `duration_ms`、`ms_since_session_start` |
| `job_error` | 失败或用户取消 | 同上 + `duration_ms`、`error_code` |

`size_bucket` 与 `batch_size` **可选**：自动埋点路径（包裹 `usePluginWorker`）只能知道 plugin_id、job_type、耗时与结局，无法知道单次调用的文件大小与批次规模——这些是调用方的上下文。想要这两个维度的插件通过显式 `trackJob()` 补充。核心指标（北极星、成功率、耗时）不依赖它们，因此自动路径的覆盖已经足够。

`plugin_id` 与 `job_type` 服务端强制匹配 `^[a-z0-9_-]{1,48}$`。这不只是格式校验：它从结构上杜绝了插件把文件名塞进 `job_type` 的可能。

环境能力探测并入 `session_start`——它们在同一时刻产生，拆成两个事件只会让每个会话多一次上报而不多任何信息。

`app_version` 由构建时注入（Vite `define`），用于把指标异常与某次发版对齐。

### `ms_since_session_start` 的设计意图

激活指标定义为"60 秒内完成首次处理"。把这个时间差**在客户端算好再上报**，服务端就完全不需要重建会话、不需要存会话表、也不需要存时间戳序列。一个 double 消掉一整张表。

### 枚举定义

```
size_bucket:  lt_1mb | 1_10mb | 10_100mb | gt_100mb
error_code:   user_cancelled | worker_terminated | unsupported_format
            | decode_failed | encode_failed | oom
            | model_download_failed | gpu_unavailable | unknown
browser:      <family>_<major>，如 chrome_128、safari_17（由 UA 解析，低基数）
```

`error_code` 由 SDK 内的映射函数从原始错误推导，**原始 message 永不离开设备**。映射不到的一律归为 `unknown`——宁可丢失细节，不可泄露文件名。

## 采集端点：`POST /e`

**传输**：客户端在内存里缓冲事件，满 20 条或每 10 秒或 `visibilitychange → hidden` 时 flush。主用 `fetch(..., { keepalive: true })`，失败降级 `navigator.sendBeacon`。上报失败**静默丢弃、不重试**——统计数据丢一点无所谓，绝不能因为统计影响用户的任务。

**服务端校验**（zod，边界处严格校验，符合项目 TS 规范）：

- 单请求体 ≤ 16KB，单批 ≤ 50 条事件（AE 限制为每次 Worker 调用最多 250 个 data point，50 留足余量）。
- 严格白名单：未知字段、超出枚举的值、超出范围的数值一律拒绝该条事件。
- 无论校验结果如何**一律返回 204**，不向客户端泄露校验细节；被拒事件计入一个独立的 `_rejected` data point 用于自我观测。

**绝不写入**：`request.headers.get("cf-connecting-ip")` 及任何 IP 派生值。Worker 内可见，但不得进入 `writeDataPoint`。

## Analytics Engine Schema

数据集：`dabang_studio_events`。绑定：`STUDIO_EVENTS`。

```
index:    anon_id
blob1:    event          blob2: plugin_id     blob3: job_type
blob4:    error_code     blob5: size_bucket   blob6: browser
blob7:    app_version    blob8: caps          （"simd,webgpu,opfs" 三位标志拼成的短串）
double1:  duration_ms    double2: batch_size  double3: ms_since_session_start
```

校验被拒的事件写入同一数据集，`blob1 = _rejected`，不带任何其它维度，仅用于自我观测。

`duration_p50_ms` / `duration_p95_ms` 用 AE 的 `quantileExactWeighted(q)(double1, _sample_interval)` 计算，以 `_sample_interval` 为权重消除采样偏差。

**为什么 index 用 `anon_id`**：AE 的 index 就是采样键，官方建议设为"customer ID 一类的标识"。这样一旦触发采样，同一用户的事件会被整体保留或整体丢弃，而不会被撕碎成半个用户——对留存和激活这类需要用户级完整性的指标至关重要。UUID 为 36 字节，远低于 index 的 96 字节上限。

## Rollup 与 PG Schema

### 为什么必须 rollup

AE **只保留 3 个月**（官方文档确认）。北极星是周指标，只看 3 个月等于永远看不到年度曲线，也就无法区分"这个插件在真实增长"与"上周发了条推带来一波峰值"。

更关键的是：AE **不支持 JOIN / UNION，只能单表查询**（官方文档确认）。"上周活跃的用户这周还在不在"是集合交集运算，**在 AE 里根本写不出来**。留存指标必须落 PG 计算，这不是优化选择，是能力缺失。

### Cron

放在 `apps/api`（已有 Hyperdrive 连 Neon）。`triggers.crons: ["0 3 * * *"]`，新增 `scheduled` handler。

查询 AE SQL API：`POST https://api.cloudflare.com/client/v4/accounts/{account_id}/analytics_engine/sql`，需 secret `CF_ANALYTICS_API_TOKEN`（Account Analytics Read 权限）与 `CF_ACCOUNT_ID`。

**所有日期一律 UTC**，不做本地时区转换，避免跨时区口径漂移。

**幂等**：按 `date` 全部使用 upsert（`ON CONFLICT DO UPDATE`），同一天重跑结果一致。这是刚需——cron 失败后必须能安全补跑。

### Drizzle 表（`db/schema/analytics.ts`）

| 表 | 主键 | 列 | 用途 |
|---|---|---|---|
| `analytics_daily` | (date, plugin_id, job_type) | jobs_started, jobs_done, jobs_error, duration_p50_ms, duration_p95_ms | 北极星与长期趋势 |
| `analytics_quality_daily` | (date, plugin_id, browser) | jobs_done, jobs_error | 质量指标按浏览器切 |
| `analytics_active_days` | (date, anon_id) | — | 留存的集合运算，**只有这两列** |
| `analytics_visitors` | anon_id | first_seen_date, activated, activation_ms | 激活率 |
| `analytics_capability_daily` | (date, browser, has_webgpu, has_simd, has_opfs) | sessions | 兼容性决策 |

`analytics_active_days` 与 `analytics_visitors` 是本方案中**唯二**含跨会话标识的存储，保留 400 天后由同一个 cron 清理。这一点必须写进隐私声明。

## 指标计算

- **北极星（Weekly Successful Local Jobs）** = `analytics_daily.jobs_done` 按 ISO 周求和。
- **激活率** = `analytics_visitors` 中 `activated = true` 占当周新增 anon_id 的比例。`activated` 在 rollup 时判定：该 anon_id 的首个 `job_done` 且 `ms_since_session_start <= 60000`。
- **次周留存** = `analytics_active_days` 自连接：W 周出现过的 anon_id 中，在 W+1 周再次出现的比例。
- **质量指标** = `jobs_done / (jobs_done + jobs_error)`，可按插件、按浏览器切。

## 用户控制

- **默认开启**，首次访问显示一条**不遮挡界面**的可关闭提示条，说明采集什么、不采集什么，并链接隐私声明。
- 设置面板提供开关，**关闭后不再生成 `anon_id`、不再发起任何 `/e` 请求**（而非发送后丢弃）。
- 尊重 `navigator.doNotTrack === "1"` 与 `navigator.globalPrivacyControl === true`：命中则默认关闭。
- localStorage key：`dabang.analytics.enabled`、`dabang.analytics.aid`。用户清除浏览器数据即完全重置。
- 官网需新增/更新隐私声明页，如实描述 `anon_id`、保留期与关闭方式。

**隐私声明与开关必须与采集功能同一批次上线**，不得先采集、后补开关。

## 错误处理

统计是旁路系统，**任何失败都不得影响用户的任务**。

- SDK 内所有埋点调用包在 try/catch 内，异常吞掉并计一个本地计数器，绝不向上抛。
- 上报失败静默丢弃，不重试、不排队堆积、不阻塞 UI。
- `/e` 端点内部异常一律返回 204。
- Cron rollup 失败需能被发现：失败时写一条结构化日志，并保证下次运行可安全补跑历史日期。

## 测试策略

遵循项目 TDD 规范，覆盖率 ≥ 80%。核心逻辑全部设计为纯函数以便测试。

**单元测试**
- 事件白名单校验：未知字段、越界枚举、超长值被正确拒绝。
- `size_bucket` 分桶边界（0、1MB±1、100MB±1）。
- `error_code` 映射：确认**任意含文件名的原始 message 都不会出现在输出中**（这条是隐私红线的回归测试，必须有）。
- opt-out 门控：关闭时 `fetch` / `sendBeacon` **零调用**（用 spy 断言）。
- `ms_since_session_start` 计算与激活判定边界（59999 / 60000 / 60001）。
- `usePluginWorker` 包裹后：`done` / `error` / 卸载终止三条路径分别产出正确事件，且原有 resolve/reject 行为不变。

**转换层测试**
- AE 查询结果 → PG 行的转换写成纯函数，脱网测试。
- rollup 幂等性：同一份输入跑两次，PG 结果一致。

**集成测试**
- `POST /e` 的 fetch handler：合法批量、超限批量、畸形 JSON 三类输入，均返回 204，且 `writeDataPoint` 调用次数符合预期（mock env）。

## 分期实施

| 阶段 | 内容 | 说明 |
|---|---|---|
| **P0** | 官网开启 Cloudflare Web Analytics | 零代码，先拿到流量基线 |
| **P1** | SDK 埋点 + studio worker + `/e` + AE 写入 + **隐私声明与开关** | 开关必须与采集同批上线 |
| **P2** | PG schema + cron rollup | 数据开始沉淀为长期资产 |
| **P3** | `apps/app/routes/(app)/analytics.tsx` 看板 | 接管现有空壳页面，走 tRPC |

P1 上线后即使没有看板，数据也在积累——先开始采集比先做看板重要，因为历史数据无法追溯补齐。

## 已知限制

诚实记录，避免日后误读指标：

1. **localStorage 被清除 / 换设备 → 计为新用户。** 留存指标是**系统性低估**。应看趋势变化，不迷信绝对值。
2. **AE 采样**：当前量级不会触发。一旦触发，去重用户数变为基于 `_sample_interval` 的估计值。缓解路径：届时把 `(date, anon_id)` 由 SDK 直接旁路写入 PG，绕开 AE 采样。
3. **广告拦截器**：同源 `/e` 显著降低但不消除被拦风险。被拦时 job 计数偏低，且偏差在技术型用户中更大。
4. **端点无鉴权，可被伪造刷数据。** 已有的批量上限、体积上限、字段白名单只能限制破坏规模，不能防止伪造。早期接受此风险；若 Hub 上线后插件排名依赖这些数字，必须重新设计（届时需要签名或服务端校验）。
5. **无跨域归因**：无法回答"从官网哪个页面来的用户最终完成了任务"。这是隐私立场的主动取舍。

## 验收标准

- [ ] 官网 Cloudflare Web Analytics 有数据。
- [ ] 8 个插件全部产出 job 事件；批量 10 个输入产生 10 条 `job_done`，每条 `batch_size = 10`。
- [ ] 关闭开关后，DevTools Network 面板中**无任何 `/e` 请求**。
- [ ] DNT 开启的浏览器首次访问即为关闭状态。
- [ ] 隐私红线回归测试通过：构造含文件名的错误，确认上报载荷中不含该文件名。
- [ ] Cron 连续运行 7 天，`analytics_daily` 数据完整；手动重跑某一天，结果不变（幂等）。
- [ ] 看板能显示：周北极星曲线、激活率、次周留存、按插件×浏览器的成功率。
- [ ] 隐私声明页已上线，内容与实际采集行为一致。
