# Feature Specification: Dabang Pro — Creem 授权与可复用预设

**Feature Branch**: `017-pro-license`
**Created**: 2026-09-29
**Status**: Implemented（待 Creem test mode 实测，见 browser-verification.md）
**Depends on**: `004-dabang-local-studio`（Studio 壳与插件契约）、`013/015`（watermark-core 现有单预设）、`016-i18n`（en/zh 文案约定）
**Input**: 「给这个项目设计一个付费的内容，然后接入 https://www.creem.io/」

> 给实现者：先读 `Dabang.dev 产品战略与执行规划.md` 第十二节「商业模式」、`apps/web/worker.ts`
> （Hono + `ASSETS` + `run_worker_first` 的现成范例）、`packages/watermark-core/src/lib/presets.ts`
> （现有单预设的防御式读写）。测试命令 **`bun run test`**，不是 `bun test`。
> Creem API 细节以 https://docs.creem.io/llms.txt 为准（在任意文档 URL 后加 `.md` 取原文）。

## 目标

- 首个付费层 **Dabang Pro**：**一次性买断**（lifetime），经 Creem（Merchant of Record）收款，
  Creem 自动发放 license key。
- **无账号**解锁：购买后自动激活；换设备时粘贴 license key 激活。每个 key 最多 3 台设备。
- Pro 卖的是**效率与组织能力**（战略文档第十二节），**不限制任何本地处理能力**：
  - 免费：每个预设命名空间 **1 个**预设（即今天 watermark 已有的能力，不倒退）。
  - Pro：**无限**命名预设 + 预设 JSON 导入 / 导出。
- 首批接入预设的插件：**image-optimize、image-watermark、video-compress**。
- 预设参数一律是**纯 JSON + zod 定义**，为后续 AI Agent 调用（MCP）直接复用
  （见 `docs/roadmap/agent-access.md`）。

## Non-Goals（本切片不做）

- 用户账号、登录、跨设备同步预设。
- 订阅制、试用、升级 / 降级；Creem webhook（一次性买断 + license 状态校验已足够，见决策 4）。
- 工作流串联、脱离 UI 的 `process(file, options)` 接口（→ 018）。
- MCP / WebMCP / CLI（→ 019+）。
- pdf-toolkit、image-adjust 等其它插件接入预设 UI（契约就绪后各自小切片接入）。
- 防破解。Pro 门槛在客户端，改 JS 可绕过；目标是「让付费顺手」，不是 DRM（见决策 5）。

## User Scenarios

### US1 — 购买并自动解锁（P1）

用户在 image-optimize 保存第 2 个预设时看到「Pro 可保存无限预设」→ 点击进入 `/pro` → 「购买 Pro」
→ 跳转 Creem 托管结账页 → 付款 → 回到 `app.dabang.dev/pro/success?checkout_id=…` →
页面自动完成激活，显示「Pro 已激活」，返回插件后可继续保存预设。

**验收**：Creem test mode + 测试卡 `4111 1111 1111 1111` 全流程无需手动复制 key；
刷新页面、断网后 Pro 状态仍在。

### US2 — 在另一台设备上用 key 激活（P1）

用户在新浏览器打开 `/pro`，粘贴邮件里的 license key → 「激活」→ 成功；
第 4 台设备激活时看到明确提示「已达 3 台设备上限，请先在旧设备上停用」。

### US3 — 停用本设备（P2）

`/pro` 显示掩码后的 key（`ABCD…-WXYZ`）、本设备名、「在此设备停用」。停用后释放一个名额，本地回到免费层；
**已保存的预设全部保留且可用**，只是不能新建超过免费额度。

### US4 — 预设管理（P1）

在接入的插件里，一个统一的预设栏：选择预设（下拉）、「另存为…」（命名）、覆盖保存、重命名、删除；
Pro 额外有「导出 JSON」「导入 JSON」。应用预设 = 用预设覆盖当前参数表单。

### US5 — 退款后降级（P3）

Creem 后台退款并禁用 license 后，用户下次联网打开 Studio（距上次校验 ≥ 7 天，或在 `/pro` 点「重新校验」）
→ 回到免费层，预设保留。

## Functional Requirements

### 服务端（Studio Worker）

- **FR-001** `apps/studio` 从纯静态资源改为「Worker + ASSETS」：`wrangler.jsonc` 增加
  `"main": "./worker/index.ts"`、`assets.binding: "ASSETS"`、`assets.run_worker_first: ["/api/*"]`；
  其余路径仍直接由静态资源 + SPA fallback 处理，不经过 Worker。
- **FR-002** Worker 用 Hono，仅挂 `/api/pro/*`，未匹配的 `/api/*` 返回 404 envelope。
- **FR-003** 路由（全部 `POST`，JSON body，zod 校验，统一 envelope 见 FR-009）：

  | 路由 | 入参 | 行为 | 成功返回 |
  |---|---|---|---|
  | `/api/pro/checkout` | `{ locale }` | Creem `POST /v1/checkouts`：`product_id = CREEM_PRO_PRODUCT_ID`，`success_url = PRO_SUCCESS_URL`，`request_id = crypto.randomUUID()`，`metadata.source = "studio"` | `{ checkoutUrl }` |
  | `/api/pro/claim` | `{ checkoutId, instanceName }` | Creem `GET /v1/checkouts?checkout_id=…`；要求 `status === "completed"` 且 `product` 为 Pro 产品；取 `license_keys[0].key` 后走 activate 逻辑 | `ProActivation` |
  | `/api/pro/activate` | `{ key, instanceName }` | Creem `POST /v1/licenses/activate` | `ProActivation` |
  | `/api/pro/validate` | `{ token }` | 验签 token → Creem `POST /v1/licenses/validate`（`key`, `instance_id`） | `ProActivation`（重签 `iat`） |
  | `/api/pro/deactivate` | `{ token }` | 验签 token → Creem `POST /v1/licenses/deactivate` | `{ deactivated: true }` |

  `ProActivation = { token, maskedKey, instanceName, activatedAt }`。
- **FR-004** 激活成功的判定：Creem 返回 `status === "active"`、`product_id === CREEM_PRO_PRODUCT_ID`、
  `instance.status === "active"`，且 `expires_at` 为 `null` 或在未来。任何一项不满足 → 对应错误码，不签发 token。
- **FR-005** **Pro token**：ES256（ECDSA P-256 + SHA-256）签名的 compact JWS。
  - header：`{ alg: "ES256", kid }`
  - payload：`{ v: 1, key, instanceId, productId, mode: "test" | "prod", iat }`（无 `exp`——买断永久有效；吊销靠重校验，见 FR-013）
  - 私钥为 Worker secret `PRO_SIGNING_JWK`（JWK 字符串）；公钥以 JWK 形式在构建期注入前端（FR-011）。
  - `validate` / `deactivate` 必须先验签 token 再使用其中的 `key` / `instanceId`，拒绝任何未签名输入。
- **FR-006** 配置（`worker/env.ts` 类型化并在首次请求时校验，缺失即 500 `server_misconfigured` 并记录日志）：
  - secrets：`CREEM_API_KEY`、`PRO_SIGNING_JWK`
  - vars：`CREEM_API_BASE`（`https://test-api.creem.io` / `https://api.creem.io`）、`CREEM_PRO_PRODUCT_ID`、
    `PRO_SUCCESS_URL`、`PRO_MODE`（`test` | `prod`）、`PRO_SIGNING_KID`
  - 可选 var `PRO_PREVIOUS_PUBLIC_JWKS`：JSON 字符串 `{ "keys": [带 kid 的公钥 JWK] }`，列出已退役的签名公钥。
    `validate` / `deactivate` 验签时接受「当前公钥 + 这些旧公钥」；`validate` 始终用当前密钥与 kid 重新签发，因此轮换后付费用户在下次重校验时自动迁移。
    默认为空列表；格式非法时返回 `server_misconfigured` 并只记录变量名。
  - 测试与生产**使用不同签名密钥对**，test token 在 prod 构建中必然验签失败。
- **FR-007** 限流：Workers Rate Limiting binding `PRO_RATE_LIMITER`，按 `CF-Connecting-IP`，
  `limit: 20, period: 60`；超限返回 429 `rate_limited`。
- **FR-008** Creem 客户端 `worker/creem.ts`：手写 `fetch` 封装（5 个调用，不引入 `creem` SDK），
  每个响应用 zod 解析；超时 10s（`AbortSignal.timeout`）。
- **FR-009** 响应 envelope：`{ ok: true, data }` / `{ ok: false, error: { code, message } }`。`code` 取值：

  | code | HTTP | 触发 |
  |---|---|---|
  | `invalid_request` | 400 | zod 校验失败 |
  | `invalid_key` | 404 | Creem 404 / key 不存在 |
  | `activation_limit_reached` | 409 | 设备数已满（见 OQ-002） |
  | `license_inactive` | 409 | status 为 `inactive` / `expired` / `disabled`，或 instance 已停用 |
  | `wrong_product` | 409 | key 或 checkout 不属于 Pro 产品 |
  | `checkout_not_completed` | 409 | checkout 状态非 `completed` |
  | `no_license_on_checkout` | 409 | checkout 没有 `license_keys` |
  | `invalid_token` | 401 | token 验签失败 / 格式错误 / `mode` 不符 |
  | `rate_limited` | 429 | FR-007 |
  | `upstream_unavailable` | 502 | Creem 5xx / 超时 / 网络错误 |
  | `server_misconfigured` | 500 | FR-006 |
| `not_found` | 404 | 未匹配的 `/api/*`（FR-002） |

- **FR-010** 日志：`console.error` 记录路由、code、Creem `trace_id`；license key 只记录掩码形式，永不记录完整 key 或 token。

### 客户端（Studio）

- **FR-011** 构建期变量：`VITE_PRO_PUBLIC_JWKS`（`{ keys: JWK[] }`，支持按 `kid` 轮换）、`VITE_PRO_MODE`。
- **FR-012** `apps/studio/lib/pro/`：
  - `token.ts`：用 WebCrypto 离线验签 + 解析 payload；`mode` 与 `VITE_PRO_MODE` 不符视为无效。
  - `storage.ts`：localStorage 键 `dabang.pro.v1` 存 `{ token, maskedKey, instanceName, activatedAt, lastValidatedAt }`；
    读写全部 try/catch，遵循 watermark `presets.ts` 的「先校验再使用、坏数据清除」模式。
  - `api.ts`：调用 `/api/pro/*`，解析 envelope。
  - `use-pro-license.ts`：`{ tier: "free" | "pro", status: "idle" | "checking" | "error", error?, info?, checkout(), claim(), activate(), revalidate(), deactivate() }`。
- **FR-012a** Pro 未配置（缺 `VITE_PRO_PUBLIC_JWKS` / `VITE_PRO_MODE`，如 fork 或本地未配密钥）时：`tier` 恒为 `free`，`/pro` 显示「此构建未启用 Pro」，不发任何 `/api/pro/*` 请求。
  本地 token 验签失败（如密钥轮换遗漏）时**不删除**本地记录，`/pro` 提示「授权无法验证，请重新输入 license key」。
- **FR-013** 重校验：Studio 启动时若 `tier === "pro"`、`navigator.onLine`、且 `now - lastValidatedAt ≥ 7 天`，后台调用 `validate`。
  - 返回 `license_inactive` / `invalid_key` / `wrong_product` → 清除本地授权，降为免费。
  - 返回 `invalid_token` → **不降级**（密钥轮换安全）：该 token 已在本地验签通过，服务端拒绝更可能是签名密钥轮换而非吊销；保留本地记录，仅在非静默（手动重新校验）时显示错误。「在此设备停用」是用户主动操作，收到 `invalid_token` 仍可清除本地状态。
  - 返回 `upstream_unavailable` / `rate_limited` / 网络错误 → **保持 Pro**，不更新 `lastValidatedAt`，下次启动再试。
  - 成功 → 用新 token 替换并更新 `lastValidatedAt`。
- **FR-014** `instanceName`：由 UA 推导的可读名 + 日期，如 `Chrome · macOS · 2026-09-29`，不含其它指纹信息。
- **FR-015** 路由：
  - `/pro`：定价卡（价格与权益从 `lib/pro/pro-config.ts` 常量读取）、「购买 Pro」、key 输入框 + 「激活」、
    已激活状态（掩码 key、本设备名、「重新校验」「在此设备停用」）。
  - `/pro/success`：读取 `checkout_id` → `claim` → 成功显示「Pro 已激活」并提供「返回工具」；
    失败时显示错误，并提示「license key 也已发送到你的邮箱，可在 /pro 手动激活」。
  - 顶栏在 `LocaleSwitcher` 左侧加 `Pro` 链接；已激活时显示为徽标样式。
- **FR-016** Entitlement 边界：`@repo/plugin-sdk` 新增 `EntitlementProvider` / `useEntitlement(): { tier, upgradeHref }`（默认 `{ tier: "free", upgradeHref: null }`）。
  Studio 根布局用 `useProLicense().tier` 提供值；**插件只依赖 plugin-sdk，不感知 Creem、token 或 Studio**。
- **FR-017** i18n：所有新文案走 `@repo/i18n` 目录，en + zh 同步；错误码到文案的映射放在 `lib/pro/messages.ts`。

### 预设

- **FR-018** `@repo/plugin-sdk` 新增子路径导出 `@repo/plugin-sdk/presets`：
  - `PresetRecord = { id, namespace, name, optionsVersion, options, createdAt, updatedAt }`
  - `PresetStore` 接口：`list(namespace)`、`put(record)`、`remove(id)`、`persistent`（重命名 / 覆盖 = 改记录后 `put`）；
    默认实现为 IndexedDB（库 `dabang-presets`，store `presets`，索引 `namespace`），IndexedDB 不可用时退化为内存实现
    并让 hook 暴露 `persistent: false`，UI 提示「此浏览器模式下预设不会保存」。
  - `usePresets({ namespace, schema, optionsVersion, migrate? })`：返回 `presets`、`canCreate`、`limit`、
    `saveAs(name, options)`、`overwrite(id, options)`、`rename`、`remove`、`exportJson()`、`importJson(file)`。
  - 读取时每条 `options` 过 `schema.safeParse`；失败且提供了 `migrate(old, fromVersion)` 时先迁移再校验，仍失败则**跳过并不删除**
    （避免插件回滚版本时误删数据），在 hook 返回的 `skipped` 计数中体现。
- **FR-019** 额度：`FREE_PRESET_LIMIT = 1`（每 namespace）。`canCreate = tier === "pro" || presets.length < limit`。
  降级后已有预设全部可见、可应用、可重命名、可删除、可覆盖保存；只有「新建」受限。
  导入 / 导出仅 Pro；免费层按钮可见但点击进入 `/pro`。
- **FR-020** `PresetBar` 组件（同一子路径导出）：下拉选择、另存为、覆盖、重命名、删除、导入、导出；
  达到额度时「另存为」替换为升级提示链接；链接取自 `useEntitlement().upgradeHref`（Studio 提供 `/pro`，未配置 Pro 的构建为 `null` 时不显示链接），插件不硬编码路由。
  可选 `onSaved(options)` 回调在另存为 / 覆盖成功后触发（watermark 用它同步旧键，见 FR-024）。
- **FR-021** 导出格式：
  ```json
  { "format": "dabang-presets", "version": 1, "namespace": "dev.dabang.image.optimize",
    "optionsVersion": 1, "presets": [{ "name": "...", "options": { } }] }
  ```
  导入时 namespace 不符拒绝；逐条校验，合法的以新 id 写入，同名自动追加 ` (2)`；结束时提示「导入 N 条，跳过 M 条」。
- **FR-022** **AI-ready 参数契约**：每个接入插件新增 `src/options.ts`，导出
  `optionsSchema`（zod）、`OPTIONS_VERSION`、`DEFAULT_OPTIONS`，要求：
  - 只含可 JSON 序列化的值；不含 UI 状态（如 `showAdvanced`）、文件、Blob、dataURL。
  - 每个字段带 `.describe()`（英文），供将来直接生成 MCP 工具说明。
  - 单元测试断言 `z.toJSONSchema(optionsSchema)` 不抛错，且 `DEFAULT_OPTIONS` 通过校验。
  - 插件内部现有的 settings 类型改为 `z.infer<typeof optionsSchema>`，不另立一份类型。
- **FR-023** 各插件的 namespace 与参数：

  | 插件 | namespace | options |
  |---|---|---|
  | image-optimize | `dev.dabang.image.optimize` | `{ targetWidth, quality, method, useSharpYuv }`（沿用 `encode-settings.ts` 的范围常量） |
  | image-watermark | `dev.dabang.watermark` | `WatermarkSettings`（logo 只存 `widthPct`，不存图片本身，与现状一致） |
  | video-compress | `dev.dabang.video.compress` | `{ quality: "low" \| "medium" \| "high", maxWidth }` |

  watermark 用共享 namespace `dev.dabang.watermark`（不是插件 id），为以后 pdf-toolkit 接入同一批预设留口子（015「预设互通」）。
- **FR-024** watermark 旧预设迁移：
  - watermark-core 的 zod schema 与现有 `isValidSettings` / `clampSettings` 等价：schema 负责结构与有限性，解析后仍调用 `clampSettings`。
  - image-watermark 首次挂载时，若 namespace 下无预设且 localStorage 存在 `dabang.watermark.preset.v1`，
    导入为名为「My watermark / 我的水印」的预设（占用免费额度那 1 个）。**不删除旧键。**
  - image-watermark 在「另存为 / 覆盖」时同时 `savePreset()` 写旧键，保持 pdf-toolkit 现有「读取上次水印设置」行为不变。
  - 原 `PresetGroup` 保存按钮在 image-watermark 中由 `PresetBar` 替代（`WatermarkControls` 的 `onSavePreset` / `presetSaved` 改为可选，不传则不渲染 `PresetGroup`）；pdf-toolkit 本切片不改，继续传这两个 prop。
  - 迁移只做一次：成功后在 localStorage 写 `dabang.watermark.preset.migrated.v1`，避免用户删光预设后再次被导入；预设存储非持久（内存退化）时不写该标记。

### 非功能

- **NFR-001** 免费用户路径**零新增网络请求**：只有打开 `/pro`、点击购买 / 激活、或已是 Pro 的周期重校验才访问 `/api/pro/*`。
  插件卡片的 `network` 声明不变。
- **NFR-002** 离线：Pro 判定完全基于本地验签，断网不影响。
- **NFR-003** 不引入新的前端运行时依赖（WebCrypto、IndexedDB 原生即可）；Worker 只新增 `hono`。
- **NFR-004** 文件大小遵循项目约定（<400 行常态，单函数 <50 行）。

## 关键技术决策

### 1. 授权接口放在 Studio 自己的 Worker，而不是 `apps/api`

同源无 CORS；密钥只在 Studio Worker；不给 Studio 引入对 API 部署与 Neon 的依赖。`apps/web/worker.ts`
已有完全相同的 Hono + `ASSETS` + `run_worker_first` 模式可照抄。`run_worker_first` 只列 `/api/*`，
静态资源性能不受影响。

### 2. 签名 token 离线验证，而不是每次打开都问 Creem

local-first 要求断网可用；Creem 的 license API 需要服务端密钥。Worker 在激活时替 Creem 背书一次，
签发 ES256 token，前端用内置公钥验签。选 ES256 而非 Ed25519：WebCrypto 的 Ed25519 在较旧 Safari / Chrome 上不可用，
P-256 全平台可用。

### 3. 支付成功后用 `checkout_id` 服务端取 key，而不是验证跳转签名

Creem 在 `success_url` 附带 `checkout_id` 与 `signature`，但签名算法文档未写明。改为 Worker 用 API key
调用 `GET /v1/checkouts?checkout_id=…`，以 Creem 返回的 `status` 与 `license_keys` 为准——这是权威数据，不依赖跳转参数可信度。
风险：拿到他人 `checkout_id` 的人可占用一个设备名额；`checkout_id` 仅出现在买家本人浏览器地址栏，且名额上限 3 并可停用，接受该风险。
补充：claim 响应里的 token 内含完整 license key，因此任何持有 `checkout_id` 的人都能拿到完整 key，风险是**全部 3 个设备名额**而非仅一个。因 `checkout_id` 不可猜测且只出现在买家本人的地址栏，该风险仍被接受。

### 4. 不做 webhook

一次性买断没有续费 / 欠费生命周期；退款与禁用会反映在 license `status` 上，由 7 天重校验捕获。
不做 webhook 就不需要数据库。将来有订阅或账号时再加。

### 5. 客户端门槛，接受可被绕过

Pro 功能（预设管理）完全在本地运行，任何客户端门槛都能被改 JS 绕过；把门槛挪到服务端就违背 local-first。
定价与体验上让付费比破解更省事，是本产品的正确取舍。不做混淆、不做反调试。

### 6. 免费 1 个预设，而不是 0 个

watermark 今天已有免费单预设，改成 0 是功能倒退；1 个足以让用户体验「保存 → 复用」的价值，第 2 个时自然遇到升级点。

### 7. 预设参数即未来 AI 工具参数

MCP 工具需要 JSON Schema 形式的输入定义。FR-022 要求 zod + `.describe()` + `z.toJSONSchema` 可用，
018/019 可直接把 `optionsSchema` 作为 MCP 工具 `inputSchema`，把导出的预设 JSON 作为 Agent 可引用的参数模板。

## Architecture

```
apps/studio/
  worker/
    index.ts           Hono app：/api/pro/* 路由 + 其余交给 ASSETS
    env.ts             Env 类型 + 启动校验
    creem.ts           Creem fetch 客户端（zod 解析响应）
    pro-token.ts       ES256 签发 / 验签（Worker 端）
    errors.ts          错误码 → HTTP 状态 + envelope
    rate-limit.ts      限流中间件
    *.test.ts
  lib/pro/
    pro-config.ts      价格、权益列表、FREE_PRESET_LIMIT 引用
    token.ts           前端验签
    storage.ts         localStorage 读写
    api.ts             /api/pro/* 调用
    use-pro-license.ts
    instance-name.ts
    messages.ts        en/zh 文案 + 错误码映射
  routes/pro.tsx, routes/pro.success.tsx
  routes/__root.tsx    包 EntitlementProvider；顶栏 Pro 链接

packages/plugin-sdk/src/
  entitlement.tsx      EntitlementProvider / useEntitlement
  presets/
    types.ts           PresetRecord, PresetStore, 导出格式 schema
    idb-store.ts       IndexedDB 实现
    memory-store.ts    退化实现（也用于测试）
    use-presets.ts
    PresetBar.tsx
    messages.ts
    index.ts           子路径入口 "./presets"

plugins/{image-optimize,video-compress}/src/options.ts
packages/watermark-core/src/lib/options.ts   WatermarkSettings 的 zod schema
```

数据流（购买）：

```
/pro 购买 → POST /api/pro/checkout → Creem checkout_url → 付款
→ /pro/success?checkout_id → POST /api/pro/claim
   → Creem GET checkout → license_keys[0] → Creem activate → 签发 token
→ storage.ts 保存 → useProLicense.tier = "pro" → EntitlementProvider → usePresets.canCreate
```

### 开发环境

- `bun studio:dev` 仍是 Vite；`vite.config.ts` 增加 `server.proxy["/api"] → http://localhost:8788`。
- 新增脚本 `bun studio:worker:dev` = `wrangler dev --port 8788`（读取 `apps/studio/.dev.vars`，test mode 密钥）。
- `.dev.vars.example` 列出全部变量名（不含值）；`.dev.vars` 已被根 `.gitignore` 的 `**/.dev.vars` 忽略。前端的 `VITE_PRO_*` 放 `apps/studio/.env.local`（同样已忽略），并提供 `.env.example`。
- 新增 `apps/studio/scripts/gen-pro-keys.ts`：生成 P-256 密钥对，输出私钥 JWK（用于 `wrangler secret put PRO_SIGNING_JWK`）与公钥 JWKS（用于 `VITE_PRO_PUBLIC_JWKS`）。

## Error Handling

- 服务端：所有 Creem 调用经 `creem.ts` 统一映射为 FR-009 错误码；未知 4xx 记日志并映射为 `upstream_unavailable`，不向前端透传 Creem 原文。
- 客户端：`api.ts` 对非 JSON / 网络异常统一为 `upstream_unavailable`；UI 按错误码显示本地化文案，并对 `activation_limit_reached` 给出操作指引。
- 本地存储：token / 预设读写全部 try/catch；坏 token 清除，坏预设跳过。
- 重校验失败的分类见 FR-013——**网络类错误永不降级**。

## Testing Strategy

单元（Vitest，`bun run test`）：
- `pro-token`：Worker 签发 → 前端验签通过；篡改 payload / 换 kid / `mode` 不符 → 失败。
- `creem.ts`：mock `fetch` 覆盖 activate / validate / deactivate / get checkout 的成功、404、limit、5xx、超时、响应结构异常。
- Worker 路由：用 Hono `app.request()` + mock Creem，覆盖 FR-003 每条路由及 FR-009 每个错误码。
- `use-pro-license`：7 天重校验触发条件；FR-013 的降级 / 保持分类。
- `storage.ts`：无痕模式抛异常、坏 JSON、旧结构。
- `usePresets`：免费额度、降级后既有预设可用、`safeParse` 失败跳过、`migrate`、导入同名追加、namespace 不符拒绝。
- 各插件 `options.ts`：默认值通过校验、`z.toJSONSchema` 可用、与旧类型等价。
- watermark 迁移：旧键 → 新预设；旧键保留；覆盖保存同步写旧键。

手动（Creem test mode）：
- US1 全流程（测试卡 `4111 1111 1111 1111`），断网刷新后仍为 Pro。
- US2 第 4 台设备报 `activation_limit_reached`；US3 停用后在另一浏览器可激活。
- Creem 后台对测试订单退款 / 禁用 key → 在 `/pro` 点「重新校验」→ 降级，预设仍在。
- 记录到 `specs/017-pro-license/browser-verification.md`。

## Creem 后台配置（上线前由用户完成）

1. Test mode 与 Production 各建一个产品：名称 `Dabang Pro`，类型 one-time，价格按 `pro-config.ts`（默认 **USD 39**，用户可调，两处保持一致）。
2. 产品开启 **License keys**，activation limit = **3**，无过期。
3. 取产品 ID 填 `CREEM_PRO_PRODUCT_ID`；API key 执行 `wrangler secret put CREEM_API_KEY`。
4. 两套环境分别生成签名密钥对（`gen-pro-keys.ts`）。

## Success Criteria

- [x] 本分支新增/修改代码的测试全部通过（除 models.test.tsx 外 1351 个）；`tsc -b`（plugin-sdk、watermark-core）与各包 typecheck 除预先存在的 `routes/models.test.tsx` TS2339 外无错误；eslint 本分支无新增 error（仍有 9 条新增 warning，见 browser-verification.md）
- [ ] `bun run test` 全绿（阻塞于预先存在的 models.test.tsx 8 个失败，不属本分支）
- [ ] US1–US5 在 Creem test mode 下手动验证通过并记录
- [ ] 免费用户打开任一插件，Network 面板无 `/api/pro/*` 请求
- [ ] 断网状态下 Pro 用户可保存第 2+ 个预设
- [ ] image-watermark 旧预设自动迁移；pdf-toolkit 水印读取上次设置行为不变
- [x] 三个接入插件的 `optionsSchema` 均可 `z.toJSONSchema` 导出（单测覆盖）
- [x] 日志中无完整 license key / token（worker 内无 console.log，日志仅用 `maskKey`；单测覆盖）

## Open Questions

- **OQ-001**：一次性产品的 `GET /v1/checkouts` 响应中 `license_keys` 是否在 `completed` 时立即可用？需在 test mode 实测。
  若存在延迟，`claim` 返回 `no_license_on_checkout`，`/pro/success` 以 2s 间隔重试 3 次后再显示「请用邮件中的 key 手动激活」。
- **OQ-002**：Creem 在 activation limit 已满时返回的 HTTP 状态与错误体未见文档，需实测后在 `creem.ts` 中精确映射到 `activation_limit_reached`。
- **OQ-003**：`/api/pro/checkout` 是否要把 `locale` 传给 Creem 以本地化结账页——取决于 Creem 是否支持，实测后决定；不支持则忽略该字段。
