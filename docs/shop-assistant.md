# Dabang Shop Assistant 实现与部署

## 仓库与部署检查

依据实际配置检查，AGENTS.md 中的旧版本与 `backend/frontend/tests` 示例不是当前结构。仓库使用 Bun >= 1.3 workspaces、TypeScript 6.0。

| 目录                                    | 用途 / 技术                                                          |
| --------------------------------------- | -------------------------------------------------------------------- |
| `apps/web`                              | Astro 6.1、React 19 islands、Tailwind 4；静态官网与 Hono 边缘 Worker |
| `apps/api`                              | Hono 4、Zod 4、tRPC 11、Better Auth；API Worker，Bun 本地开发        |
| `apps/app`                              | React 19、TanStack Router；现有 `/admin` 登录与管理应用              |
| `apps/studio`                           | 独立工具产品与 Worker；此次不改变功能                                |
| `db`                                    | PostgreSQL、Drizzle 0.45 schema 与 SQL migrations                    |
| `packages/*`、`plugins/*`               | 共享 UI、核心库、工具插件                                            |
| `infra`、`.github/workflows/deploy.yml` | Terraform 与 Cloudflare Workers 发布流程                             |

部署链路为浏览器 → `dabang-dev-web` → 静态资源或 `API_SERVICE` → `dabang-dev-api` → Hyperdrive → PostgreSQL。已有根页面登录提示、`/admin`、`/_app`、演示页门禁继续沿用原逻辑。`/tiktok/callback` 显式转发到 API，`assets.run_worker_first` 防止静态资源优先处理本产品回调与 API。

产品页复用 `BaseLayout`、纸白/森林绿变量、字体、导航、页脚与移动菜单。英文 `/shop-assistant`，中文 `/zh/shop-assistant`，语言切换与 SEO 链接对应实际生成的页面。

## 功能边界

已实现响应式介绍页、登录后的卖家授权入口、回调校验、服务端 Token 换取、加密持久化、基于真实已保存记录的状态查询。配置缺失时授权禁用，没有测试授权入口、虚构 Token、前端成功标志或伪造客服数据。

Customer Service API、新消息 Webhook 和飞书自建应用机器人现已接入独立模块，见 [客服消息部署文档](./shop-messages.md)。真实权限与配置不足时返回错误，不产生虚构数据。Webhook 未启用时返回 503，启用后先验签、持久化，再异步通知。

自动 Token 刷新和 Get Authorized Shops 店铺映射已实现。授权撤销 Webhook、本地连接删除/数据管理界面尚未实现。页面说明“授权已保存”不代表平台实时权限有效。只接受标准卖家 Token（`user_type=0`），Creator、Partner、Global Selling 不属于本版范围。

## 官方接口依据与安全实现

核对以下 TikTok Shop 官方页面及其公开 document/detail 接口；部分页面需要 JavaScript 才能显示。未使用 TikTok Login Kit 的 OAuth 流程。

- [Create your App](https://partner.tiktokshop.com/docv2/page/create-your-app)
- [Authorization overview](https://partner.tiktokshop.com/docv2/page/authorization-overview-202407)
- [Seller authorization guide](https://partner.tiktokshop.com/docv2/page/seller-authorization-guide)
- [OAuth client setup](https://partner.tiktokshop.com/docv2/page/create-tts-app-oauth-client)
- [Customer Service Get Conversation](https://partner.tiktokshop.com/docv2/page/get-conversation-202601)

卖家授权按市场选择 `https://services.us.tiktokshop.com/open/authorize` 或 `https://services.tiktokshop.com/open/authorize`，参数为 `service_id`、随机 `state`。Redirect URL 在 Partner Center 登记，禁止浏览器提供任意回跳地址。

回调将 `code` 作为 `auth_code`，服务端 GET `https://auth.tiktok-shops.com/api/v2/token/get`，携带 `app_key`、`app_secret`、`auth_code`、`grant_type=authorized_code`。`access_token_expire_in`、`refresh_token_expire_in` 是 Unix 到期时间，不能加当前时间。

- 发起授权必须有现有 Better Auth 登录，POST 表单的 Origin 和入口域名必须匹配配置的 HTTPS 回调域名。
- state 与浏览器绑定随机值各 32 字节，使用 Web Crypto。数据库只存 SHA-256 哈希、本站用户与 10 分钟到期时间。
- 浏览器 Cookie 为 Secure、HttpOnly、SameSite=Lax、无 Domain，路径限定 `/tiktok/callback`。
- 回调通过 PostgreSQL **DELETE ... RETURNING** 一次消费 state，同时匹配用户、浏览器与时间。并发回调最多一次换 Token；使用无缓存 `dbDirect`。
- 校验缺失/重复参数、过期 state、用户切换、app_key 不匹配，处理拒绝授权、网络超时、非成功业务码、错误身份、无效/过期 Token 和存储失败。失败后重新发起授权，不自动重试一次性 code。
- Token 请求最多 10 秒、响应最多 64 KiB。使用 `redirect: "manual"` 并拒绝全部 3xx，禁止把密钥转发到上游 Location；错误信息不反射上游内容。
- 两个 Token 与 granted scopes 使用独立 AES-256-GCM 密钥、随机 IV 加密。AAD 绑定本站用户与卖家 ID，密文带 `v1` 版本；密钥不入库。
- 状态查询按登录用户过滤，只返回连接状态和模块可用状态，不选择或返回 Token。只有真实 Token 成功保存后才产生连接记录。
- API 请求日志跳过本产品路径；异常返回固定原因，动态响应设置 no-store、no-referrer。回调重定向移除 code/state，产品页清除错误查询参数。

运维必须保证 Cloudflare、反向代理和 APM 不记录回调查询字符串、Cookie 或完整 Token 请求 URL；平台要求 GET 换 Token，出站 URL 含密钥。不要把完整追踪输出保存到公开日志。

OAuth 授权保存不要求客服 scope；已实现的只读消息适配器会检查 `granted_scopes`、Token 有效性、店铺归属与市场可用性；例如客服会话接口需要获准的 `seller.customer_service`，不能把“Token 存在”当作客服权限已开通。

## 环境变量与部署

示例在 `apps/api/.env.example`，仅 API 服务端使用。禁止添加 `PUBLIC_`、`VITE_`、`API_` 前缀。全部为空时现有功能仍可运行，本产品授权保持禁用。

Bun 本地开发将示例值填入根目录未跟踪的 `.env.local`；Wrangler 联调可使用 `apps/api/.dev.vars`。这两个文件已被 Git 忽略，不应提交任何真实凭据。

| 变量                               | 要求                                                                       |
| ---------------------------------- | -------------------------------------------------------------------------- |
| `TIKTOK_SHOP_APP_KEY`              | Partner Center App Key                                                     |
| `TIKTOK_SHOP_APP_SECRET`           | App Secret，只存 API Worker secret                                         |
| `TIKTOK_SHOP_SERVICE_ID`           | 与同一个 App 对应的授权 Service ID                                         |
| `TIKTOK_SHOP_MARKET`               | `US` 或 `ROW`，匹配应用与卖家市场                                          |
| `TIKTOK_SHOP_REDIRECT_URI`         | `https://dabang.dev/tiktok/callback`；测试环境换为自己的域名               |
| `TIKTOK_SHOP_TOKEN_ENCRYPTION_KEY` | 独立随机 32 字节，标准 base64；用 `openssl rand -base64 32` 生成并安全保存 |

1. 在 Partner Center 创建/选择应用，启用 API，确认市场、卖家类型和审核状态。登记精确 Redirect URL，核对 Copy authorization link 的 service_id 和域名；只开启当前必要权限。客服 scope、新消息订阅在后续开发阶段申请。开发阶段按官方指南使用 Development Shops 测试账号。
2. 备份目标数据库，检查迁移历史。生产 DATABASE_URL 放在根目录忽略的 `.env.prod.local`（模板见 `.env.prod.local.example`），或显式导出；prod 不再回退到 `.env.local` / `.env`，并拒绝 localhost。迁移脚本使用 Bun shell 环境变量赋值与已安装的 drizzle-kit，不再临时下载 cross-env。在目标环境加载正确 DATABASE_URL，执行 `bun run db:migrate`；staging 使用 `bun run db:migrate:staging`，production 使用 `bun run db:migrate:prod`。确认新增 `shop_oauth_state`、`shop_connection`。2026-10-10 已通过现有生产 Hyperdrive 绑定执行本次远程 additive 迁移，见下方发布记录。
3. 将上述六项配置写入 API Worker。可以全部使用 secrets，交互命令如 `bun wrangler secret put TIKTOK_SHOP_APP_SECRET --config apps/api/wrangler.jsonc`，另外五项替换名称重复写入。staging/preview 加相应 `--env`；production 是配置顶层，不传 `--env production`。密钥不可放到官网 Worker、静态构建配置或命令参数值中。
4. 确认 API 原有 Better Auth、Google 登录和 Hyperdrive 可用；`HYPERDRIVE_DIRECT` 必须关闭缓存。当前生产两个 Hyperdrive 绑定指向同一 ID；2026-10-10 已核对并关闭该配置的查询缓存。连接池仍保留；以后创建独立缓存配置时，不得让 DIRECT 指向有缓存配置。
5. 执行 `bun install --frozen-lockfile`、`bun vitest run apps/api/tests apps/web/lib/shop-assistant-routing.test.ts`、`bun tsc -b apps/api apps/web db`、`bun run api:build`、`bun run web:build`。API/web 可分别运行 `wrangler deploy --dry-run` 验证发布包。
6. 按现有顺序先 `bun run api:deploy`，再 `bun run web:deploy`。无需重部署未修改的 app/studio；已有 GitHub Actions 保持原发布流程。staging/preview 使用对应 Wrangler 环境参数。
7. 在线验收两个语言页面、本站登录、真实 TikTok 官方跳转、回调和数据库密文。测试取消授权、过期/重复 state，确认前端和日志无凭据；完成真实开发店铺及平台审核后再对外开放。

Astro `web:dev` 只提供静态页；联调需经过官网 Worker 入口或配置同源代理。缺失配置的状态与回调可在 HTTP 本地 Worker 检查，真实授权必须走配置的 HTTPS Origin。

修改加密密钥会使旧密文无法解密。业务 API 上线前需实现有审计的密钥轮换/重新加密或安排卖家重新授权，不能直接覆盖密钥。同时补齐撤销授权处理、连接删除和客服数据保留政策。

## 验证与已有问题

- 新增 27 项测试，包含 PGlite 实际 PostgreSQL 引擎、整个 SQL migration 链及重复迁移、OAuth 失败/并发/重放、用户隔离、加密和禁用 Webhook。
- API/web/db 范围类型检查、修改的 TypeScript 文件 ESLint、官网/API 构建和两个 Worker 打包 dry run 通过。
- 本地 Cloudflare Workers 多服务入口实际返回未配置状态，回调正确转发并清除 Cookie，没有模拟真实授权成功。
- 浏览器验收英文/中文各 320、375、768、1280px，无横向溢出或 JS 异常，授权按钮正确禁用；原 `/`、`/zh/`、`/features`、`/pricing`、`/about` 均返回 200。
- 全仓测试包含嵌套 worktree，已有 `apps/studio/routes/models.test.tsx` 的 8 项测试失败，原因是 `ModelsPage` 导出不存在。全仓 typecheck 同样被它阻塞；本次未改 Studio。
- `db:generate` 被旧 `0000_snapshot.json` 格式阻塞，虽退出码为 0 但未生成迁移。本次手写 additive SQL、登记 journal，并通过实际 PostgreSQL 引擎和 Drizzle migrator 验证。后续自动生成 schema 迁移前需单独修复旧 snapshot，不能忽略生成器错误或执行重建旧表的结果。

## 修改文件

- 官网：`apps/web/pages/[...lang]/shop-assistant.astro`、`apps/web/lib/shop-assistant.ts`、`apps/web/layouts/BaseLayout.astro`、`apps/web/worker.ts`、`apps/web/wrangler.jsonc`、`apps/web/.env.example`。
- OAuth：`apps/api/routers/shop-assistant.ts`、`apps/api/lib/shop-assistant/{tiktok,crypto,repository,modules}.ts`、`apps/api/lib/app.ts`、`apps/api/lib/env.ts`、`apps/api/worker.ts`、`apps/api/dev.ts`、`apps/api/.env.example`。
- 数据库与发布配置：`db/schema/shop-assistant.ts`、`db/schema/index.ts`、`db/migrations/0002_shop_assistant.sql`、`db/migrations/meta/_journal.json`、`db/package.json`、`db/drizzle.config.ts`、`.env.prod.local.example`、`apps/api/wrangler.jsonc`。
- 测试与依赖：`apps/api/tests/shop-assistant.test.ts`、`apps/web/lib/shop-assistant-routing.test.ts`、`package.json`、`bun.lock`（PGlite 仅开发/测试依赖）。
- 文档：`docs/shop-assistant.md`。

## 2026-10-10 生产发布记录

- 通过已有 Cloudflare 登录发布，使用 API Worker secrets 写入六项 TikTok 配置，保留已有 Better Auth / Google secrets。用户填写的 `MY` 对应马来西亚，按授权域名区域配置为 `ROW`；本站精确回调为 `https://dabang.dev/tiktok/callback`。
- 本地真实 TikTok 配置迁入根目录 Git 忽略的 `.env.local`，权限 0600；未提交、推送真实密钥。
- 生产数据库为 Neon，通过 `dabang-dev` Hyperdrive 连接。为避免本地 localhost 误迁移，使用只接受随机 secret Bearer 的临时 Worker 核对表、`user.id` 主键及历史，再在事务与 advisory lock 内执行固定 `0002` SQL。没有通用 SQL 执行端点；完成后删除了临时 Worker。
- 旧 `0000` 生产哈希与当前仓库不同，但时间戳一致；`0001` 哈希及时间戳一致。保留原历史记录，不重放旧 SQL。本次 `0002` 哈希为 `ae606f01320050d73298c7cb5307b2ae289ffc1fd4cb63e005d2a47617c53627`，两张表与列结构已核对；重复迁移返回未应用且验证成功。
- 生产 Hyperdrive `e69d7b397a054f4ca29f1c8f4ff633b0` 原先启用查询缓存，已通过 `wrangler hyperdrive update ... --caching-disabled` 关闭。两个生产绑定共用此配置，现有请求保留连接池，但读取会直达数据库。
- API 版本：`5859eb8b-c6cf-401c-9d0d-3717c3992624`。官网版本：`7274b456-32c5-45da-a7f9-613dc909741b`。未重部署 app/studio。
- 已在线确认状态 `configured=true`、`authenticated=false`、`connected=false`；未登录发起返回 `login_required`，跨站 Origin 返回 `invalid_origin`，无有效 state 回调返回 `invalid_state`，Webhook 返回 501。
- 线上浏览器验收英文/中文各 320、375、768、1280px，均无横向溢出、无 JS 异常，显示真实未登录状态；登录按钮到 `/admin/login` 正常。原首页、中英文首页、features、pricing、about、登录页均返回 200，HTML 与加载的产品脚本未包含 App Secret 或加密密钥。
- 真实授权仍需用户登录本站，并用 Partner Center 允许的卖家/Development Shop 完成官方同意页面；本次没有替用户模拟成功或写入伪造店铺数据。仍需确认应用审核、service_id 与 App 对应、Redirect URL 登记和市场权限。

后续生产迁移如直接运行 `bun run db:migrate:prod`，仍需单独配置 `.env.prod.local` 的生产数据库连接串。Hyperdrive 不返回密码，本次通过已有绑定完成迁移，不代表本地已获得生产连接密码。

## 2026-10-10 Token 换取失败修复

- 通过带随机 Bearer secret 的临时诊断 Worker 只读核对实际生产数据库：两张授权表和 `0002` 迁移均存在、数据库可连接；检查时连接记录为 0。无需另建数据库，也不应重建已有表。
- 在 Cloudflare 上复现原请求方式：`redirect: "error"` 直接抛出 `Invalid redirect value, must be one of "follow" or "manual"`，请求尚未到达 TikTok。相同接口改用 `manual` 收到 HTTP 200 JSON；缺失参数的公开探测返回平台码 `98001004`，这个码只属于无凭据探测，不代表用户的授权错误。
- 修复为手动检查并拒绝 3xx。临时 Worker 使用 API 相同兼容日期 `2025-08-15`、直接导入修复后的 `exchangeCode`，无真实密钥和授权码的负向探测成功返回安全的 `business / HTTP 200 / 98001004` 诊断，验证真实运行时不再拒绝请求模式。没有模拟卖家授权、写入连接或客服数据。
- 换 Token 失败只记录受控阶段、HTTP 状态和有界整数平台码；不记录平台消息、响应原文、请求 URL、Cookie、密钥、code 或 Token。回调使用 `oauth_phase` / `oauth_http` / `oauth_code` 携带这些安全字段，页面显示后清除错误查询参数。浏览器仅显示预定义阶段和合法整数。
- 36 项产品测试通过，包含运行时回归、302/307 不转发凭据、不保存连接、一次性 state、超时及诊断隐私；API/web/db 类型检查、相关 TS ESLint、API/官网构建通过。
- 修复发布：API `3c800898-fb7b-4465-8cf4-b81d63fa9186`；官网 `10bcaa62-b711-4422-89a4-a0498e98e66b`。已有 Worker secrets 保留，不需要新增环境变量或数据库迁移。
- 临时诊断 Worker、路由和本地诊断凭据已删除；原诊断地址在线返回 404。
- 修复后线上浏览器验证中英文各 320、375、768、1280px，8 项检查均无溢出和 JS 异常，安全诊断显示后清除查询参数，HTML/加载脚本没有应用密钥或加密密钥。原首页、中文首页、features、pricing、about、登录页均为 200；未登录、跨站 Origin、无效 state 防护和禁用 Webhook 保持有效。该错误展示测试没有模拟真实平台错误或授权成功。
- 用户必须从产品页刷新后重新发起真实授权，旧 state/code 不可重试；最终店铺连接是否成功需通过该真实授权确认。Customer Service scope 的批准不能修复请求运行时异常，也不代表客服 API 模块已启用。
