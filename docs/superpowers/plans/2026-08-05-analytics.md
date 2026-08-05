# 隐私优先产品统计 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 建立一条能真实测出北极星指标 *Weekly Successful Local Jobs*、激活率与次周留存的统计管线，且不采集任何可关联到用户文件或身份的数据。

**Architecture:** 官网（dabang.dev）用 Cloudflare Web Analytics 拿流量基线，零代码。Studio（app.dabang.dev）自建：`@repo/plugin-sdk` 内的埋点层缓冲事件 → 同源 `POST /e` → Cloudflare Analytics Engine（原始事件，保留 3 个月）→ `apps/api` 每日 Cron rollup 聚合进 Neon PG（长期趋势 + 留存集合运算）→ `apps/app` 看板经 tRPC 读 PG。

**Tech Stack:** TypeScript 5.8 / Bun ≥1.3、React 19、Zod 4、Cloudflare Workers + Analytics Engine、Hono + tRPC、Drizzle ORM + Neon PostgreSQL、Vitest + happy-dom。

**依据文档：** [`specs/010-analytics/spec.md`](../../../specs/010-analytics/spec.md)。本计划中任何与 spec 冲突之处，以 spec 为准。

## Global Constraints

每个任务的要求都隐含包含本节全部内容。

- **测试命令是 `bun run test`，不是 `bun test`。** Bun 内建的 `test` 子命令会覆盖 `package.json` 里的 `"test": "vitest"` 脚本，用自己的 runner 跑，忽略 vitest 的 happy-dom 环境，报出大量假失败。单包测试用 `bun --cwd <path> run test`。
- **隐私红线（违反即拒绝合并）：** 绝不采集文件名、文件内容、EXIF、AI 对话内容、精确文件字节数、精确分辨率、完整 referrer URL、IP 地址。文件大小只上报分桶；错误只上报枚举码，原始 error message 永不离开设备。
- **统计是旁路系统：** 任何埋点或上报失败都不得影响用户任务。所有埋点调用包在 try/catch 内，异常吞掉不上抛；上报失败静默丢弃，不重试、不堆积。
- **`/e` 端点一律返回 204**，无论校验是否通过，不向客户端泄露校验细节。
- **所有日期一律 UTC**，不做本地时区转换。
- **不可变数据：** 永不原地修改对象/数组，一律返回新副本（`[...queue, event]` 而非 `queue.push(event)`）。
- **TypeScript 规范：** 导出函数必须有显式参数与返回类型；禁止 `any`，外部输入用 `unknown` 再收窄；边界处用 Zod 校验；生产代码禁止 `console.log`。
- **文件规模：** 单文件 200–400 行为宜，800 行为上限。
- **提交信息格式：** `<type>: <description>`，type ∈ {feat, fix, refactor, docs, test, chore, perf, ci}。

---

## File Structure

**新建 —— `packages/plugin-sdk/src/analytics/`**（埋点层，全部为纯函数或薄封装，便于测试）

| 文件 | 职责 |
|---|---|
| `events.ts` | 事件契约：枚举、分桶函数、错误码映射、Zod schema。**客户端与服务端共用** |
| `consent.ts` | 同意状态与匿名 ID 的读写，DNT/GPC 判定 |
| `reporter.ts` | 事件缓冲与上报传输，静默失败 |
| `track.ts` | 运行时单例：`initAnalytics` / `trackJob` |
| `context.tsx` | `AnalyticsPluginProvider` / `usePluginId`，向钩子注入 plugin 归属 |

**新建 —— 其它**

| 文件 | 职责 |
|---|---|
| `apps/studio/worker.ts` | 薄 Worker：`/e` 采集端点，其余转 `ASSETS` |
| `apps/studio/lib/analytics-datapoint.ts` | 事件 → AE data point 的纯映射函数 |
| `apps/studio/components/AnalyticsNotice.tsx` | 首次访问的告知条与开关 |
| `db/schema/analytics.ts` | 5 张统计表 |
| `apps/api/lib/analytics-ae.ts` | AE SQL API 客户端 |
| `apps/api/lib/analytics-rollup.ts` | AE 结果 → PG 行的纯转换 + rollup 编排 |
| `apps/api/lib/analytics-repo.ts` | 指标查询（北极星/激活/留存/质量） |
| `apps/api/routers/analytics.ts` | tRPC 路由 |

**修改**

| 文件 | 改动 |
|---|---|
| `packages/plugin-sdk/src/use-plugin-worker.ts` | 包裹 `run()` 自动埋点；抽出终止消息常量 |
| `packages/plugin-sdk/index.ts` | 导出埋点层 |
| `apps/studio/wrangler.jsonc` | 加 `main`、`run_worker_first`、AE 绑定、ASSETS binding |
| `apps/studio/vite.config.ts` | 注入 `__APP_VERSION__` |
| `apps/studio/routes/__root.tsx` | 初始化埋点 + 挂载告知条 |
| `apps/studio/routes/*.tsx`（8 个） | 各包一层 `AnalyticsPluginProvider` |
| `plugins/{video-resize,video-compress,ai-chat}/src/*.tsx` | 显式 `trackJob()` |
| `apps/api/worker.ts` | 新增 `scheduled` handler |
| `apps/api/wrangler.jsonc` | Cron 触发器 + secrets |
| `apps/api/lib/app.ts` | 挂载 analytics tRPC 路由 |
| `db/schema/index.ts` | 导出 analytics schema |
| `apps/app/routes/(app)/analytics.tsx` | 用真实指标替换假数据 |

---

# Phase P0：官网流量基线

### Task 1: 官网启用 Cloudflare Web Analytics

零代码任务，但**必须最先做**——它是唯一能立刻开始积累数据的动作，而历史流量无法追溯补齐。

**Files:**
- Modify: `docs/deployment.md`

**Interfaces:**
- Consumes: 无
- Produces: 无代码产物

- [ ] **Step 1: 在 Cloudflare Dashboard 开启 Web Analytics**

进入 Cloudflare Dashboard → Analytics & Logs → Web Analytics → Add a site，填入 `dabang.dev`。

选择 **Enable automatic setup**（通过 Cloudflare 代理自动注入 beacon）。由于 `dabang.dev` 已经通过 `apps/web/wrangler.jsonc` 的 route 走 Cloudflare 代理，无需手动往 HTML 里加 script 标签——这也避免了在 Astro 模板里引入第三方脚本。

- [ ] **Step 2: 确认数据上报**

打开 https://dabang.dev，等待约 1 分钟后回到 Web Analytics 面板，确认 Page views 有非零数据。

- [ ] **Step 3: 记录到部署文档**

在 `docs/deployment.md` 末尾追加：

```markdown
## Analytics

- **dabang.dev（官网）**：Cloudflare Web Analytics，Dashboard 自动注入，无代码依赖。只统计页面流量，不涉及产品行为。
- **app.dabang.dev（Studio）**：自建事件管线，见 `specs/010-analytics/spec.md`。
```

- [ ] **Step 4: 提交**

```bash
git add docs/deployment.md
git commit -m "docs: record analytics setup for marketing site"
```

---

# Phase P1：Studio 埋点与采集

### Task 2: 事件契约与枚举

整条管线的类型基础。客户端构造事件、服务端校验事件，用的是**同一份 schema**——这是防止两端漂移的关键。

**Files:**
- Create: `packages/plugin-sdk/src/analytics/events.ts`
- Test: `packages/plugin-sdk/src/analytics/events.test.ts`

**Interfaces:**
- Consumes: 无（仅依赖 `zod`，`@repo/plugin-sdk` 已有该依赖）
- Produces:
  - `SIZE_BUCKETS: readonly ["lt_1mb","1_10mb","10_100mb","gt_100mb"]`、`type SizeBucket`
  - `ERROR_CODES: readonly [...]`、`type ErrorCode`
  - `toSizeBucket(bytes: number): SizeBucket`
  - `class PluginJobError extends Error`（含 `code: ErrorCode`）
  - `toErrorCode(error: unknown): ErrorCode`
  - `WORKER_TERMINATED_MESSAGE: string`
  - `analyticsEventSchema`、`type AnalyticsEvent`
  - `analyticsBatchSchema`、`type AnalyticsBatch`
  - `MAX_EVENTS_PER_BATCH: 50`

- [ ] **Step 1: 写失败的测试**

创建 `packages/plugin-sdk/src/analytics/events.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import {
  analyticsBatchSchema,
  PluginJobError,
  toErrorCode,
  toSizeBucket,
  WORKER_TERMINATED_MESSAGE,
} from "./events";

describe("toSizeBucket", () => {
  it("buckets on exact megabyte boundaries", () => {
    expect(toSizeBucket(0)).toBe("lt_1mb");
    expect(toSizeBucket(1_048_575)).toBe("lt_1mb");
    expect(toSizeBucket(1_048_576)).toBe("1_10mb");
    expect(toSizeBucket(10_485_759)).toBe("1_10mb");
    expect(toSizeBucket(10_485_760)).toBe("10_100mb");
    expect(toSizeBucket(104_857_599)).toBe("10_100mb");
    expect(toSizeBucket(104_857_600)).toBe("gt_100mb");
  });
});

describe("toErrorCode", () => {
  it("uses the explicit code when the plugin supplies one", () => {
    expect(toErrorCode(new PluginJobError("decode_failed", "boom"))).toBe("decode_failed");
  });

  it("maps worker termination to its own code", () => {
    expect(toErrorCode(new Error(WORKER_TERMINATED_MESSAGE))).toBe("worker_terminated");
  });

  it("maps abort to user_cancelled", () => {
    expect(toErrorCode(new DOMException("aborted", "AbortError"))).toBe("user_cancelled");
  });

  // 隐私红线回归测试：含文件名的任意错误绝不能把文件名带出来。
  it("never leaks the original message for unrecognised errors", () => {
    const leaky = new Error("failed to decode /Users/paul/发票-张三-2026.png");
    const code = toErrorCode(leaky);
    expect(code).toBe("unknown");
    expect(JSON.stringify(code)).not.toContain("张三");
    expect(JSON.stringify(code)).not.toContain(".png");
  });
});

describe("analyticsBatchSchema", () => {
  const validEvent = {
    event: "job_done" as const,
    plugin_id: "image-optimize",
    job_type: "resize",
    duration_ms: 1200,
    ms_since_session_start: 4000,
  };

  it("accepts a well-formed batch", () => {
    const result = analyticsBatchSchema.safeParse({
      aid: "3f0f8b6e-6f1a-4a2e-9a1e-2b7a5c9d1e34",
      events: [validEvent],
    });
    expect(result.success).toBe(true);
  });

  it("rejects unknown fields so stray data cannot ride along", () => {
    const result = analyticsBatchSchema.safeParse({
      aid: "3f0f8b6e-6f1a-4a2e-9a1e-2b7a5c9d1e34",
      events: [{ ...validEvent, filename: "secret.png" }],
    });
    expect(result.success).toBe(false);
  });

  it("rejects plugin_id and job_type that could carry a filename", () => {
    const result = analyticsBatchSchema.safeParse({
      aid: "3f0f8b6e-6f1a-4a2e-9a1e-2b7a5c9d1e34",
      events: [{ ...validEvent, job_type: "发票-张三.png" }],
    });
    expect(result.success).toBe(false);
  });

  it("rejects batches larger than the cap", () => {
    const result = analyticsBatchSchema.safeParse({
      aid: "3f0f8b6e-6f1a-4a2e-9a1e-2b7a5c9d1e34",
      events: Array.from({ length: 51 }, () => validEvent),
    });
    expect(result.success).toBe(false);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

```bash
bun --cwd packages/plugin-sdk run test --run events
```
预期：FAIL，报 `Failed to resolve import "./events"`。

- [ ] **Step 3: 实现**

创建 `packages/plugin-sdk/src/analytics/events.ts`：

```ts
import { z } from "zod";

export const MAX_EVENTS_PER_BATCH = 50;

/** 与 use-plugin-worker 的卸载拒绝路径共用，保证错误码映射稳定。 */
export const WORKER_TERMINATED_MESSAGE = "Worker terminated before request completed";

export const SIZE_BUCKETS = ["lt_1mb", "1_10mb", "10_100mb", "gt_100mb"] as const;
export type SizeBucket = (typeof SIZE_BUCKETS)[number];

export const ERROR_CODES = [
  "user_cancelled",
  "worker_terminated",
  "unsupported_format",
  "decode_failed",
  "encode_failed",
  "oom",
  "model_download_failed",
  "gpu_unavailable",
  "unknown",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

const ONE_MB = 1_048_576;

export function toSizeBucket(bytes: number): SizeBucket {
  if (bytes < ONE_MB) return "lt_1mb";
  if (bytes < 10 * ONE_MB) return "1_10mb";
  if (bytes < 100 * ONE_MB) return "10_100mb";
  return "gt_100mb";
}

/** 插件用它显式声明失败原因；这是唯一能让错误码脱离 "unknown" 的途径。 */
export class PluginJobError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "PluginJobError";
    this.code = code;
  }
}

/**
 * 把任意错误收敛成枚举码。
 *
 * 只识别显式声明与少数结构化信号，其余一律 "unknown" —— 绝不对原始 message
 * 做模糊匹配或转发，因为它几乎必然含有文件名。
 */
export function toErrorCode(error: unknown): ErrorCode {
  if (error instanceof PluginJobError) return error.code;
  if (error instanceof DOMException && error.name === "AbortError") return "user_cancelled";
  if (error instanceof Error && error.message === WORKER_TERMINATED_MESSAGE) {
    return "worker_terminated";
  }
  if (error instanceof RangeError) return "oom";
  return "unknown";
}

// plugin_id / job_type 必须是短小的机器标识。这条正则不只是格式校验：
// 它从结构上杜绝了把文件名塞进这两个字段的可能。
const identifier = z.string().regex(/^[a-z0-9_-]{1,48}$/);
const durationMs = z.number().int().min(0).max(86_400_000);

const jobFields = {
  plugin_id: identifier,
  job_type: identifier,
  // 自动埋点路径拿不到这两个维度，故为可选。见 spec「事件模型」。
  size_bucket: z.enum(SIZE_BUCKETS).optional(),
  batch_size: z.number().int().min(1).max(10_000).optional(),
};

const sessionStartEventSchema = z.strictObject({
  event: z.literal("session_start"),
  browser: z.string().regex(/^[a-z]+_[0-9]{1,4}$/),
  app_version: z.string().max(32),
  has_simd: z.boolean(),
  has_webgpu: z.boolean(),
  has_opfs: z.boolean(),
});

const jobStartEventSchema = z.strictObject({
  event: z.literal("job_start"),
  ...jobFields,
});

const jobDoneEventSchema = z.strictObject({
  event: z.literal("job_done"),
  ...jobFields,
  duration_ms: durationMs,
  ms_since_session_start: durationMs,
});

const jobErrorEventSchema = z.strictObject({
  event: z.literal("job_error"),
  ...jobFields,
  duration_ms: durationMs,
  error_code: z.enum(ERROR_CODES),
});

export const analyticsEventSchema = z.discriminatedUnion("event", [
  sessionStartEventSchema,
  jobStartEventSchema,
  jobDoneEventSchema,
  jobErrorEventSchema,
]);
export type AnalyticsEvent = z.infer<typeof analyticsEventSchema>;

export const analyticsBatchSchema = z.strictObject({
  aid: z.uuid(),
  events: z.array(analyticsEventSchema).min(1).max(MAX_EVENTS_PER_BATCH),
});
export type AnalyticsBatch = z.infer<typeof analyticsBatchSchema>;
```

- [ ] **Step 4: 运行测试确认通过**

```bash
bun --cwd packages/plugin-sdk run test --run events
```
预期：PASS，9 个用例全绿。

- [ ] **Step 5: 提交**

```bash
git add packages/plugin-sdk/src/analytics/events.ts packages/plugin-sdk/src/analytics/events.test.ts
git commit -m "feat: add analytics event contract with privacy-enforcing schema"
```

---

### Task 3: 同意状态与匿名 ID

**Files:**
- Create: `packages/plugin-sdk/src/analytics/consent.ts`
- Test: `packages/plugin-sdk/src/analytics/consent.test.ts`

**Interfaces:**
- Consumes: 无
- Produces:
  - `isPrivacySignalSet(nav: Navigator): boolean`
  - `isAnalyticsEnabled(storage: Storage | null, nav: Navigator): boolean`
  - `setAnalyticsEnabled(storage: Storage | null, enabled: boolean): void`
  - `getAnonId(storage: Storage | null): string`
  - `hasSeenNotice(storage: Storage | null): boolean`
  - `markNoticeSeen(storage: Storage | null): void`

- [ ] **Step 1: 写失败的测试**

创建 `packages/plugin-sdk/src/analytics/consent.test.ts`：

```ts
import { beforeEach, describe, expect, it } from "vitest";
import {
  getAnonId,
  hasSeenNotice,
  isAnalyticsEnabled,
  markNoticeSeen,
  setAnalyticsEnabled,
} from "./consent";

function createStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => void map.delete(key),
    setItem: (key: string, value: string) => void map.set(key, value),
  } as Storage;
}

function createNavigator(signals: { dnt?: string; gpc?: boolean } = {}): Navigator {
  return { doNotTrack: signals.dnt ?? null, globalPrivacyControl: signals.gpc } as Navigator;
}

let storage: Storage;

beforeEach(() => {
  storage = createStorage();
});

describe("isAnalyticsEnabled", () => {
  it("defaults to enabled with no stored choice and no privacy signal", () => {
    expect(isAnalyticsEnabled(storage, createNavigator())).toBe(true);
  });

  it("defaults to disabled when DNT is set", () => {
    expect(isAnalyticsEnabled(storage, createNavigator({ dnt: "1" }))).toBe(false);
  });

  it("defaults to disabled when GPC is set", () => {
    expect(isAnalyticsEnabled(storage, createNavigator({ gpc: true }))).toBe(false);
  });

  it("lets an explicit opt-in override a privacy signal", () => {
    setAnalyticsEnabled(storage, true);
    expect(isAnalyticsEnabled(storage, createNavigator({ dnt: "1" }))).toBe(true);
  });

  it("treats unavailable storage as disabled", () => {
    expect(isAnalyticsEnabled(null, createNavigator())).toBe(false);
  });
});

describe("setAnalyticsEnabled", () => {
  it("drops the anonymous id when disabled", () => {
    const id = getAnonId(storage);
    expect(id).toHaveLength(36);
    setAnalyticsEnabled(storage, false);
    expect(storage.getItem("dabang.analytics.aid")).toBeNull();
  });
});

describe("getAnonId", () => {
  it("is stable across calls", () => {
    expect(getAnonId(storage)).toBe(getAnonId(storage));
  });
});

describe("notice", () => {
  it("is unseen until marked", () => {
    expect(hasSeenNotice(storage)).toBe(false);
    markNoticeSeen(storage);
    expect(hasSeenNotice(storage)).toBe(true);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

```bash
bun --cwd packages/plugin-sdk run test --run consent
```
预期：FAIL，`Failed to resolve import "./consent"`。

- [ ] **Step 3: 实现**

创建 `packages/plugin-sdk/src/analytics/consent.ts`：

```ts
const ENABLED_KEY = "dabang.analytics.enabled";
const ANON_ID_KEY = "dabang.analytics.aid";
const NOTICE_KEY = "dabang.analytics.notice_seen";

// Safari 隐私模式下 localStorage 存取会抛异常。统计是旁路系统，宁可失去
// 数据也不能让它抛到调用方，因此所有存取都吞掉异常。
function readItem(storage: Storage | null, key: string): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeItem(storage: Storage | null, key: string, value: string): void {
  if (!storage) return;
  try {
    storage.setItem(key, value);
  } catch {
    // 忽略：写不进去只影响统计，不影响用户任务。
  }
}

function removeItem(storage: Storage | null, key: string): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // 同上。
  }
}

export function isPrivacySignalSet(nav: Navigator): boolean {
  const dnt = (nav as Navigator & { doNotTrack?: string | null }).doNotTrack;
  const gpc = (nav as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl;
  return dnt === "1" || gpc === true;
}

/**
 * 默认开启，但 DNT/GPC 命中时默认关闭。
 * 用户的显式选择优先于浏览器信号——显式勾选开启就是开启。
 */
export function isAnalyticsEnabled(storage: Storage | null, nav: Navigator): boolean {
  if (!storage) return false;
  const stored = readItem(storage, ENABLED_KEY);
  if (stored === "true") return true;
  if (stored === "false") return false;
  return !isPrivacySignalSet(nav);
}

export function setAnalyticsEnabled(storage: Storage | null, enabled: boolean): void {
  writeItem(storage, ENABLED_KEY, String(enabled));
  if (!enabled) removeItem(storage, ANON_ID_KEY);
}

export function getAnonId(storage: Storage | null): string {
  const existing = readItem(storage, ANON_ID_KEY);
  if (existing) return existing;
  const created = crypto.randomUUID();
  writeItem(storage, ANON_ID_KEY, created);
  return created;
}

export function hasSeenNotice(storage: Storage | null): boolean {
  return readItem(storage, NOTICE_KEY) === "true";
}

export function markNoticeSeen(storage: Storage | null): void {
  writeItem(storage, NOTICE_KEY, "true");
}
```

- [ ] **Step 4: 运行测试确认通过**

```bash
bun --cwd packages/plugin-sdk run test --run consent
```
预期：PASS，9 个用例全绿。

- [ ] **Step 5: 提交**

```bash
git add packages/plugin-sdk/src/analytics/consent.ts packages/plugin-sdk/src/analytics/consent.test.ts
git commit -m "feat: add analytics consent and anonymous id management"
```

---

### Task 4: 上报客户端

**Files:**
- Create: `packages/plugin-sdk/src/analytics/reporter.ts`
- Test: `packages/plugin-sdk/src/analytics/reporter.test.ts`

**Interfaces:**
- Consumes: `AnalyticsEvent`、`MAX_EVENTS_PER_BATCH`（Task 2）
- Produces:
  - `type SendFn = (url: string, body: string) => void`
  - `type Reporter = { enqueue(event: AnalyticsEvent): void; flush(): void; stop(): void }`
  - `createReporter(options: ReporterOptions): Reporter`
  - `type ReporterOptions = { endpoint: string; aid: string; maxBatch?: number; send?: SendFn }`

- [ ] **Step 1: 写失败的测试**

创建 `packages/plugin-sdk/src/analytics/reporter.test.ts`：

```ts
import { describe, expect, it, vi } from "vitest";
import type { AnalyticsEvent } from "./events";
import { createReporter } from "./reporter";

const event: AnalyticsEvent = {
  event: "job_done",
  plugin_id: "image-optimize",
  job_type: "resize",
  duration_ms: 100,
  ms_since_session_start: 500,
};

const AID = "3f0f8b6e-6f1a-4a2e-9a1e-2b7a5c9d1e34";

describe("createReporter", () => {
  it("does not send until the batch cap is reached", () => {
    const send = vi.fn();
    const reporter = createReporter({ endpoint: "/e", aid: AID, maxBatch: 3, send });

    reporter.enqueue(event);
    reporter.enqueue(event);
    expect(send).not.toHaveBeenCalled();

    reporter.enqueue(event);
    expect(send).toHaveBeenCalledTimes(1);

    const [url, body] = send.mock.calls[0];
    expect(url).toBe("/e");
    expect(JSON.parse(body)).toEqual({ aid: AID, events: [event, event, event] });

    reporter.stop();
  });

  it("flushes whatever is buffered on demand", () => {
    const send = vi.fn();
    const reporter = createReporter({ endpoint: "/e", aid: AID, maxBatch: 50, send });

    reporter.enqueue(event);
    reporter.flush();

    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(send.mock.calls[0][1]).events).toHaveLength(1);

    reporter.stop();
  });

  it("is a no-op flush when nothing is buffered", () => {
    const send = vi.fn();
    const reporter = createReporter({ endpoint: "/e", aid: AID, send });

    reporter.flush();

    expect(send).not.toHaveBeenCalled();
    reporter.stop();
  });

  it("clears the buffer even when the transport throws", () => {
    const send = vi.fn(() => {
      throw new Error("network down");
    });
    const reporter = createReporter({ endpoint: "/e", aid: AID, maxBatch: 1, send });

    expect(() => reporter.enqueue(event)).not.toThrow();

    // 缓冲已清空：失败的批次被丢弃而不是无限堆积重试。
    reporter.flush();
    expect(send).toHaveBeenCalledTimes(1);

    reporter.stop();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

```bash
bun --cwd packages/plugin-sdk run test --run reporter
```
预期：FAIL，`Failed to resolve import "./reporter"`。

- [ ] **Step 3: 实现**

创建 `packages/plugin-sdk/src/analytics/reporter.ts`：

```ts
import { MAX_EVENTS_PER_BATCH, type AnalyticsEvent } from "./events";

const FLUSH_INTERVAL_MS = 10_000;

export type SendFn = (url: string, body: string) => void;

export type ReporterOptions = {
  endpoint: string;
  aid: string;
  maxBatch?: number;
  send?: SendFn;
};

export type Reporter = {
  enqueue(event: AnalyticsEvent): void;
  flush(): void;
  stop(): void;
};

function defaultSend(url: string, body: string): void {
  try {
    void fetch(url, {
      method: "POST",
      body,
      keepalive: true,
      headers: { "content-type": "application/json" },
    }).catch(() => {
      // 静默丢弃：统计上报失败不影响任何用户功能。
    });
  } catch {
    // fetch 同步抛出（极少见）时退回 sendBeacon。
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      navigator.sendBeacon(url, new Blob([body], { type: "application/json" }));
    }
  }
}

export function createReporter(options: ReporterOptions): Reporter {
  const { endpoint, aid, maxBatch = MAX_EVENTS_PER_BATCH, send = defaultSend } = options;

  let queue: readonly AnalyticsEvent[] = [];

  function flush(): void {
    if (queue.length === 0) return;
    const batch = { aid, events: queue };
    // 先清空再发送：失败的批次直接丢弃，绝不重试堆积。
    queue = [];
    try {
      send(endpoint, JSON.stringify(batch));
    } catch {
      // 静默。
    }
  }

  function enqueue(event: AnalyticsEvent): void {
    queue = [...queue, event];
    if (queue.length >= maxBatch) flush();
  }

  const timer =
    typeof setInterval === "function" ? setInterval(flush, FLUSH_INTERVAL_MS) : undefined;

  function handleVisibilityChange(): void {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") flush();
  }

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }

  function stop(): void {
    if (timer !== undefined) clearInterval(timer);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    }
    flush();
  }

  return { enqueue, flush, stop };
}
```

- [ ] **Step 4: 运行测试确认通过**

```bash
bun --cwd packages/plugin-sdk run test --run reporter
```
预期：PASS，4 个用例全绿。

- [ ] **Step 5: 提交**

```bash
git add packages/plugin-sdk/src/analytics/reporter.ts packages/plugin-sdk/src/analytics/reporter.test.ts
git commit -m "feat: add buffering analytics reporter with silent failure"
```

---

### Task 5: 埋点运行时与 trackJob

`trackJob()` 返回一个 handle 而不是接受耗时参数——调用方无法伪造耗时，且成对调用在类型上更难写错。

**Files:**
- Create: `packages/plugin-sdk/src/analytics/track.ts`
- Test: `packages/plugin-sdk/src/analytics/track.test.ts`

**Interfaces:**
- Consumes: `AnalyticsEvent`、`toErrorCode`、`SizeBucket`（Task 2）；`createReporter`、`Reporter`（Task 4）；`getAnonId`、`isAnalyticsEnabled`（Task 3）
- Produces:
  - `type JobDescriptor = { pluginId: string; jobType: string; sizeBucket?: SizeBucket; batchSize?: number }`
  - `type JobHandle = { done(): void; error(error: unknown): void }`
  - `initAnalytics(config: InitConfig): () => void`
  - `type InitConfig = { endpoint?: string; appVersion: string; storage?: Storage | null; nav?: Navigator; now?: () => number; reporterFactory?: typeof createReporter }`
  - `trackJob(descriptor: JobDescriptor): JobHandle`
  - `resetAnalyticsForTest(): void`

- [ ] **Step 1: 写失败的测试**

创建 `packages/plugin-sdk/src/analytics/track.test.ts`：

```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { PluginJobError } from "./events";
import type { AnalyticsEvent } from "./events";
import { initAnalytics, resetAnalyticsForTest, trackJob } from "./track";

function createStorage(seed: Record<string, string> = {}): Storage {
  const map = new Map<string, string>(Object.entries(seed));
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => void map.delete(key),
    setItem: (key: string, value: string) => void map.set(key, value),
  } as Storage;
}

const nav = { doNotTrack: null } as Navigator;

function setup(options: { enabled?: boolean } = {}) {
  const sent: AnalyticsEvent[] = [];
  let clock = 1000;
  const storage = createStorage(
    options.enabled === false ? { "dabang.analytics.enabled": "false" } : {},
  );

  const dispose = initAnalytics({
    appVersion: "test",
    storage,
    nav,
    now: () => clock,
    reporterFactory: () => ({
      enqueue: (event: AnalyticsEvent) => void sent.push(event),
      flush: () => {},
      stop: () => {},
    }),
  });

  return { sent, dispose, advance: (ms: number) => void (clock += ms) };
}

afterEach(() => {
  resetAnalyticsForTest();
});

describe("trackJob", () => {
  it("emits job_start then job_done with a measured duration", () => {
    const { sent, advance, dispose } = setup();
    // setup 已发出 session_start，先清掉。
    sent.length = 0;

    const handle = trackJob({ pluginId: "image-optimize", jobType: "resize" });
    advance(250);
    handle.done();

    expect(sent.map((e) => e.event)).toEqual(["job_start", "job_done"]);
    expect(sent[1]).toMatchObject({ event: "job_done", duration_ms: 250 });
    dispose();
  });

  it("maps errors to codes and never carries the original message", () => {
    const { sent, dispose } = setup();
    sent.length = 0;

    const handle = trackJob({ pluginId: "pdf-toolkit", jobType: "merge" });
    handle.error(new Error("cannot read /home/paul/合同-李四.pdf"));

    const errorEvent = sent.find((e) => e.event === "job_error");
    expect(errorEvent).toMatchObject({ error_code: "unknown" });
    expect(JSON.stringify(sent)).not.toContain("李四");
    dispose();
  });

  it("honours an explicit plugin error code", () => {
    const { sent, dispose } = setup();
    sent.length = 0;

    trackJob({ pluginId: "ai-chat", jobType: "generate" }).error(
      new PluginJobError("gpu_unavailable", "no webgpu"),
    );

    expect(sent.find((e) => e.event === "job_error")).toMatchObject({
      error_code: "gpu_unavailable",
    });
    dispose();
  });

  it("settles only once", () => {
    const { sent, dispose } = setup();
    sent.length = 0;

    const handle = trackJob({ pluginId: "image-privacy", jobType: "strip" });
    handle.done();
    handle.done();
    handle.error(new Error("late"));

    expect(sent.filter((e) => e.event === "job_done")).toHaveLength(1);
    expect(sent.filter((e) => e.event === "job_error")).toHaveLength(0);
    dispose();
  });

  it("sends nothing at all when analytics is disabled", () => {
    const { sent, dispose } = setup({ enabled: false });

    trackJob({ pluginId: "image-optimize", jobType: "resize" }).done();

    expect(sent).toHaveLength(0);
    dispose();
  });

  it("is a safe no-op before init", () => {
    expect(() => trackJob({ pluginId: "x", jobType: "y" }).done()).not.toThrow();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

```bash
bun --cwd packages/plugin-sdk run test --run track
```
预期：FAIL，`Failed to resolve import "./track"`。

- [ ] **Step 3: 实现**

创建 `packages/plugin-sdk/src/analytics/track.ts`：

```ts
import { getAnonId, isAnalyticsEnabled } from "./consent";
import { toErrorCode, type AnalyticsEvent, type SizeBucket } from "./events";
import { createReporter, type Reporter } from "./reporter";

export type JobDescriptor = {
  pluginId: string;
  jobType: string;
  sizeBucket?: SizeBucket;
  batchSize?: number;
};

export type JobHandle = {
  done(): void;
  error(error: unknown): void;
};

export type InitConfig = {
  endpoint?: string;
  appVersion: string;
  storage?: Storage | null;
  nav?: Navigator;
  now?: () => number;
  reporterFactory?: typeof createReporter;
};

type Runtime = {
  reporter: Reporter;
  now: () => number;
  sessionStartedAt: number;
};

let runtime: Runtime | null = null;

const NOOP_HANDLE: JobHandle = { done: () => {}, error: () => {} };

function detectBrowser(userAgent: string): string {
  const patterns: readonly (readonly [string, RegExp])[] = [
    ["edge", /Edg\/(\d+)/],
    ["chrome", /Chrome\/(\d+)/],
    ["firefox", /Firefox\/(\d+)/],
    ["safari", /Version\/(\d+).*Safari/],
  ];
  for (const [name, pattern] of patterns) {
    const match = pattern.exec(userAgent);
    if (match) return `${name}_${match[1]}`;
  }
  return "other_0";
}

function detectCapabilities(nav: Navigator): {
  has_simd: boolean;
  has_webgpu: boolean;
  has_opfs: boolean;
} {
  const hasWebGpu = "gpu" in nav;
  const hasOpfs = typeof nav.storage?.getDirectory === "function";
  // WebAssembly SIMD 探测：这段字节码是一个使用 v128 的最小模块。
  let hasSimd = false;
  try {
    hasSimd = WebAssembly.validate(
      new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0,
        65, 0, 253, 15, 253, 98, 11,
      ]),
    );
  } catch {
    hasSimd = false;
  }
  return { has_simd: hasSimd, has_webgpu: hasWebGpu, has_opfs: hasOpfs };
}

function emit(event: AnalyticsEvent): void {
  try {
    runtime?.reporter.enqueue(event);
  } catch {
    // 埋点永不向调用方抛异常。
  }
}

export function initAnalytics(config: InitConfig): () => void {
  const {
    endpoint = "/e",
    appVersion,
    storage = typeof localStorage === "undefined" ? null : localStorage,
    nav = typeof navigator === "undefined" ? ({} as Navigator) : navigator,
    now = () => Date.now(),
    reporterFactory = createReporter,
  } = config;

  // 关闭时彻底不初始化：不生成 anon_id，也就不可能发出任何请求。
  if (!isAnalyticsEnabled(storage, nav)) return () => {};

  const reporter = reporterFactory({ endpoint, aid: getAnonId(storage) });
  runtime = { reporter, now, sessionStartedAt: now() };

  emit({
    event: "session_start",
    browser: detectBrowser(nav.userAgent ?? ""),
    app_version: appVersion,
    ...detectCapabilities(nav),
  });

  return () => {
    try {
      reporter.stop();
    } catch {
      // 静默。
    }
    runtime = null;
  };
}

export function trackJob(descriptor: JobDescriptor): JobHandle {
  const active = runtime;
  if (!active) return NOOP_HANDLE;

  const startedAt = active.now();
  let settled = false;

  const fields = {
    plugin_id: descriptor.pluginId,
    job_type: descriptor.jobType,
    ...(descriptor.sizeBucket ? { size_bucket: descriptor.sizeBucket } : {}),
    ...(descriptor.batchSize ? { batch_size: descriptor.batchSize } : {}),
  };

  emit({ event: "job_start", ...fields });

  return {
    done(): void {
      if (settled) return;
      settled = true;
      emit({
        event: "job_done",
        ...fields,
        duration_ms: active.now() - startedAt,
        ms_since_session_start: active.now() - active.sessionStartedAt,
      });
    },
    error(error: unknown): void {
      if (settled) return;
      settled = true;
      emit({
        event: "job_error",
        ...fields,
        duration_ms: active.now() - startedAt,
        error_code: toErrorCode(error),
      });
    },
  };
}

/** 仅供测试使用：清掉模块级单例，避免用例之间互相污染。 */
export function resetAnalyticsForTest(): void {
  runtime = null;
}
```

- [ ] **Step 4: 运行测试确认通过**

```bash
bun --cwd packages/plugin-sdk run test --run track
```
预期：PASS，6 个用例全绿。

- [ ] **Step 5: 提交**

```bash
git add packages/plugin-sdk/src/analytics/track.ts packages/plugin-sdk/src/analytics/track.test.ts
git commit -m "feat: add analytics runtime with handle-based job tracking"
```

---

### Task 6: 自动埋点——归属 context 与包裹 usePluginWorker

本任务让 4 个走 worker 协议的插件**一行源码都不改**就获得完整的成功率与耗时指标。

**Files:**
- Create: `packages/plugin-sdk/src/analytics/context.tsx`
- Modify: `packages/plugin-sdk/src/use-plugin-worker.ts`
- Modify: `packages/plugin-sdk/index.ts`
- Test: `packages/plugin-sdk/src/analytics/context.test.tsx`

**Interfaces:**
- Consumes: `trackJob`、`JobHandle`（Task 5）；`WORKER_TERMINATED_MESSAGE`（Task 2）
- Produces:
  - `AnalyticsPluginProvider({ pluginId, children }): JSX.Element`
  - `usePluginId(): string`（无 Provider 时返回 `"unknown"`）
  - `@repo/plugin-sdk` 的完整导出面

- [ ] **Step 1: 写失败的测试**

创建 `packages/plugin-sdk/src/analytics/context.test.tsx`：

```tsx
// @vitest-environment happy-dom
//
// 与 use-plugin-worker.test.tsx 同理：workspace 配置不保证把各 project 的
// environment 传下来，这里显式钉住。
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { AnalyticsPluginProvider, usePluginId } from "./context";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  if (root && container) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

const captured = { id: "" };

function Probe() {
  captured.id = usePluginId();
  return null;
}

function render(node: React.ReactNode): string {
  captured.id = "";
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(node);
  });
  return captured.id;
}

describe("usePluginId", () => {
  it("returns the id supplied by the provider", () => {
    const id = render(
      <AnalyticsPluginProvider pluginId="image-optimize">
        <Probe />
      </AnalyticsPluginProvider>,
    );

    expect(id).toBe("image-optimize");
  });

  it("falls back to 'unknown' with no provider so the hook never throws", () => {
    expect(render(<Probe />)).toBe("unknown");
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

```bash
bun --cwd packages/plugin-sdk run test --run context
```
预期：FAIL，`Failed to resolve import "./context"`。

- [ ] **Step 3: 实现 context**

创建 `packages/plugin-sdk/src/analytics/context.tsx`：

```tsx
import { createContext, useContext, type ReactNode } from "react";

// 归属信息由宿主（Studio 路由）提供，而不是插件自己声明——这正是
// "第三方插件无法伪造自己身份和使用量" 的实现基础。
const PluginIdContext = createContext<string>("unknown");

export function AnalyticsPluginProvider({
  pluginId,
  children,
}: {
  pluginId: string;
  children: ReactNode;
}) {
  return <PluginIdContext.Provider value={pluginId}>{children}</PluginIdContext.Provider>;
}

export function usePluginId(): string {
  return useContext(PluginIdContext);
}
```

- [ ] **Step 4: 包裹 usePluginWorker**

修改 `packages/plugin-sdk/src/use-plugin-worker.ts`。三处改动：引入常量与埋点、把 pending map 的值换成 settle 函数、在三条收口路径上报。

完整替换文件内容为：

```ts
import { useEffect, useRef } from "react";
import { usePluginId } from "./analytics/context";
import { WORKER_TERMINATED_MESSAGE } from "./analytics/events";
import { trackJob } from "./analytics/track";
import type { PluginWorkerRequest, PluginWorkerResponse } from "./worker-protocol";

type ProgressHandler = (progress: number, message?: string) => void;

export function usePluginWorker(createWorker: () => Worker) {
  const pluginId = usePluginId();
  const workerRef = useRef<Worker | null>(null);
  // 值是 settle 函数而非裸 reject：卸载时既要拒绝 promise，也要把这次任务
  // 记为 worker_terminated，否则成功率会被静默高估。
  const pendingSettlesRef = useRef(new Map<string, (reason: unknown) => void>());

  useEffect(() => {
    const pendingSettles = pendingSettlesRef.current;
    return () => {
      // Any caller still awaiting run() at unmount would otherwise hang forever:
      // the worker is about to be terminated, so no "done"/"error" message will
      // ever arrive to resolve/reject their promise. Reject them explicitly first.
      for (const settle of pendingSettles.values()) {
        settle(new Error(WORKER_TERMINATED_MESSAGE));
      }
      pendingSettles.clear();
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  function ensureWorker(): Worker {
    if (!workerRef.current) {
      workerRef.current = createWorker();
    }
    return workerRef.current;
  }

  function run<TPayload, TResult>(
    type: string,
    payload: TPayload,
    onProgress?: ProgressHandler,
    transfer?: Transferable[],
  ): Promise<TResult> {
    const worker = ensureWorker();
    const requestId = crypto.randomUUID();
    const job = trackJob({ pluginId, jobType: type });

    return new Promise<TResult>((resolve, reject) => {
      function handleMessage(event: MessageEvent<PluginWorkerResponse<TResult>>) {
        const message = event.data;
        if (message.requestId !== requestId) return;
        if (message.status === "progress") {
          onProgress?.(message.progress, message.message);
          return;
        }
        worker.removeEventListener("message", handleMessage);
        pendingSettlesRef.current.delete(requestId);
        if (message.status === "done") {
          job.done();
          resolve(message.result);
        } else {
          const error = new Error(message.message);
          job.error(error);
          reject(error);
        }
      }
      pendingSettlesRef.current.set(requestId, (reason: unknown) => {
        job.error(reason);
        reject(reason);
      });
      worker.addEventListener("message", handleMessage);
      const request: PluginWorkerRequest<TPayload> = { requestId, type, payload };
      worker.postMessage(request, { transfer });
    });
  }

  return { run };
}
```

- [ ] **Step 5: 扩展 SDK 导出面**

完整替换 `packages/plugin-sdk/index.ts`：

```ts
export { parsePluginManifest, pluginManifestSchema } from "./src/manifest";
export type { PluginManifest } from "./src/manifest";
export type {
  PluginWorkerRequest,
  PluginWorkerResponse,
} from "./src/worker-protocol";
export { usePluginWorker } from "./src/use-plugin-worker";

export {
  analyticsBatchSchema,
  analyticsEventSchema,
  ERROR_CODES,
  MAX_EVENTS_PER_BATCH,
  PluginJobError,
  SIZE_BUCKETS,
  toErrorCode,
  toSizeBucket,
  WORKER_TERMINATED_MESSAGE,
} from "./src/analytics/events";
export type {
  AnalyticsBatch,
  AnalyticsEvent,
  ErrorCode,
  SizeBucket,
} from "./src/analytics/events";
export {
  getAnonId,
  hasSeenNotice,
  isAnalyticsEnabled,
  markNoticeSeen,
  setAnalyticsEnabled,
} from "./src/analytics/consent";
export { initAnalytics, trackJob } from "./src/analytics/track";
export type { InitConfig, JobDescriptor, JobHandle } from "./src/analytics/track";
export { AnalyticsPluginProvider, usePluginId } from "./src/analytics/context";
```

- [ ] **Step 6: 运行整包测试确认通过**

```bash
bun --cwd packages/plugin-sdk run test --run
```
预期：PASS。**特别确认原有的 `use-plugin-worker.test.tsx` 两个用例仍然全绿**——卸载拒绝的错误消息保持不变，所以行为无回归。

- [ ] **Step 7: 提交**

```bash
git add packages/plugin-sdk/src/analytics/context.tsx packages/plugin-sdk/src/analytics/context.test.tsx packages/plugin-sdk/src/use-plugin-worker.ts packages/plugin-sdk/index.ts
git commit -m "feat: auto-instrument plugin worker jobs via host-provided attribution"
```

---

### Task 7: `/e` 采集端点与 Studio Worker 配置

**这里有一个会让端点彻底失效的陷阱**：Workers 静态资源默认优先于 Worker 脚本；当 `not_found_handling` 为 `single-page-application` 时，`/e` 这样的非资源路径**根本不会进入 Worker**，而是直接返回 `index.html`。必须用 `run_worker_first: ["/e"]` 显式豁免。

**Files:**
- Create: `apps/studio/worker.ts`
- Create: `apps/studio/lib/analytics-datapoint.ts`
- Modify: `apps/studio/wrangler.jsonc`
- Modify: `apps/studio/package.json`
- Test: `apps/studio/lib/analytics-datapoint.test.ts`
- Test: `apps/studio/worker.test.ts`

**Interfaces:**
- Consumes: `analyticsBatchSchema`、`AnalyticsEvent`（Task 2，经 `@repo/plugin-sdk` 导出）
- Produces:
  - `toDataPoint(aid: string, event: AnalyticsEvent): AnalyticsEngineDataPoint`
  - `REJECTED_DATA_POINT: AnalyticsEngineDataPoint`
  - `handleEvents(request: Request, env: StudioWorkerEnv): Promise<Response>`
  - `type StudioWorkerEnv = { ASSETS: Fetcher; STUDIO_EVENTS: AnalyticsEngineDataset }`

- [ ] **Step 1: 写失败的测试**

创建 `apps/studio/lib/analytics-datapoint.test.ts`：

```ts
import type { AnalyticsEvent } from "@repo/plugin-sdk";
import { describe, expect, it } from "vitest";
import { toDataPoint } from "./analytics-datapoint";

const AID = "3f0f8b6e-6f1a-4a2e-9a1e-2b7a5c9d1e34";

describe("toDataPoint", () => {
  it("indexes by the anonymous id so sampling keeps users whole", () => {
    const event: AnalyticsEvent = {
      event: "job_done",
      plugin_id: "image-optimize",
      job_type: "resize",
      duration_ms: 1200,
      ms_since_session_start: 4000,
    };
    expect(toDataPoint(AID, event).indexes).toEqual([AID]);
  });

  it("places job fields at their fixed blob and double positions", () => {
    const event: AnalyticsEvent = {
      event: "job_error",
      plugin_id: "pdf-toolkit",
      job_type: "merge",
      size_bucket: "1_10mb",
      batch_size: 3,
      duration_ms: 900,
      error_code: "decode_failed",
    };
    const point = toDataPoint(AID, event);

    expect(point.blobs).toEqual([
      "job_error",
      "pdf-toolkit",
      "merge",
      "decode_failed",
      "1_10mb",
      "",
      "",
      "",
    ]);
    expect(point.doubles).toEqual([900, 3, 0]);
  });

  it("encodes session capabilities into the caps blob", () => {
    const event: AnalyticsEvent = {
      event: "session_start",
      browser: "chrome_128",
      app_version: "abc1234",
      has_simd: true,
      has_webgpu: false,
      has_opfs: true,
    };
    const point = toDataPoint(AID, event);

    expect(point.blobs?.[0]).toBe("session_start");
    expect(point.blobs?.[5]).toBe("chrome_128");
    expect(point.blobs?.[6]).toBe("abc1234");
    expect(point.blobs?.[7]).toBe("simd,opfs");
  });
});
```

创建 `apps/studio/worker.test.ts`：

```ts
import { describe, expect, it, vi } from "vitest";
import { handleEvents, type StudioWorkerEnv } from "./worker";

const AID = "3f0f8b6e-6f1a-4a2e-9a1e-2b7a5c9d1e34";

function createEnv() {
  const writeDataPoint = vi.fn();
  const env = {
    ASSETS: { fetch: vi.fn() } as unknown as Fetcher,
    STUDIO_EVENTS: { writeDataPoint },
  } as unknown as StudioWorkerEnv;
  return { env, writeDataPoint };
}

function post(body: string): Request {
  return new Request("https://app.dabang.dev/e", { method: "POST", body });
}

const validEvent = {
  event: "job_done",
  plugin_id: "image-optimize",
  job_type: "resize",
  duration_ms: 100,
  ms_since_session_start: 500,
};

describe("handleEvents", () => {
  it("writes one data point per event", async () => {
    const { env, writeDataPoint } = createEnv();

    const response = await handleEvents(
      post(JSON.stringify({ aid: AID, events: [validEvent, validEvent] })),
      env,
    );

    expect(response.status).toBe(204);
    expect(writeDataPoint).toHaveBeenCalledTimes(2);
  });

  it("returns 204 and records a rejection for malformed json", async () => {
    const { env, writeDataPoint } = createEnv();

    const response = await handleEvents(post("{not json"), env);

    expect(response.status).toBe(204);
    expect(writeDataPoint).toHaveBeenCalledTimes(1);
    expect(writeDataPoint.mock.calls[0][0].blobs[0]).toBe("_rejected");
  });

  it("rejects an oversized body without writing events", async () => {
    const { env, writeDataPoint } = createEnv();
    const huge = JSON.stringify({ aid: AID, events: [validEvent] }).padEnd(17_000, " ");

    const response = await handleEvents(post(huge), env);

    expect(response.status).toBe(204);
    expect(writeDataPoint.mock.calls[0][0].blobs[0]).toBe("_rejected");
  });

  it("rejects a payload carrying an unexpected field", async () => {
    const { env, writeDataPoint } = createEnv();

    await handleEvents(
      post(JSON.stringify({ aid: AID, events: [{ ...validEvent, filename: "a.png" }] })),
      env,
    );

    expect(writeDataPoint.mock.calls[0][0].blobs[0]).toBe("_rejected");
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

```bash
bun --cwd apps/studio run test --run analytics-datapoint worker
```
预期：FAIL，两个模块都无法解析。

- [ ] **Step 3: 添加 SDK 依赖与 Cloudflare 类型**

在 `apps/studio/package.json` 的 `devDependencies` 中加入：

```json
"@cloudflare/workers-types": "^4.20250109.0",
```

然后安装：

```bash
bun install
```

（`@repo/plugin-sdk` 已在 `dependencies` 中，无需新增。）

- [ ] **Step 4: 实现 data point 映射**

创建 `apps/studio/lib/analytics-datapoint.ts`：

```ts
import type { AnalyticsEvent } from "@repo/plugin-sdk";

// blob/double 的位置是契约的一部分：rollup 的 SQL 按序号取值，
// 顺序一旦改变，历史数据就会被错误解读。新增维度只能往后追加。
type NormalisedRow = {
  event: string;
  pluginId: string;
  jobType: string;
  errorCode: string;
  sizeBucket: string;
  browser: string;
  appVersion: string;
  caps: string;
  durationMs: number;
  batchSize: number;
  msSinceSessionStart: number;
};

const EMPTY_ROW: NormalisedRow = {
  event: "",
  pluginId: "",
  jobType: "",
  errorCode: "",
  sizeBucket: "",
  browser: "",
  appVersion: "",
  caps: "",
  durationMs: 0,
  batchSize: 0,
  msSinceSessionStart: 0,
};

function toCaps(event: {
  has_simd: boolean;
  has_webgpu: boolean;
  has_opfs: boolean;
}): string {
  const flags: string[] = [];
  if (event.has_simd) flags.push("simd");
  if (event.has_webgpu) flags.push("webgpu");
  if (event.has_opfs) flags.push("opfs");
  return flags.join(",");
}

function normalise(event: AnalyticsEvent): NormalisedRow {
  if (event.event === "session_start") {
    return {
      ...EMPTY_ROW,
      event: "session_start",
      browser: event.browser,
      appVersion: event.app_version,
      caps: toCaps(event),
    };
  }

  const base: NormalisedRow = {
    ...EMPTY_ROW,
    event: event.event,
    pluginId: event.plugin_id,
    jobType: event.job_type,
    sizeBucket: event.size_bucket ?? "",
    batchSize: event.batch_size ?? 0,
  };

  if (event.event === "job_done") {
    return {
      ...base,
      durationMs: event.duration_ms,
      msSinceSessionStart: event.ms_since_session_start,
    };
  }
  if (event.event === "job_error") {
    return { ...base, durationMs: event.duration_ms, errorCode: event.error_code };
  }
  return base;
}

function toPoint(indexes: string[], row: NormalisedRow): AnalyticsEngineDataPoint {
  return {
    indexes,
    blobs: [
      row.event,
      row.pluginId,
      row.jobType,
      row.errorCode,
      row.sizeBucket,
      row.browser,
      row.appVersion,
      row.caps,
    ],
    doubles: [row.durationMs, row.batchSize, row.msSinceSessionStart],
  };
}

export function toDataPoint(aid: string, event: AnalyticsEvent): AnalyticsEngineDataPoint {
  return toPoint([aid], normalise(event));
}

/** 校验失败的请求只留一个无维度的计数点，用于自我观测。 */
export const REJECTED_DATA_POINT: AnalyticsEngineDataPoint = toPoint([], {
  ...EMPTY_ROW,
  event: "_rejected",
});
```

- [ ] **Step 5: 实现 Worker**

创建 `apps/studio/worker.ts`：

```ts
/**
 * @file Studio 边缘 Worker。
 *
 * 只做两件事：接收 `/e` 上的匿名统计事件，其余全部交给静态资源。
 * 端点同源是刻意选择——避免 CORS 预检，也显著降低被广告拦截器按域名拦掉的概率。
 */

import { analyticsBatchSchema } from "@repo/plugin-sdk";
import { REJECTED_DATA_POINT, toDataPoint } from "./lib/analytics-datapoint";

export type StudioWorkerEnv = {
  ASSETS: Fetcher;
  STUDIO_EVENTS: AnalyticsEngineDataset;
};

const MAX_BODY_BYTES = 16 * 1024;

function noContent(): Response {
  return new Response(null, { status: 204 });
}

function reject(env: StudioWorkerEnv): Response {
  // 一律 204：不向客户端泄露校验细节，也不让失败的上报影响页面。
  try {
    env.STUDIO_EVENTS.writeDataPoint(REJECTED_DATA_POINT);
  } catch {
    // 静默。
  }
  return noContent();
}

export async function handleEvents(
  request: Request,
  env: StudioWorkerEnv,
): Promise<Response> {
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return reject(env);

    const parsed = analyticsBatchSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return reject(env);

    for (const event of parsed.data.events) {
      env.STUDIO_EVENTS.writeDataPoint(toDataPoint(parsed.data.aid, event));
    }
    return noContent();
  } catch {
    return reject(env);
  }
}

export default {
  async fetch(request: Request, env: StudioWorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/e") {
      if (request.method !== "POST") return new Response(null, { status: 405 });
      return handleEvents(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};
```

- [ ] **Step 6: 更新 wrangler 配置**

完整替换 `apps/studio/wrangler.jsonc`：

```jsonc
{
  "$schema": "../../node_modules/wrangler/config-schema.json",

  // [METADATA]
  "name": "dabang-dev-studio",
  "main": "./worker.ts",
  "compatibility_date": "2025-08-15",
  "compatibility_flags": [],
  "workers_dev": false,

  // [ASSETS]
  // Serves the built local-tools SPA at app.dabang.dev. The admin SPA remains
  // available through the web worker at dabang.dev/admin via a service binding.
  "assets": {
    "directory": "./dist",
    "binding": "ASSETS",
    "not_found_handling": "single-page-application"
  },

  // Static assets are matched BEFORE the Worker by default, and with
  // not_found_handling=single-page-application every unmatched path returns
  // index.html without ever invoking the script. Without this exemption the
  // /e collection endpoint would silently serve HTML instead of recording
  // events. Keep this list in sync with the routes handled in worker.ts.
  "run_worker_first": ["/e"],

  // [ANALYTICS]
  // Anonymous product events. See specs/010-analytics/spec.md for the privacy
  // boundary — no file names, no file contents, no IP addresses are written.
  "analytics_engine_datasets": [
    { "binding": "STUDIO_EVENTS", "dataset": "dabang_studio_events" }
  ],

  // [ENV:PRODUCTION]
  // Command: bun wrangler deploy
  // app.dabang.dev — standalone local-tools hostname (spec FR-010).
  // prettier-ignore
  "routes": [
    { "pattern": "app.dabang.dev/*", "zone_name": "dabang.dev" }
  ]
}
```

- [ ] **Step 7: 生成 Cloudflare 类型**

```bash
bun wrangler types --config apps/studio/wrangler.jsonc --include-runtime=false apps/studio/types/cloudflare-env.d.ts
```

若 `AnalyticsEngineDataset` / `AnalyticsEngineDataPoint` 类型仍未解析，在 `apps/studio/tsconfig.json` 的 `compilerOptions.types` 中加入 `"@cloudflare/workers-types"`。

- [ ] **Step 8: 运行测试确认通过**

```bash
bun --cwd apps/studio run test --run
bun --cwd apps/studio run typecheck
```
预期：测试 7 个用例全绿，typecheck 无错误。

- [ ] **Step 9: 提交**

```bash
git add apps/studio/worker.ts apps/studio/worker.test.ts apps/studio/lib/analytics-datapoint.ts apps/studio/lib/analytics-datapoint.test.ts apps/studio/wrangler.jsonc apps/studio/package.json apps/studio/types bun.lock
git commit -m "feat: add same-origin analytics collection endpoint to studio worker"
```

---

### Task 8: Studio 接入——初始化与插件归属

**Files:**
- Modify: `apps/studio/vite.config.ts`
- Modify: `apps/studio/global.d.ts`
- Modify: `apps/studio/routes/__root.tsx`
- Modify: `apps/studio/routes/{image-optimize,image-privacy,pdf-toolkit,background-remover,video-resize,video-compress,ai-chat}.tsx`

**Interfaces:**
- Consumes: `initAnalytics`（Task 5）、`AnalyticsPluginProvider`（Task 6）
- Produces: 运行中的埋点会话；每个插件路由带正确的 `plugin_id`

- [ ] **Step 1: 注入构建版本号**

在 `apps/studio/vite.config.ts` 的 `defineProject({...})` 顶层加入 `define`（与 `build` 同级）：

```ts
  define: {
    // 让指标异常能对齐到具体一次发版。CF Pages/Workers 构建环境提供
    // CF_PAGES_COMMIT_SHA；本地开发回落到 "dev"。
    __APP_VERSION__: JSON.stringify(
      (process.env.CF_PAGES_COMMIT_SHA ?? "dev").slice(0, 7),
    ),
  },
```

在 `apps/studio/global.d.ts` 末尾追加：

```ts
declare const __APP_VERSION__: string;
```

- [ ] **Step 2: 在根路由初始化埋点**

修改 `apps/studio/routes/__root.tsx`。在文件顶部的 import 区加入：

```ts
import { initAnalytics } from "@repo/plugin-sdk";
import { useEffect } from "react";
```

在 `RootLayout` 函数体最前面加入：

```tsx
  // 埋点在应用挂载时初始化一次。关闭统计时 initAnalytics 直接返回空函数，
  // 不会生成 anon_id，也就不可能发出任何网络请求。
  useEffect(() => initAnalytics({ appVersion: __APP_VERSION__ }), []);
```

- [ ] **Step 3: 为每个插件路由注入归属**

对 7 个插件路由文件逐一处理。以 `apps/studio/routes/image-optimize.tsx` 为例——加入 import：

```ts
import { AnalyticsPluginProvider } from "@repo/plugin-sdk";
```

并把路由组件返回的插件元素包一层：

```tsx
<AnalyticsPluginProvider pluginId="image-optimize">
  <ImageOptimizePlugin />
</AnalyticsPluginProvider>
```

其余 6 个文件同理，`pluginId` 依次为：`image-privacy`、`pdf-toolkit`、`background-remover`、`video-resize`、`video-compress`、`ai-chat`。**`pluginId` 必须匹配 `^[a-z0-9_-]{1,48}$`**，否则服务端会静默丢弃该事件。

- [ ] **Step 4: 本地验证端到端链路**

```bash
bun studio:dev
```

浏览器打开 http://localhost:5173，进入 Image 工具，拖入一张图片处理。打开 DevTools → Network，筛选 `e`：

- 确认存在一条 `POST /e`，状态 204。
- 展开 Request payload，确认其中**不含文件名**，只有 `plugin_id` / `job_type` / `duration_ms` 等白名单字段。

> 注：`vite serve` 不会执行 `worker.ts`，`/e` 在本地会返回 404 或 index.html。这一步只验证**客户端载荷正确**；端点行为已由 Task 7 的单元测试覆盖，完整链路在部署后验证。

- [ ] **Step 5: 运行测试与类型检查**

```bash
bun --cwd apps/studio run test --run
bun --cwd apps/studio run typecheck
```
预期：全部通过。

- [ ] **Step 6: 提交**

```bash
git add apps/studio/vite.config.ts apps/studio/global.d.ts apps/studio/routes
git commit -m "feat: wire analytics init and plugin attribution into studio"
```

---

### Task 9: 告知条与设置开关

**Files:**
- Create: `apps/studio/components/AnalyticsNotice.tsx`
- Modify: `apps/studio/routes/__root.tsx`
- Modify: `apps/studio/styles/globals.css`
- Test: `apps/studio/components/AnalyticsNotice.test.tsx`

**Interfaces:**
- Consumes: `hasSeenNotice`、`markNoticeSeen`、`isAnalyticsEnabled`、`setAnalyticsEnabled`（Task 3）
- Produces: `AnalyticsNotice(): JSX.Element | null`

- [ ] **Step 1: 写失败的测试**

创建 `apps/studio/components/AnalyticsNotice.test.tsx`：

```tsx
// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AnalyticsNotice } from "./AnalyticsNotice";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render() {
  act(() => root.render(<AnalyticsNotice />));
}

function clickByText(text: string) {
  const button = Array.from(container.querySelectorAll("button")).find(
    (element) => element.textContent === text,
  );
  if (!button) throw new Error(`No button labelled ${text}`);
  act(() => button.click());
}

describe("AnalyticsNotice", () => {
  it("shows on first visit", () => {
    render();
    expect(container.textContent).toContain("匿名使用统计");
  });

  it("stays hidden once the notice has been acknowledged", () => {
    localStorage.setItem("dabang.analytics.notice_seen", "true");
    render();
    expect(container.textContent).toBe("");
  });

  it("records an explicit opt-in when acknowledged", () => {
    render();
    clickByText("知道了");
    expect(localStorage.getItem("dabang.analytics.enabled")).toBe("true");
    expect(localStorage.getItem("dabang.analytics.notice_seen")).toBe("true");
  });

  it("disables analytics and drops the anonymous id when declined", () => {
    localStorage.setItem("dabang.analytics.aid", "3f0f8b6e-6f1a-4a2e-9a1e-2b7a5c9d1e34");
    render();
    clickByText("关闭统计");
    expect(localStorage.getItem("dabang.analytics.enabled")).toBe("false");
    expect(localStorage.getItem("dabang.analytics.aid")).toBeNull();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

```bash
bun --cwd apps/studio run test --run AnalyticsNotice
```
预期：FAIL，无法解析 `./AnalyticsNotice`。

- [ ] **Step 3: 实现组件**

创建 `apps/studio/components/AnalyticsNotice.tsx`：

```tsx
import { hasSeenNotice, markNoticeSeen, setAnalyticsEnabled } from "@repo/plugin-sdk";
import { useState } from "react";

/**
 * 首次访问时的匿名统计告知条。
 *
 * 刻意不做遮挡式弹窗：统计默认开启，用户有权知情并随时关闭，但不应为此
 * 付出一次强制点击的代价。关闭后 setAnalyticsEnabled 会连同 anon_id 一起清除。
 */
export function AnalyticsNotice() {
  const [dismissed, setDismissed] = useState(() => hasSeenNotice(localStorage));

  if (dismissed) return null;

  function choose(enabled: boolean) {
    setAnalyticsEnabled(localStorage, enabled);
    markNoticeSeen(localStorage);
    setDismissed(true);
  }

  return (
    <div className="studio-analytics-notice" role="region" aria-label="匿名使用统计说明">
      <p>
        我们采集<strong>匿名使用统计</strong>（哪个工具被用了、成功还是失败、耗时多久），
        用来决定继续改进哪些功能。<strong>不采集文件名、文件内容或任何个人信息</strong>，
        你的文件始终不离开本机。
      </p>
      <div className="studio-analytics-notice-actions">
        <button type="button" onClick={() => choose(true)}>
          知道了
        </button>
        <button type="button" onClick={() => choose(false)}>
          关闭统计
        </button>
        <a href="https://dabang.dev/privacy" target="_blank" rel="noreferrer">
          隐私声明
        </a>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: 挂载到根布局**

在 `apps/studio/routes/__root.tsx` 中加入 import：

```ts
import { AnalyticsNotice } from "../components/AnalyticsNotice";
```

在 `RootLayout` 的 `</div>`（最外层 `studio-app`）闭合前、`#studio-content` 之后加入：

```tsx
      <AnalyticsNotice />
```

- [ ] **Step 5: 添加样式**

在 `apps/studio/styles/globals.css` 末尾追加：

```css
.studio-analytics-notice {
  position: fixed;
  inset-inline: 0;
  bottom: 0;
  z-index: 50;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.75rem 1rem;
  font-size: 0.8125rem;
  line-height: 1.5;
  background: color-mix(in oklab, canvas 92%, canvastext 8%);
  border-top: 1px solid color-mix(in oklab, canvas 80%, canvastext 20%);
}

.studio-analytics-notice-actions {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.studio-analytics-notice-actions button {
  padding: 0.375rem 0.875rem;
  border-radius: 0.375rem;
  border: 1px solid currentColor;
  cursor: pointer;
}
```

- [ ] **Step 6: 运行测试确认通过**

```bash
bun --cwd apps/studio run test --run
```
预期：PASS，4 个新用例全绿。

- [ ] **Step 7: 提交**

```bash
git add apps/studio/components apps/studio/routes/__root.tsx apps/studio/styles/globals.css
git commit -m "feat: add analytics notice with one-click opt-out"
```

---

### Task 10: 三个显式插件接入 trackJob

video-resize、video-compress、ai-chat 不走 worker 协议，自动埋点覆盖不到，必须显式调用。这三个也是唯一能提供 `sizeBucket` / `batchSize` 的地方。

**Files:**
- Modify: `plugins/video-resize/src/VideoResizePlugin.tsx`
- Modify: `plugins/video-compress/src/VideoCompressPlugin.tsx`
- Modify: `plugins/ai-chat/src/*.tsx`（主组件）
- Modify: 三个插件的 `package.json`（若尚未依赖 `@repo/plugin-sdk`）

**Interfaces:**
- Consumes: `trackJob`、`toSizeBucket`、`PluginJobError`（Task 2/5）
- Produces: 三个插件的 job 事件

- [ ] **Step 1: 确认依赖**

```bash
grep -l "@repo/plugin-sdk" plugins/video-resize/package.json plugins/video-compress/package.json plugins/ai-chat/package.json
```

对未列出的包，在其 `package.json` 的 `dependencies` 中加入 `"@repo/plugin-sdk": "workspace:*"`，然后 `bun install`。

- [ ] **Step 2: 在 video-compress 的转换收口处埋点**

在 `plugins/video-compress/src/VideoCompressPlugin.tsx` 加入 import：

```ts
import { toSizeBucket, trackJob } from "@repo/plugin-sdk";
```

找到执行单个文件转换的 `async` 函数（调用 `@repo/video-core` 的 convert 之处），把转换调用包成：

```ts
const job = trackJob({
  pluginId: "video-compress",
  jobType: "compress",
  sizeBucket: toSizeBucket(file.size),
  batchSize: queueLength,
});
try {
  const result = await convert(/* 保持现有参数不变 */);
  job.done();
  return result;
} catch (error) {
  job.error(error);
  throw error;
}
```

`queueLength` 取当前队列长度。**不要改变原有的错误传播行为**——`job.error()` 之后必须继续 `throw`。

- [ ] **Step 3: 在 video-resize 做同样处理**

同 Step 2，`pluginId: "video-resize"`、`jobType: "resize"`。

- [ ] **Step 4: 在 ai-chat 埋点**

ai-chat 没有文件输入，因此不传 `sizeBucket` / `batchSize`：

```ts
const job = trackJob({ pluginId: "ai-chat", jobType: "generate" });
try {
  await generate(/* 现有参数 */);
  job.done();
} catch (error) {
  job.error(error);
  throw error;
}
```

WebGPU 不可用的分支，用显式错误码以便区分"设备不支持"与"真的出错"：

```ts
throw new PluginJobError("gpu_unavailable", "WebGPU unavailable");
```

（需一并 import `PluginJobError`。）

- [ ] **Step 5: 运行全量测试与类型检查**

```bash
bun run test --run
bun run typecheck
```
预期：全部通过，无既有测试回归。

- [ ] **Step 6: 提交**

```bash
git add plugins/video-resize plugins/video-compress plugins/ai-chat bun.lock
git commit -m "feat: instrument video and ai-chat plugins with explicit job tracking"
```

---

### Task 11: 隐私声明页

**必须与采集功能同批上线。** 先采集、后补声明是不可接受的。

**Files:**
- Create: `apps/web/pages/privacy.astro`

**Interfaces:**
- Consumes: `apps/web/layouts/BaseLayout.astro`
- Produces: https://dabang.dev/privacy

- [ ] **Step 1: 确认布局的 props 契约**

```bash
head -30 apps/web/layouts/BaseLayout.astro
```

记下它接受的 props（通常是 `title` / `description`），下一步按实际签名填写。

- [ ] **Step 2: 创建页面**

创建 `apps/web/pages/privacy.astro`（`BaseLayout` 的 props 按上一步确认的实际名称调整）：

```astro
---
import BaseLayout from "../layouts/BaseLayout.astro";
---

<BaseLayout title="隐私声明 · Dabang.dev" description="Dabang.dev 采集什么、不采集什么，以及如何关闭。">
  <main class="prose">
    <h1>隐私声明</h1>

    <h2>你的文件不会离开你的设备</h2>
    <p>
      Dabang Local 的所有处理都在你的浏览器内完成。图片、视频、PDF 及其内容
      从不上传到我们的服务器。
    </p>

    <h2>我们采集的匿名使用统计</h2>
    <p>为了判断该继续改进哪些工具，我们采集以下匿名数据：</p>
    <ul>
      <li>使用了哪个工具、哪种操作</li>
      <li>处理成功还是失败，以及失败的类别（如"格式不支持"）</li>
      <li>处理耗时</li>
      <li>文件大小的<strong>区间</strong>（如「1–10 MB」），而非精确大小</li>
      <li>浏览器名称与大版本号，以及是否支持 WebGPU 等能力</li>
    </ul>

    <h2>我们不采集的内容</h2>
    <ul>
      <li>文件名、文件内容，或任何由文件内容派生的数据</li>
      <li>图片的 EXIF 信息与地理位置</li>
      <li>AI 对话的内容</li>
      <li>精确的文件字节数或分辨率</li>
      <li>你的 IP 地址（我们不存储它）</li>
      <li>任何跨网站的追踪标识</li>
    </ul>

    <h2>匿名标识</h2>
    <p>
      我们在你的浏览器本地存储中保存一个随机生成的标识符，用来估算有多少人
      在持续使用产品。它不使用 Cookie，不发送给任何第三方，也不关联你的姓名、
      邮箱或任何个人信息。清除浏览器数据即可重置。相关记录保留 400 天后自动删除。
    </p>

    <h2>如何关闭</h2>
    <p>
      在 Dabang Local 首次打开时的提示条上点击「关闭统计」即可。关闭后，
      应用不会再生成匿名标识，也不会再发送任何统计请求。
      若你的浏览器启用了 Do Not Track 或 Global Privacy Control，统计默认关闭。
    </p>

    <h2>官网流量统计</h2>
    <p>
      dabang.dev 使用 Cloudflare Web Analytics 统计页面访问量。它不使用 Cookie，
      也不构建跨站用户画像。
    </p>
  </main>
</BaseLayout>
```

- [ ] **Step 3: 本地验证**

```bash
bun web:dev
```
访问 http://localhost:4321/privacy，确认页面渲染正常且样式与站点一致。

- [ ] **Step 4: 提交**

```bash
git add apps/web/pages/privacy.astro
git commit -m "docs: add privacy notice describing analytics collection"
```

---

# Phase P2：Rollup 与长期存储

### Task 12: Drizzle Schema 与迁移

**Files:**
- Create: `db/schema/analytics.ts`
- Modify: `db/schema/index.ts`

**Interfaces:**
- Consumes: 无
- Produces: `analyticsDaily`、`analyticsQualityDaily`、`analyticsActiveDays`、`analyticsVisitors`、`analyticsCapabilityDaily`

- [ ] **Step 1: 创建 schema**

创建 `db/schema/analytics.ts`：

```ts
import { boolean, date, index, integer, pgTable, primaryKey, text } from "drizzle-orm/pg-core";

// 所有 date 列一律为 UTC 日期。AE 只保留 3 个月，这些表是长期趋势的唯一来源。

export const analyticsDaily = pgTable(
  "analytics_daily",
  {
    date: date({ mode: "string" }).notNull(),
    pluginId: text().notNull(),
    jobType: text().notNull(),
    jobsStarted: integer().default(0).notNull(),
    jobsDone: integer().default(0).notNull(),
    jobsError: integer().default(0).notNull(),
    durationP50Ms: integer(),
    durationP95Ms: integer(),
  },
  (table) => [
    primaryKey({ columns: [table.date, table.pluginId, table.jobType] }),
    index("analytics_daily_date_idx").on(table.date),
  ],
);

export const analyticsQualityDaily = pgTable(
  "analytics_quality_daily",
  {
    date: date({ mode: "string" }).notNull(),
    pluginId: text().notNull(),
    browser: text().notNull(),
    jobsDone: integer().default(0).notNull(),
    jobsError: integer().default(0).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.date, table.pluginId, table.browser] }),
    index("analytics_quality_daily_date_idx").on(table.date),
  ],
);

// 留存指标的集合运算表。刻意只有两列——这是本方案中含跨会话标识的
// 最小可行存储，保留 400 天后由 rollup cron 清理。
export const analyticsActiveDays = pgTable(
  "analytics_active_days",
  {
    date: date({ mode: "string" }).notNull(),
    anonId: text().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.date, table.anonId] }),
    index("analytics_active_days_anon_idx").on(table.anonId),
  ],
);

export const analyticsVisitors = pgTable(
  "analytics_visitors",
  {
    anonId: text().primaryKey(),
    firstSeenDate: date({ mode: "string" }).notNull(),
    activated: boolean().default(false).notNull(),
    activationMs: integer(),
  },
  (table) => [index("analytics_visitors_first_seen_idx").on(table.firstSeenDate)],
);

export const analyticsCapabilityDaily = pgTable(
  "analytics_capability_daily",
  {
    date: date({ mode: "string" }).notNull(),
    browser: text().notNull(),
    hasWebgpu: boolean().notNull(),
    hasSimd: boolean().notNull(),
    hasOpfs: boolean().notNull(),
    sessions: integer().default(0).notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.date, table.browser, table.hasWebgpu, table.hasSimd, table.hasOpfs],
    }),
  ],
);
```

- [ ] **Step 2: 导出**

在 `db/schema/index.ts` 首行加入（保持字母序）：

```ts
export * from "./analytics";
```

- [ ] **Step 3: 生成迁移**

```bash
bun --filter @repo/db generate
```

- [ ] **Step 4: 检查生成的 SQL**

打开 `db/migrations/` 下新生成的 `.sql` 文件，确认包含 5 个 `CREATE TABLE`，且主键与索引符合预期。**不要手工编辑生成的迁移文件。**

- [ ] **Step 5: 应用到开发库并验证**

```bash
bun --filter @repo/db push
```
预期：无错误。

- [ ] **Step 6: 提交**

```bash
git add db/schema/analytics.ts db/schema/index.ts db/migrations
git commit -m "feat: add analytics rollup tables"
```

---

### Task 13: AE 查询客户端与纯转换函数

**Files:**
- Create: `apps/api/lib/analytics-ae.ts`
- Create: `apps/api/lib/analytics-rollup.ts`
- Test: `apps/api/tests/analytics-rollup.test.ts`

**Interfaces:**
- Consumes: 无（不依赖 Task 12 的 Drizzle 对象，本任务只产出普通对象）
- Produces:
  - `AE_INDEX_COLUMN: string`
  - `type AeRow = Record<string, string | number | null>`
  - `queryAnalyticsEngine(input: AeQueryInput): Promise<AeRow[]>`
  - `type AeQueryInput = { accountId: string; apiToken: string; sql: string; fetchImpl?: typeof fetch }`
  - `buildDailyJobsSql(date: string): string`、`buildQualitySql(date: string): string`、`buildActiveIdsSql(date: string): string`、`buildFirstDoneSql(date: string): string`、`buildCapabilitySql(date: string): string`
  - `toDailyRows(rows, date)`、`toQualityRows(rows, date)`、`toActiveDayRows(rows, date)`、`toVisitorRows(rows, date)`、`toCapabilityRows(rows, date)`

- [ ] **Step 1: 写失败的测试**

创建 `apps/api/tests/analytics-rollup.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import {
  buildDailyJobsSql,
  toCapabilityRows,
  toDailyRows,
  toVisitorRows,
} from "../lib/analytics-rollup.js";

describe("buildDailyJobsSql", () => {
  it("bounds the query to one UTC day", () => {
    const sql = buildDailyJobsSql("2026-08-04");
    expect(sql).toContain("'2026-08-04 00:00:00'");
    expect(sql).toContain("'2026-08-05 00:00:00'");
  });

  it("weights quantiles by the sample interval", () => {
    expect(buildDailyJobsSql("2026-08-04")).toContain(
      "quantileExactWeighted(0.5)(double1, _sample_interval)",
    );
  });
});

describe("toDailyRows", () => {
  it("maps aggregate columns onto table rows", () => {
    const rows = toDailyRows(
      [
        {
          plugin_id: "image-optimize",
          job_type: "resize",
          jobs_started: 12,
          jobs_done: 10,
          jobs_error: 2,
          p50: 812.4,
          p95: 2400.9,
        },
      ],
      "2026-08-04",
    );

    expect(rows).toEqual([
      {
        date: "2026-08-04",
        pluginId: "image-optimize",
        jobType: "resize",
        jobsStarted: 12,
        jobsDone: 10,
        jobsError: 2,
        durationP50Ms: 812,
        durationP95Ms: 2401,
      },
    ]);
  });

  it("drops rows with an empty plugin id rather than writing junk", () => {
    expect(toDailyRows([{ plugin_id: "", job_type: "resize", jobs_done: 3 }], "2026-08-04"))
      .toEqual([]);
  });
});

describe("toVisitorRows", () => {
  it("marks activation only within the 60 second window", () => {
    const rows = toVisitorRows(
      [
        { anon_id: "a", first_ms: 59_999 },
        { anon_id: "b", first_ms: 60_000 },
        { anon_id: "c", first_ms: 60_001 },
      ],
      "2026-08-04",
    );

    expect(rows.map((row) => row.activated)).toEqual([true, true, false]);
  });
});

describe("toCapabilityRows", () => {
  it("decodes the caps blob into booleans", () => {
    const rows = toCapabilityRows(
      [{ browser: "chrome_128", caps: "simd,webgpu", sessions: 5 }],
      "2026-08-04",
    );

    expect(rows[0]).toEqual({
      date: "2026-08-04",
      browser: "chrome_128",
      hasWebgpu: true,
      hasSimd: true,
      hasOpfs: false,
      sessions: 5,
    });
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

```bash
bun --cwd apps/api run test --run analytics-rollup
```
预期：FAIL，无法解析 `../lib/analytics-rollup.js`。

- [ ] **Step 3: 实现 AE 客户端**

创建 `apps/api/lib/analytics-ae.ts`：

```ts
/**
 * @file Cloudflare Analytics Engine SQL API 客户端。
 *
 * AE 只支持单表查询——没有 JOIN、没有 UNION。凡是需要集合运算的指标
 * （尤其是留存）都必须把明细取回来在 PostgreSQL 里算，这是能力缺失而非选型偏好。
 */

export type AeRow = Record<string, string | number | null>;

export type AeQueryInput = {
  accountId: string;
  apiToken: string;
  sql: string;
  fetchImpl?: typeof fetch;
};

export async function queryAnalyticsEngine(input: AeQueryInput): Promise<AeRow[]> {
  const { accountId, apiToken, sql, fetchImpl = fetch } = input;

  const response = await fetchImpl(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/analytics_engine/sql`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${apiToken}` },
      body: sql,
    },
  );

  if (!response.ok) {
    throw new Error(
      `Analytics Engine query failed: ${response.status} ${response.statusText}`,
    );
  }

  const payload = (await response.json()) as { data?: AeRow[] };
  return payload.data ?? [];
}
```

- [ ] **Step 4: 实现 SQL 构造与纯转换**

创建 `apps/api/lib/analytics-rollup.ts`：

```ts
import type { AeRow } from "./analytics-ae.js";

const DATASET = "dabang_studio_events";

/**
 * AE 中 index 字段的列名。
 *
 * 官方 SQL 参考未明确文档化该列名，因此集中定义在这里：若首次对真实
 * 数据集执行探测查询后发现名称不同，只需改这一行。
 * 探测方法见 Task 14 Step 1。
 */
export const AE_INDEX_COLUMN = "index1";

const ACTIVATION_WINDOW_MS = 60_000;

function dayBounds(date: string): { start: string; end: string } {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return {
    start: `${date} 00:00:00`,
    end: `${next.toISOString().slice(0, 10)} 00:00:00`,
  };
}

function withinDay(date: string): string {
  const { start, end } = dayBounds(date);
  return `timestamp >= toDateTime('${start}') AND timestamp < toDateTime('${end}')`;
}

function toInt(value: AeRow[string]): number {
  return Math.round(Number(value ?? 0));
}

function toText(value: AeRow[string]): string {
  return typeof value === "string" ? value : "";
}

export function buildDailyJobsSql(date: string): string {
  return `SELECT
      blob2 AS plugin_id,
      blob3 AS job_type,
      sumIf(_sample_interval, blob1 = 'job_start') AS jobs_started,
      sumIf(_sample_interval, blob1 = 'job_done') AS jobs_done,
      sumIf(_sample_interval, blob1 = 'job_error') AS jobs_error,
      quantileExactWeighted(0.5)(double1, _sample_interval) AS p50,
      quantileExactWeighted(0.95)(double1, _sample_interval) AS p95
    FROM ${DATASET}
    WHERE ${withinDay(date)}
      AND blob1 IN ('job_start', 'job_done', 'job_error')
    GROUP BY plugin_id, job_type`;
}

export function buildQualitySql(date: string): string {
  return `SELECT
      blob2 AS plugin_id,
      blob6 AS browser,
      sumIf(_sample_interval, blob1 = 'job_done') AS jobs_done,
      sumIf(_sample_interval, blob1 = 'job_error') AS jobs_error
    FROM ${DATASET}
    WHERE ${withinDay(date)}
      AND blob1 IN ('job_done', 'job_error')
    GROUP BY plugin_id, browser`;
}

export function buildActiveIdsSql(date: string): string {
  return `SELECT DISTINCT ${AE_INDEX_COLUMN} AS anon_id
    FROM ${DATASET}
    WHERE ${withinDay(date)} AND blob1 = 'job_done'`;
}

export function buildFirstDoneSql(date: string): string {
  return `SELECT ${AE_INDEX_COLUMN} AS anon_id, min(double3) AS first_ms
    FROM ${DATASET}
    WHERE ${withinDay(date)} AND blob1 = 'job_done'
    GROUP BY anon_id`;
}

export function buildCapabilitySql(date: string): string {
  return `SELECT
      blob6 AS browser,
      blob8 AS caps,
      sum(_sample_interval) AS sessions
    FROM ${DATASET}
    WHERE ${withinDay(date)} AND blob1 = 'session_start'
    GROUP BY browser, caps`;
}

export type DailyRow = {
  date: string;
  pluginId: string;
  jobType: string;
  jobsStarted: number;
  jobsDone: number;
  jobsError: number;
  durationP50Ms: number;
  durationP95Ms: number;
};

export function toDailyRows(rows: readonly AeRow[], date: string): DailyRow[] {
  return rows
    .filter((row) => toText(row.plugin_id) !== "" && toText(row.job_type) !== "")
    .map((row) => ({
      date,
      pluginId: toText(row.plugin_id),
      jobType: toText(row.job_type),
      jobsStarted: toInt(row.jobs_started),
      jobsDone: toInt(row.jobs_done),
      jobsError: toInt(row.jobs_error),
      durationP50Ms: toInt(row.p50),
      durationP95Ms: toInt(row.p95),
    }));
}

export type QualityRow = {
  date: string;
  pluginId: string;
  browser: string;
  jobsDone: number;
  jobsError: number;
};

export function toQualityRows(rows: readonly AeRow[], date: string): QualityRow[] {
  return rows
    .filter((row) => toText(row.plugin_id) !== "" && toText(row.browser) !== "")
    .map((row) => ({
      date,
      pluginId: toText(row.plugin_id),
      browser: toText(row.browser),
      jobsDone: toInt(row.jobs_done),
      jobsError: toInt(row.jobs_error),
    }));
}

export type ActiveDayRow = { date: string; anonId: string };

export function toActiveDayRows(rows: readonly AeRow[], date: string): ActiveDayRow[] {
  return rows
    .filter((row) => toText(row.anon_id) !== "")
    .map((row) => ({ date, anonId: toText(row.anon_id) }));
}

export type VisitorRow = {
  anonId: string;
  firstSeenDate: string;
  activated: boolean;
  activationMs: number;
};

export function toVisitorRows(rows: readonly AeRow[], date: string): VisitorRow[] {
  return rows
    .filter((row) => toText(row.anon_id) !== "")
    .map((row) => {
      const firstMs = toInt(row.first_ms);
      return {
        anonId: toText(row.anon_id),
        firstSeenDate: date,
        activated: firstMs <= ACTIVATION_WINDOW_MS,
        activationMs: firstMs,
      };
    });
}

export type CapabilityRow = {
  date: string;
  browser: string;
  hasWebgpu: boolean;
  hasSimd: boolean;
  hasOpfs: boolean;
  sessions: number;
};

export function toCapabilityRows(rows: readonly AeRow[], date: string): CapabilityRow[] {
  return rows
    .filter((row) => toText(row.browser) !== "")
    .map((row) => {
      const caps = toText(row.caps).split(",");
      return {
        date,
        browser: toText(row.browser),
        hasWebgpu: caps.includes("webgpu"),
        hasSimd: caps.includes("simd"),
        hasOpfs: caps.includes("opfs"),
        sessions: toInt(row.sessions),
      };
    });
}
```

- [ ] **Step 5: 运行测试确认通过**

```bash
bun --cwd apps/api run test --run analytics-rollup
```
预期：PASS，6 个用例全绿。

- [ ] **Step 6: 提交**

```bash
git add apps/api/lib/analytics-ae.ts apps/api/lib/analytics-rollup.ts apps/api/tests/analytics-rollup.test.ts
git commit -m "feat: add analytics engine query builders and row transforms"
```

---

### Task 14: Cron Rollup 与保留期清理

**Files:**
- Modify: `apps/api/lib/analytics-rollup.ts`（追加编排函数）
- Modify: `apps/api/worker.ts`
- Modify: `apps/api/wrangler.jsonc`
- Modify: `apps/api/lib/env.ts`

**Interfaces:**
- Consumes: Task 12 的 Drizzle 表、Task 13 的全部导出
- Produces: `runDailyRollup(input: RollupInput): Promise<void>`

- [ ] **Step 1: 探测 AE 的实际列名**

**这一步必须在写 rollup 之前完成**，否则整条管线会静默返回空结果。

先确认 Task 7 部署后已有事件写入，然后执行：

```bash
curl -X POST "https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT_ID/analytics_engine/sql" \
  -H "Authorization: Bearer $CF_ANALYTICS_API_TOKEN" \
  -d "SELECT * FROM dabang_studio_events LIMIT 1"
```

在返回的 JSON 中查看列名。若 index 列不叫 `index1`，把 `apps/api/lib/analytics-rollup.ts` 中的 `AE_INDEX_COLUMN` 常量改成实际名称——这是唯一需要改动的地方。

- [ ] **Step 2: 配置 secrets 与 Cron 触发器**

在 `apps/api/lib/env.ts` 的 `envSchema` 中加入两行：

```ts
  CF_ACCOUNT_ID: z.string(),
  CF_ANALYTICS_API_TOKEN: z.string(),
```

在 `apps/api/wrangler.jsonc` 顶层加入（与 `main` 同级）：

```jsonc
  // 每日 03:00 UTC 把前一天的 AE 事件聚合进 Neon。
  // AE 只保留 3 个月，这个 cron 是长期趋势数据的唯一来源。
  "triggers": { "crons": ["0 3 * * *"] },
```

在 Cloudflare 创建一个具备 **Account Analytics: Read** 权限的 API Token，然后：

```bash
bun wrangler secret put CF_ANALYTICS_API_TOKEN --config apps/api/wrangler.jsonc
bun wrangler secret put CF_ACCOUNT_ID --config apps/api/wrangler.jsonc
```

- [ ] **Step 3: 实现 rollup 编排**

在 `apps/api/lib/analytics-rollup.ts` 末尾追加。先补充 import：

```ts
import type { DatabaseSchema } from "@repo/db";
import {
  analyticsActiveDays,
  analyticsCapabilityDaily,
  analyticsDaily,
  analyticsQualityDaily,
  analyticsVisitors,
} from "@repo/db/schema";
import { lt, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { queryAnalyticsEngine } from "./analytics-ae.js";
```

> **`Db` 是个陷阱，别用它做类型**：`apps/api/lib/db.ts` 里的 `export { schema as Db }` 导出的是 **schema 对象**（用法是 `Db.organization.id`），**不是数据库客户端类型**。客户端的正确类型是 `PostgresJsDatabase<DatabaseSchema>`，与 `apps/api/lib/context.ts` 中 `ctx.db` 的声明保持一致。
>
> 若 `@repo/db/schema` 这个子路径不可导入，改用 `import { schema } from "@repo/db"` 并把下方所有表引用换成 `schema.analyticsDaily` 形式。先 `grep -n "exports" db/package.json` 确认导出面。

然后追加：

```ts
const RETENTION_DAYS = 400;

export type RollupInput = {
  db: PostgresJsDatabase<DatabaseSchema>;
  accountId: string;
  apiToken: string;
  date: string;
  fetchImpl?: typeof fetch;
};

export function previousUtcDate(from: Date): string {
  const day = new Date(from);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

export function retentionCutoffDate(from: Date): string {
  const cutoff = new Date(from);
  cutoff.setUTCDate(cutoff.getUTCDate() - RETENTION_DAYS);
  return cutoff.toISOString().slice(0, 10);
}

/**
 * 把某一个 UTC 日的 AE 事件聚合进 Neon。
 *
 * 全程使用 upsert，因此对同一日期重复执行结果一致——cron 失败后可以安全补跑，
 * 这是刚需而非优化。
 */
export async function runDailyRollup(input: RollupInput): Promise<void> {
  const { db, accountId, apiToken, date, fetchImpl } = input;
  const query = (statement: string) =>
    queryAnalyticsEngine({ accountId, apiToken, sql: statement, fetchImpl });

  const dailyRows = toDailyRows(await query(buildDailyJobsSql(date)), date);
  if (dailyRows.length > 0) {
    await db
      .insert(analyticsDaily)
      .values(dailyRows)
      .onConflictDoUpdate({
        target: [analyticsDaily.date, analyticsDaily.pluginId, analyticsDaily.jobType],
        set: {
          jobsStarted: sql`excluded.jobs_started`,
          jobsDone: sql`excluded.jobs_done`,
          jobsError: sql`excluded.jobs_error`,
          durationP50Ms: sql`excluded.duration_p50_ms`,
          durationP95Ms: sql`excluded.duration_p95_ms`,
        },
      });
  }

  const qualityRows = toQualityRows(await query(buildQualitySql(date)), date);
  if (qualityRows.length > 0) {
    await db
      .insert(analyticsQualityDaily)
      .values(qualityRows)
      .onConflictDoUpdate({
        target: [
          analyticsQualityDaily.date,
          analyticsQualityDaily.pluginId,
          analyticsQualityDaily.browser,
        ],
        set: {
          jobsDone: sql`excluded.jobs_done`,
          jobsError: sql`excluded.jobs_error`,
        },
      });
  }

  const activeRows = toActiveDayRows(await query(buildActiveIdsSql(date)), date);
  if (activeRows.length > 0) {
    await db.insert(analyticsActiveDays).values(activeRows).onConflictDoNothing();
  }

  // 只在首次见到该 anon_id 时写入，因此 activated 反映的是「第一次任务」，
  // 而不是「当天第一次任务」—— onConflictDoNothing 正是这个语义。
  const visitorRows = toVisitorRows(await query(buildFirstDoneSql(date)), date);
  if (visitorRows.length > 0) {
    await db.insert(analyticsVisitors).values(visitorRows).onConflictDoNothing();
  }

  const capabilityRows = toCapabilityRows(await query(buildCapabilitySql(date)), date);
  if (capabilityRows.length > 0) {
    await db
      .insert(analyticsCapabilityDaily)
      .values(capabilityRows)
      .onConflictDoUpdate({
        target: [
          analyticsCapabilityDaily.date,
          analyticsCapabilityDaily.browser,
          analyticsCapabilityDaily.hasWebgpu,
          analyticsCapabilityDaily.hasSimd,
          analyticsCapabilityDaily.hasOpfs,
        ],
        set: { sessions: sql`excluded.sessions` },
      });
  }

  const cutoff = retentionCutoffDate(new Date(`${date}T00:00:00Z`));
  await db.delete(analyticsActiveDays).where(lt(analyticsActiveDays.date, cutoff));
  await db.delete(analyticsVisitors).where(lt(analyticsVisitors.firstSeenDate, cutoff));
}
```

- [ ] **Step 4: 为日期辅助函数补测试**

在 `apps/api/tests/analytics-rollup.test.ts` 末尾追加（并在顶部 import 中加入 `previousUtcDate`、`retentionCutoffDate`）：

```ts
describe("date helpers", () => {
  it("rolls up the previous UTC day, crossing month boundaries", () => {
    expect(previousUtcDate(new Date("2026-09-01T03:00:00Z"))).toBe("2026-08-31");
  });

  it("computes a 400 day retention cutoff", () => {
    expect(retentionCutoffDate(new Date("2026-08-05T00:00:00Z"))).toBe("2025-07-01");
  });
});
```

运行确认通过：

```bash
bun --cwd apps/api run test --run analytics-rollup
```

- [ ] **Step 5: 挂上 scheduled handler**

在 `apps/api/worker.ts` 中，把 `export default worker;` 替换为：

```ts
// Hono 的 app 实例本身就是 { fetch } 形态；这里显式展开成对象，以便同时
// 挂载 scheduled handler（Hono 不代理 cron 事件）。
export default {
  fetch: worker.fetch,

  async scheduled(
    _controller: ScheduledController,
    env: CloudflareEnv,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(
      (async () => {
        const db = createDb(env.HYPERDRIVE_DIRECT);
        const date = previousUtcDate(new Date());
        try {
          await runDailyRollup({
            db,
            accountId: env.CF_ACCOUNT_ID,
            apiToken: env.CF_ANALYTICS_API_TOKEN,
            date,
          });
        } catch (error) {
          // 结构化日志：rollup 静默失败会让指标停更却无人察觉。
          console.error(
            JSON.stringify({
              event: "analytics_rollup_failed",
              date,
              message: error instanceof Error ? error.message : "unknown",
            }),
          );
          throw error;
        }
      })(),
    );
  },
};
```

并在文件顶部加入 import：

```ts
import { previousUtcDate, runDailyRollup } from "./lib/analytics-rollup.js";
```

`CloudflareEnv` 类型需补上两个新变量：

```ts
type CloudflareEnv = {
  HYPERDRIVE_CACHED: Hyperdrive;
  HYPERDRIVE_DIRECT: Hyperdrive;
} & Env;
```

`Env` 已由 Step 2 的 envSchema 扩展涵盖，无需再改。

- [ ] **Step 6: 本地触发验证**

```bash
bun --cwd apps/api run typecheck
bun --cwd apps/api run test --run
```

部署后用 Wrangler 手动触发一次并观察日志：

```bash
bun wrangler tail --config apps/api/wrangler.jsonc
```

- [ ] **Step 7: 提交**

```bash
git add apps/api/lib/analytics-rollup.ts apps/api/worker.ts apps/api/wrangler.jsonc apps/api/lib/env.ts apps/api/tests/analytics-rollup.test.ts
git commit -m "feat: add daily analytics rollup cron with idempotent upserts"
```

---

# Phase P3：指标查询与看板

### Task 15: 指标查询层

留存必须用自连接在 PG 里算——这正是 AE 做不到的部分。

**Files:**
- Create: `apps/api/lib/analytics-repo.ts`
- Test: `apps/api/tests/analytics-repo.test.ts`

**Interfaces:**
- Consumes: Task 12 的表
- Produces:
  - `type NorthStarPoint = { weekStart: string; jobsDone: number }`
  - `type PluginQuality = { pluginId: string; browser: string; jobsDone: number; jobsError: number; successRate: number }`
  - `type ActivationSummary = { newVisitors: number; activated: number; rate: number }`
  - `type RetentionPoint = { weekStart: string; active: number; retained: number; rate: number }`
  - `fetchNorthStar(db, weeks)`、`fetchActivation(db, days)`、`fetchRetention(db, weeks)`、`fetchQuality(db, days)`
  - `computeSuccessRate(done: number, error: number): number`

- [ ] **Step 1: 写失败的测试**

纯 SQL 查询依赖真实数据库，因此这里只对可脱离数据库的计算逻辑做单元测试；查询本身在 Step 4 用真实开发库验证。

创建 `apps/api/tests/analytics-repo.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { computeSuccessRate } from "../lib/analytics-repo.js";

describe("computeSuccessRate", () => {
  it("returns the share of successful jobs", () => {
    expect(computeSuccessRate(9, 1)).toBe(0.9);
  });

  it("returns 0 when nothing ran, rather than dividing by zero", () => {
    expect(computeSuccessRate(0, 0)).toBe(0);
  });

  it("rounds to four decimals so the UI never shows float noise", () => {
    expect(computeSuccessRate(1, 2)).toBe(0.3333);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

```bash
bun --cwd apps/api run test --run analytics-repo
```
预期：FAIL，无法解析模块。

- [ ] **Step 3: 实现**

创建 `apps/api/lib/analytics-repo.ts`：

```ts
/**
 * @file 统计指标查询。
 *
 * 留存用自连接计算，只能在 PostgreSQL 里做：Analytics Engine 不支持
 * JOIN / UNION，无法表达「上周活跃的人这周是否还在」这种集合交集。
 */

import type { DatabaseSchema } from "@repo/db";
import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

type Database = PostgresJsDatabase<DatabaseSchema>;

// postgres-js 驱动下 db.execute() 直接返回行数组，没有 .rows 包装
// （那是 node-postgres / neon-http 的形状）。这个辅助函数把差异收在一处，
// 换驱动时只需改这里。
async function rowsOf<TRow>(
  db: Database,
  statement: ReturnType<typeof sql>,
): Promise<TRow[]> {
  const result = await db.execute(statement);
  return result as unknown as TRow[];
}

export function computeSuccessRate(done: number, error: number): number {
  const total = done + error;
  if (total === 0) return 0;
  return Math.round((done / total) * 10_000) / 10_000;
}

export type NorthStarPoint = { weekStart: string; jobsDone: number };

/** 北极星：每周成功完成的本地任务数。 */
export async function fetchNorthStar(
  db: Database,
  weeks: number,
): Promise<NorthStarPoint[]> {
  const rows = await rowsOf<{ week_start: string; jobs_done: number }>(
    db,
    sql`
      SELECT to_char(date_trunc('week', date), 'YYYY-MM-DD') AS week_start,
             SUM(jobs_done)::int AS jobs_done
      FROM analytics_daily
      WHERE date >= CURRENT_DATE - ${weeks * 7}
      GROUP BY 1
      ORDER BY 1
    `,
  );
  return rows.map((row) => ({ weekStart: row.week_start, jobsDone: row.jobs_done }));
}

export type ActivationSummary = { newVisitors: number; activated: number; rate: number };

/** 激活：新访客中在 60 秒内完成首次处理的比例。 */
export async function fetchActivation(
  db: Database,
  days: number,
): Promise<ActivationSummary> {
  const rows = await rowsOf<{ new_visitors: number; activated: number }>(
    db,
    sql`
      SELECT COUNT(*)::int AS new_visitors,
             COUNT(*) FILTER (WHERE activated)::int AS activated
      FROM analytics_visitors
      WHERE first_seen_date >= CURRENT_DATE - ${days}
    `,
  );
  const row = rows[0] ?? { new_visitors: 0, activated: 0 };
  return {
    newVisitors: row.new_visitors,
    activated: row.activated,
    rate: computeSuccessRate(row.activated, row.new_visitors - row.activated),
  };
}

export type RetentionPoint = {
  weekStart: string;
  active: number;
  retained: number;
  rate: number;
};

/** 次周留存：某周有成功任务的匿名 ID，下一周是否再次出现。 */
export async function fetchRetention(
  db: Database,
  weeks: number,
): Promise<RetentionPoint[]> {
  const rows = await rowsOf<{ week_start: string; active: number; retained: number }>(
    db,
    sql`
      WITH weekly AS (
        SELECT DISTINCT date_trunc('week', date) AS week, anon_id
        FROM analytics_active_days
        WHERE date >= CURRENT_DATE - ${(weeks + 1) * 7}
      )
      SELECT to_char(current_week.week, 'YYYY-MM-DD') AS week_start,
             COUNT(*)::int AS active,
             COUNT(next_week.anon_id)::int AS retained
      FROM weekly AS current_week
      LEFT JOIN weekly AS next_week
        ON next_week.anon_id = current_week.anon_id
       AND next_week.week = current_week.week + INTERVAL '7 days'
      GROUP BY 1
      ORDER BY 1
    `,
  );
  return rows.map((row) => ({
    weekStart: row.week_start,
    active: row.active,
    retained: row.retained,
    rate: computeSuccessRate(row.retained, row.active - row.retained),
  }));
}

export type PluginQuality = {
  pluginId: string;
  browser: string;
  jobsDone: number;
  jobsError: number;
  successRate: number;
};

/** 质量：按插件 × 浏览器的成功率，用来定位「哪个插件在哪个浏览器上一直在坏」。 */
export async function fetchQuality(db: Database, days: number): Promise<PluginQuality[]> {
  const rows = await rowsOf<{
    plugin_id: string;
    browser: string;
    jobs_done: number;
    jobs_error: number;
  }>(
    db,
    sql`
      SELECT plugin_id, browser,
             SUM(jobs_done)::int AS jobs_done,
             SUM(jobs_error)::int AS jobs_error
      FROM analytics_quality_daily
      WHERE date >= CURRENT_DATE - ${days}
      GROUP BY plugin_id, browser
      HAVING SUM(jobs_done) + SUM(jobs_error) > 0
      ORDER BY plugin_id, browser
    `,
  );
  return rows.map((row) => ({
    pluginId: row.plugin_id,
    browser: row.browser,
    jobsDone: row.jobs_done,
    jobsError: row.jobs_error,
    successRate: computeSuccessRate(row.jobs_done, row.jobs_error),
  }));
}
```

- [ ] **Step 4: 运行测试并对真实库验证查询**

```bash
bun --cwd apps/api run test --run analytics-repo
bun --cwd apps/api run typecheck
```

再用 `bun --filter @repo/db studio` 打开 GUI，手工插入几行 `analytics_active_days` 与 `analytics_daily` 假数据，确认四个查询都返回预期形状且不报 SQL 错误。**验证后删除这些假数据。**

- [ ] **Step 5: 提交**

```bash
git add apps/api/lib/analytics-repo.ts apps/api/tests/analytics-repo.test.ts
git commit -m "feat: add analytics metric queries with postgres-side retention"
```

---

### Task 16: tRPC 路由与看板页面

**Files:**
- Create: `apps/api/routers/analytics.ts`
- Modify: `apps/api/lib/app.ts`
- Modify: `apps/app/routes/(app)/analytics.tsx`

**Interfaces:**
- Consumes: Task 15 的全部 fetch 函数；`protectedProcedure`、`router`（`apps/api/lib/trpc.ts`）
- Produces: `analyticsRouter`；tRPC 客户端路径 `trpcClient.analytics.overview.query()`

- [ ] **Step 1: 实现 tRPC 路由**

创建 `apps/api/routers/analytics.ts`：

```ts
import { z } from "zod";
import {
  fetchActivation,
  fetchNorthStar,
  fetchQuality,
  fetchRetention,
} from "../lib/analytics-repo.js";
import { protectedProcedure, router } from "../lib/trpc.js";

const overviewInput = z.object({
  weeks: z.number().int().min(1).max(52).default(12),
  days: z.number().int().min(1).max(365).default(30),
});

export const analyticsRouter = router({
  overview: protectedProcedure.input(overviewInput).query(async ({ ctx, input }) => {
    const [northStar, activation, retention, quality] = await Promise.all([
      fetchNorthStar(ctx.db, input.weeks),
      fetchActivation(ctx.db, input.days),
      fetchRetention(ctx.db, input.weeks),
      fetchQuality(ctx.db, input.days),
    ]);
    return { northStar, activation, retention, quality };
  }),
});
```

- [ ] **Step 2: 挂载路由**

在 `apps/api/lib/app.ts` 中加入 import：

```ts
import { analyticsRouter } from "../routers/analytics.js";
```

并把 `appRouter` 改为：

```ts
const appRouter = router({
  user: userRouter,
  organization: organizationRouter,
  analytics: analyticsRouter,
});
```

- [ ] **Step 3: 替换看板页面**

完整替换 `apps/app/routes/(app)/analytics.tsx`：

```tsx
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { trpcClient } from "@/lib/trpc";

export const Route = createFileRoute("/(app)/analytics")({
  component: Analytics,
});

function formatPercent(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

function Analytics() {
  const { data, isLoading, error } = useQuery({
    queryKey: ["analytics", "overview"],
    queryFn: () => trpcClient.analytics.overview.query({ weeks: 12, days: 30 }),
  });

  if (isLoading) return <p className="p-6 text-sm">加载中…</p>;
  if (error) {
    return (
      <p className="p-6 text-sm text-red-600">
        统计数据加载失败：{error instanceof Error ? error.message : "未知错误"}
      </p>
    );
  }
  if (!data) return null;

  const latestWeek = data.northStar.at(-1);
  const latestRetention = data.retention.at(-2); // 最后一周尚无「次周」可比

  return (
    <div className="space-y-6 p-6">
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>本周成功任务数</CardTitle>
            <CardDescription>北极星指标</CardDescription>
          </CardHeader>
          <CardContent className="text-3xl font-semibold">
            {latestWeek?.jobsDone ?? 0}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>激活率</CardTitle>
            <CardDescription>近 30 天新访客 60 秒内完成首次处理</CardDescription>
          </CardHeader>
          <CardContent className="text-3xl font-semibold">
            {formatPercent(data.activation.rate)}
            <span className="ml-2 text-sm font-normal text-muted-foreground">
              {data.activation.activated}/{data.activation.newVisitors}
            </span>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>次周留存</CardTitle>
            <CardDescription>因清缓存与换设备而系统性低估，看趋势</CardDescription>
          </CardHeader>
          <CardContent className="text-3xl font-semibold">
            {latestRetention ? formatPercent(latestRetention.rate) : "—"}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>周成功任务趋势</CardTitle>
        </CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left">
                <th className="py-1">周</th>
                <th className="py-1">成功任务</th>
              </tr>
            </thead>
            <tbody>
              {data.northStar.map((point) => (
                <tr key={point.weekStart} className="border-t">
                  <td className="py-1">{point.weekStart}</td>
                  <td className="py-1">{point.jobsDone}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>插件质量（近 30 天）</CardTitle>
          <CardDescription>按浏览器切分的成功率</CardDescription>
        </CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left">
                <th className="py-1">插件</th>
                <th className="py-1">浏览器</th>
                <th className="py-1">成功</th>
                <th className="py-1">失败</th>
                <th className="py-1">成功率</th>
              </tr>
            </thead>
            <tbody>
              {data.quality.map((row) => (
                <tr key={`${row.pluginId}-${row.browser}`} className="border-t">
                  <td className="py-1">{row.pluginId}</td>
                  <td className="py-1">{row.browser}</td>
                  <td className="py-1">{row.jobsDone}</td>
                  <td className="py-1">{row.jobsError}</td>
                  <td className="py-1">{formatPercent(row.successRate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
```

> `@/lib/trpc` 的路径别名以 `apps/app/tsconfig.json` 实际配置为准；若无此别名，改用相对路径 `../../lib/trpc`。

- [ ] **Step 4: 验证**

```bash
bun --cwd apps/api run typecheck
bun --cwd apps/app run typecheck
bun run test --run
```

然后 `bun app:dev`，登录后访问 `/analytics`，确认页面渲染真实数据（数据为空时显示 0 与 `—`，不应报错）。

- [ ] **Step 5: 提交**

```bash
git add apps/api/routers/analytics.ts apps/api/lib/app.ts "apps/app/routes/(app)/analytics.tsx"
git commit -m "feat: replace placeholder analytics page with real product metrics"
```

---

## 上线后验证清单

对照 spec 的验收标准，部署完成后逐项确认：

- [ ] 官网 Cloudflare Web Analytics 有数据
- [ ] 8 个插件全部产出 job 事件
- [ ] 关闭开关后 DevTools Network 面板中**无任何 `/e` 请求**
- [ ] DNT 开启的浏览器首次访问即为关闭状态
- [ ] 构造含文件名的错误，确认上报载荷中不含该文件名
- [ ] `/e` 在生产环境返回 204（验证 `run_worker_first` 生效，而非返回 index.html）
- [ ] Cron 连续运行 7 天数据完整；手动重跑某一天结果不变
- [ ] 看板显示周北极星、激活率、次周留存、按插件×浏览器成功率
- [ ] 隐私声明页已上线且与实际采集行为一致
