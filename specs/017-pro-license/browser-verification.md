# 017 — 浏览器 / Creem test mode 验证记录

> **状态**：自动化检查已完成（2026-09-30，分支 `017-pro-license`）；Creem test mode 实测**待执行**——需要产品所有者的 Creem 账号，实现者没有凭据。
> 下方 Creem 清单全部未勾选，OQ-001/002/003 保持开放。

## Automated checks

| 检查 | 命令 | 结果 |
|---|---|---|
| 全量单测 | `bun run test` | 176 个文件通过、1 个失败；1351 通过 / 8 失败。**8 个失败全部在 `apps/studio/routes/models.test.tsx`**（`ModelsPage` 未导出，既有问题，与本特性无关，未修） |
| 声明构建 | `cd packages/plugin-sdk && npx tsc -b`；`cd packages/watermark-core && npx tsc -b` | 均通过 |
| 类型检查 | `bun run typecheck` 于 apps/studio、packages/plugin-sdk、packages/watermark-core、plugins/image-optimize、image-watermark、video-compress、pdf-toolkit | 除 apps/studio 的既有 `routes/models.test.tsx(35,9) TS2339 ModelsPage` 外全部通过 |
| lint | `bun lint` | 全仓既有 201 errors / 67 warnings（退出码 1）。本分支新增 2 个 error 已修复（commit `46e4b10`：`ProSuccessPage.tsx` 的禁用注释引用了不存在的 `react-hooks/exhaustive-deps` 规则；`pro-license.test.tsx` 在函数内定义 `Probe` 组件）。剩余为新文件上的 warning（ref 命名、`useContext` / `Context.Provider` 风格、exhaustive-deps）及 image-optimize / image-watermark 各 1 条 ref 命名 warning，属仓库通行的风格类 warning，未处理 |
| console.log 检查 | `grep -rn "console.log" apps/studio/worker apps/studio/lib/pro packages/plugin-sdk/src/presets` | 无匹配 |
| 构建 | `bun studio:build` | 通过（`check-dist-assets`：267 个产物无问题） |
| 部署演练 | `bun --cwd apps/studio wrangler deploy --dry-run --outdir /tmp/studio-dry` | 通过；绑定 `PRO_RATE_LIMITER`、`ASSETS`、`CREEM_API_BASE`、`CREEM_PRO_PRODUCT_ID("")`、`PRO_SUCCESS_URL`、`PRO_MODE=prod`、`PRO_SIGNING_KID=pro-prod-1`。**注意 `CREEM_PRO_PRODUCT_ID` 目前为空**，见下方 Production setup |

**models.test.tsx 失败为既有问题的证据**：`git diff --name-only bcd4afe..HEAD | grep routes/models` 无输出——本分支既未改 `routes/models.tsx`，也未改 `routes/models.test.tsx`。

**日志中无完整 key / token 的证据**：`grep -rnE "console\.(log|error|warn)" apps/studio/worker apps/studio/lib/pro`（排除测试）共 3 处调用：

| 位置 | 记录内容 |
|---|---|
| `apps/studio/worker/config.ts:52` | 仅缺失/非法的环境变量**名称**列表，不含值 |
| `apps/studio/worker/pro-routes.ts:27` | 路由名、HTTP status、Creem `traceId`，key 仅经 `maskKey(key)`；token 不出现 |
| `apps/studio/worker/pro-routes.ts:44` | 仅错误的 `name`，不含 message、key、token |

`apps/studio/lib/pro` 无任何 console 调用。测试 `apps/studio/worker/pro-routes.test.ts` 的 `never logs the full key`（第 77 行）让上游返回 500 后断言 `console.error` 被调用且调用参数序列化后不含完整 key；该文件 21 个测试全部通过。

## Setup（Creem test mode，一次性）

1. Creem 控制台切到 **test mode**，创建产品 `Dabang Pro`：one-time，**USD 39**，开启 **License keys**，activation limit = **3**，无过期。记下产品 ID 与 test API key。
2. 生成测试签名密钥：`bun --cwd apps/studio pro:keys pro-test-1`，输出的私钥 JWK 与公钥 JWKS 分别用于下面两个文件。
3. 复制 `apps/studio/.dev.vars.example` → `apps/studio/.dev.vars`，**所有键都要填**（缺失的键会回落到 `wrangler.jsonc` 的 prod vars，导致测试流量打到生产配置）：
   `CREEM_API_KEY`、`PRO_SIGNING_JWK`、`CREEM_API_BASE=https://test-api.creem.io`、`CREEM_PRO_PRODUCT_ID`、`PRO_SUCCESS_URL=http://localhost:5173/pro/success`、`PRO_MODE=test`、`PRO_SIGNING_KID=pro-test-1`。
4. 复制 `apps/studio/.env.example` → `apps/studio/.env.local`：`VITE_PRO_PUBLIC_JWKS=<公钥 JWKS>`、`VITE_PRO_MODE=test`。
5. `bun studio:build` 一次（`wrangler dev` 需要 `dist/`）。
6. 两个终端分别运行 `bun studio:worker:dev`（:8788）与 `bun studio:dev`（:5173，代理 `/api` 到 :8788）。
7. 结账页用测试卡 `4111 1111 1111 1111`（任意未来有效期、任意 CVC）。

## Creem test mode（pending — requires the owner's Creem account）

### US1 — 购买并自动解锁

- [ ] 免费状态下打开 image-optimize，保存第 2 个预设 → 出现「Pro 可保存无限预设」提示，点击进入 `/pro`。
- [ ] 点「购买 Pro」→ 跳转 Creem 托管结账页（test mode）；支付成功后回到 `/pro/success?checkout_id=…`。
- [ ] 页面无需手动复制 key 自动激活，显示「Pro 已激活」；返回插件可保存第 2+ 个预设。
- [ ] 刷新 `/pro`、关闭网络后重新加载，Pro 状态仍在。
- [ ] Creem 后台该 license 的 activation 计数为 1；`wrangler dev` 日志中无完整 key / token（只有掩码与 trace_id）。

### US2 — 用 key 激活另一台设备

- [ ] 在另一个浏览器 profile 打开 `/pro`，粘贴邮件中的 license key → 「激活」成功，显示掩码 key 与设备名。
- [ ] 在第 2、3 台设备重复，均成功；第 4 台激活时提示「已达 3 台设备上限，请先在旧设备上停用」（错误码 `activation_limit_reached`）。

### US3 — 停用本设备

- [ ] `/pro` 显示掩码 key（`ABCD…-WXYZ`）、设备名、「在此设备停用」。
- [ ] 点击停用 → 回到免费层，Creem 后台 activation 计数减 1；此前保存的所有预设仍在且可应用，只是不能新建超过 1 个。
- [ ] 停用后，之前被拒的第 4 台设备现在可以激活。

### US4 — 预设管理

- [ ] 三个接入插件（image-optimize、video-compress、image-watermark；pdf-toolkit 水印按其设计）都有预设栏：选择、另存为、覆盖保存、重命名、删除。
- [ ] 免费用户：第 2 个预设被拦并引导到 `/pro`；无导入 / 导出。Pro 用户：无限预设，「导出 JSON」「导入 JSON」可用，导出再导入内容一致。
- [ ] 免费用户打开每个插件，Network 面板**没有任何 `/api/pro/*` 请求**。
- [ ] image-watermark 升级前保存的旧预设自动迁移为命名预设；pdf-toolkit 水印读取上次设置的行为不变。

### US5 — 退款后降级

- [ ] Creem test 后台对该订单退款并禁用 license。
- [ ] 在 `/pro` 点「重新校验」→ 降级为免费层，预设保留。
- [ ] 反例：断网或 Worker 返回 5xx / 429 时点重新校验 → **不降级**，只提示暂时无法校验。

### Review Focus

1. - [ ] **image-optimize：先应用预设再添加文件，宽度保持。** 步骤：保存一个宽度 800 的预设 → 刷新页面 → 在未添加任何文件时应用该预设 → 再拖入图片。预期：宽度仍为 800，未被图片实际宽度覆盖。
2. - [ ] **刷新 `/pro/success?checkout_id=…`，不会多占设备名额。** 步骤 A：认领进行中（Network 面板限速）刷新；步骤 B：成功后再次带原 query 访问。预期：Creem 后台 activation 计数始终为 1；成功后地址栏 query 已被清除。
3. - [ ] **离线停用：保留 Pro 并显示错误。** 步骤：Pro 状态下 DevTools 设为 Offline → `/pro` 点「在此设备停用」。预期：显示网络错误提示，仍是 Pro，本地 token 未删除；恢复网络后再停用成功。
4. - [ ] **多标签同步：tab A 激活，tab B 无需刷新变为 Pro。** 步骤：两个标签同开 `/pro`（免费）→ tab A 用 key 激活。预期：tab B 自动切换为 Pro 状态；tab A 停用后 tab B 回到免费。
5. - [ ] **导入非法文件被拒且不写入。** 步骤：Pro 状态下分别导入 (a) 超过大小上限的文件，(b) 非 JSON 文件，(c) 其他插件命名空间导出的 JSON。预期：每种都提示明确错误消息；预设列表不变，localStorage 中该命名空间无改动。

## Open questions to resolve during the run

- **OQ-001**（license key 是否在 `completed` 时立即可用）：观察付款后立刻回跳到 `/pro/success` 时，`GET /v1/checkouts` 的响应里 `license_keys` 是否已存在。若首次为空、重试后才有，记录所需等待时间，并确认 `ProSuccessPage` 的重试次数与间隔（`MAX_ATTEMPTS`、`retryDelayMs`）足够；若立即可用，可考虑减少重试。
- **OQ-002**（activation limit 已满时的响应）：在第 4 台设备激活时，抓取 Creem 返回的 HTTP 状态码与错误体（message 文本）。若与 `apps/studio/worker/creem.ts` 中 `mapCreemFailure` 的匹配模式不一致，收紧该映射并补单测，确保用户看到 `activation_limit_reached` 而非通用错误。
- **OQ-002 附带检查**：`validate` 响应必须包含 `instance.status = active`（否则每个 Pro 用户会在第 7 天重校验时被降级）。在 test mode 里抓包确认。
- **OQ-003**（结账页本地化）：观察 Creem 结账请求是否接受 `locale` 参数、结账页是否随之显示中文。若不支持，删去 `/api/pro/checkout` 对 `locale` 的转发；若支持，确认 en / zh 均生效。

## Production setup

### Launch checklist

- [ ] 生成生产密钥：`bun --cwd apps/studio pro:keys pro-prod-1`。
- [ ] 提交 `apps/studio/.env.production`，内容为生产公钥 JWKS 与 `VITE_PRO_MODE=prod`。公钥不是机密；生产构建中该文件优先于 `.env.local`。
- [ ] 测试值只放在 `apps/studio/.env.development.local`，不要放 `.env.local`，这样本地执行生产构建时永远不会打入测试公钥。
- [ ] 在 `apps/studio/wrangler.jsonc` 的 `vars` 填入真实 `CREEM_PRO_PRODUCT_ID`（`wrangler deploy` 会以该文件覆盖控制台里的手动修改；仓库当前为空字符串，直接部署会使 Pro 不可用）。
- [ ] 设置 secrets：`bun --cwd apps/studio wrangler secret put CREEM_API_KEY`（production API key）与 `bun --cwd apps/studio wrangler secret put PRO_SIGNING_JWK`（私钥 JWK）。
- [ ] 确认 `wrangler.jsonc` 的 vars：`CREEM_API_BASE=https://api.creem.io`、`PRO_SUCCESS_URL=https://app.dabang.dev/pro/success`、`PRO_MODE=prod`、`PRO_SIGNING_KID=pro-prod-1`。
- [ ] `bun studio:build` 后先跑 `wrangler deploy --dry-run` 确认绑定，再部署。

### Creem 产品

在 Creem **production** 中创建同样的产品（one-time、USD 39、License keys、activation limit 3），取真实产品 ID。

### 密钥轮换（不降级付费用户）

1. 生成新密钥对：`bun --cwd apps/studio pro:keys pro-prod-2`。
2. 把旧公钥（带 `kid: pro-prod-1`）放入 `wrangler.jsonc` vars 的 `PRO_PREVIOUS_PUBLIC_JWKS`（JSON 字符串 `{ "keys": [...] }`）。
3. 把 `PRO_SIGNING_KID` 改为 `pro-prod-2`，`wrangler secret put PRO_SIGNING_JWK` 换成新私钥。
4. `apps/studio/.env.production` 的 `VITE_PRO_PUBLIC_JWKS` 同时包含新旧两把公钥后重新构建部署，使已存的旧 token 仍能在本地验签。
5. 已激活的用户在下次重校验（7 天）时由 Worker 用新密钥重新签发 token。待足够长时间后，才可从 `PRO_PREVIOUS_PUBLIC_JWKS` 与前端 JWKS 中移除旧公钥。
