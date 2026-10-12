# Shop Assistant 客服消息与飞书通知

在已有 OAuth 授权基础上实现真实只读收件箱、新消息 Webhook 和飞书**自建应用机器人**通知。页面：`/shop-assistant/inbox`、`/zh/shop-assistant/inbox`。本版本不发送客服回复、不标记已读、不生成演示店铺或客服数据。

## 官方接口

- [Get Authorized Shops](https://partner.tiktokshop.com/docv2/page/get-authorized-shops-202309)：`GET /authorization/202309/shops`，需要 `seller.authorization.info`；取得真实 shop ID 和 cipher。
- [Get Conversations](https://partner.tiktokshop.com/docv2/page/get-conversations-202309)：`GET /customer_service/202309/conversations`，每页最多 20 条。
- [Get Conversation Messages](https://partner.tiktokshop.com/docv2/page/get-conversation-messages-202309)：每页最多 10 条；不将不可见消息返回浏览器。TEXT 解析官方 JSON content；非文本消息显示类型，图片、视频和卡片详情仍需 Seller Center 查看。
- [Sign your API request](https://partner.tiktokshop.com/docv2/page/sign-your-api-request)：排序查询参数，排除 sign/access_token，按路径与精确请求体计算 HMAC-SHA256。访问 Token 只在 `x-tts-access-token` 请求头。
- [Webhook overview](https://partner.tiktokshop.com/docv2/page/tts-webhooks-overview)、[New message](https://partner.tiktokshop.com/docv2/page/14-new-message)：原始字节 `app_key + raw_request_body` 的 HMAC-SHA256，与 Authorization 的小写十六进制值恒定时间比较。订阅 `NEW_MESSAGE`，匹配官方 type=14 与完整消息结构。
- [Get / Update Shop Webhooks](https://partner.tiktokshop.com/docv2/page/update-shop-webhook-202309)：只更新当前账号、所选店铺的 NEW_MESSAGE 地址；随后读取平台配置确认，不能仅依据 PUT 请求声称订阅成功。
- [Token refresh](https://partner.tiktokshop.com/docv2/page/authorization-overview-202407)：服务端 GET `/api/v2/token/refresh`；绝对到期时间、卖家身份、刷新租约及加密密文比较更新。
- [飞书 tenant_access_token](https://open.feishu.cn/document/server-docs/authentication-management/access-token/tenant_access_token_internal)、[发送消息](https://open.feishu.cn/document/server-docs/im-v1/message/create)：自建应用 app_id/app_secret 获取 tenant_access_token，以 receive_id_type=chat_id 发送 interactive 卡片，并设置稳定 uuid。没有使用群自定义 Webhook 机器人。

已通过官方渲染页面确认 Get Authorized Shops 的 Required scope 为 `seller.authorization.info`。2026-10-10 真实生产 Token 含 `seller.customer_service`，但不含卖家授权信息权限，实际获取店铺返回 401 / 105005。新增权限需在 Partner Center 启用并重新授权；刷新旧 Token 不代替新增 scope 的授权。

## 数据与可靠性

- 本站登录校验后，API 仅选择当前用户的连接和店铺。请求其他用户的 shop ID 返回 404，且不调用平台。
- `shop_mapping` 保存授权店铺元数据，cipher 使用现有 AES-GCM 密钥加密，AAD 绑定用户、卖家与店铺。失去授权的映射标为 inactive。
- `shop_message_event` 是持久化通知任务表，只保存所属用户、店铺、消息/会话/通知 ID、时间及发送状态；不保存买家名称、消息正文或原始 Webhook。
- 原始 Webhook 最多 256 KiB，读取有 15 秒上限。先验签再解析；忽略非 BUYER 和不可见消息；拒绝超过 7 天的旧事件和超过当前时间 5 分钟的事件。
- 收到事件后必须成功写入 PostgreSQL，并成功唤醒持久化 Alarm，才返回 200；存储失败或缺少店铺映射返回 503，平台可重试。对 `(user_id, shop_id, message_id)` 与 `(user_id, notification_id)` 两种重复分别去重。
- API Worker 内每个本站账号对应一个 SQLite Durable Object，通过持久化 Alarm 每分钟处理通知任务；不占用账号 Cron 名额。原子租约避免并发重复领取；完成时再次匹配租约，过期任务不能覆盖新处理者的结果。每轮最多 5 个通知批次，每个批次最多 20 条消息，租约 15 分钟，最多 8 次尝试，指数退避最多 1 小时；耗尽后显示 failed，包括最后一次领取后崩溃的恢复情况。
- 发送前检查有效授权、Customer Service scope 和平台返回的店铺归属。只向配置的本站用户对应群发送提醒；默认不读取/转发正文。账号可为每个店铺在收件箱明确开启摘要：按事件 message ID 从真实只读 API 查找，只读取可见 BUYER 消息，最多查找 5 页，展示最近 3 条摘要、每条最多 200 字符。常见邮箱、号码、HTTP 链接被遮盖，非文本显示类型；不发送姓名、Token 或 cipher。摘要仅在当前发送内存中存在，不写任务表或日志。摘要读取失败仍发送提醒与链接。
- 飞书请求 uuid 对相同用户/群/店铺/消息保持一致。数据库去重和平台 uuid 降低重复通知；网络成功但本地提交前中断仍存在至少一次投递的固有不确定性，不承诺跨系统绝对恰好一次。
- 每个账号的 Alarm 每小时清理其超过 30 天的任务元数据。Alarm 在外部 I/O 前先安排下一次执行，故数据库或平台故障不会让通知任务永久失去调度。消息正文由用户打开页面时实时请求，不持久保存。
- 出站请求固定官方 HTTPS 域名，manual 并拒绝 3xx；上游响应有大小与超时上限，不把上游原文、请求 URL、Cookie、签名或密钥写入日志/错误页。

## 配置与部署

沿用已有六项 TikTok OAuth 配置与数据库。新增服务端配置示例在 `apps/api/.env.example`：

```dotenv
TIKTOK_SHOP_WEBHOOK_ENABLED=true
FEISHU_APP_ID=cli_your_application_id
FEISHU_APP_SECRET=your_server_only_app_secret
FEISHU_CHAT_ID=oc_your_group_chat_id
FEISHU_NOTIFICATION_OWNER_USER_ID=your_better_auth_user_id
# 0/30/60；默认 60，同一会话固定窗口合并。
FEISHU_NOTIFICATION_MERGE_SECONDS=60
```

根目录 `.env.local` 已忽略，真实值只放这里或 API Worker secrets。owner 是本站 Better Auth 用户 ID，不是 TikTok shop ID、open_id 或飞书用户 ID。它将一个目标群严格限定到一个本站账号；没有通配所有用户的配置。飞书配置不出现在静态构建中。

1. 在 TikTok Partner Center 开启/获准 `seller.authorization.info` 与 `seller.customer_service`，卖家从产品页重新授权。应用、市场、OAuth 回调沿用现有配置。
2. 执行数据库 additive migration `0003_shop_messages.sql`、`0004_shop_event_idempotency.sql`。保留原连接、state 和迁移历史；不要使用 db:push 替代生产迁移。新增版本还需执行 `0005_shop_notification_cards.sql`（默认关闭的店铺摘要设置、持久化批次 ID、脱敏平台错误码）；直接迁移需 `.env.prod.local` 的生产连接串，详见授权部署文档。
3. 飞书开放平台创建自建应用，启用机器人、授予 `im:message:send_as_bot`、发布生效版本并获得租户管理员批准，添加机器人到目标群，取得 chat_id。所有应用权限和群成员配置都必须真实生效。
4. 将四个 FEISHU 变量写入 API Worker secrets，例如 `bun wrangler secret put FEISHU_APP_SECRET --config apps/api/wrangler.jsonc --env ''`，其余变量替换名称重复执行。不要把密钥值写进命令参数、前端变量或 Git。
5. `bun vitest run apps/api/tests/shop-assistant.test.ts apps/api/tests/shop-messages.test.ts apps/api/tests/shop-alarm.test.ts apps/api/tests/shop-notification-card.test.ts apps/web/lib/shop-assistant-routing.test.ts apps/web/lib/shop-inbox.test.ts apps/app/lib/shop-return.test.ts`；`bun tsc -b apps/api apps/web db`；相关 TS ESLint；`bun run api:build`、`bun run web:build`。
6. 先发布 API，再发布官网：`bun wrangler deploy --config apps/api/wrangler.jsonc --env ''`、`bun wrangler deploy --config apps/web/wrangler.jsonc --env ''`。production 在顶层，保留已部署的 secrets。staging/preview 默认不启用真实接收，需自己的数据库、权限和显式 Durable Object binding 配置。
7. 登录本站并打开收件箱，刷新同步真实店铺，再为所选店铺点击“启用新消息监听”。平台地址为 `https://dabang.dev/api/shop-assistant/webhooks/tiktok`，事件为 NEW_MESSAGE；页面确认从平台查询到的实际订阅。
8. 用真实买家会话产生一条新消息，检查任务 received/pending/sent 状态及真实飞书消息。没有消息、权限或配置时显示真实空状态或错误；测试样例只用于独立测试，不写入生产。

Bun API dev 不运行 Cloudflare Durable Objects；本地持久化 Alarm 需通过 Wrangler dev 测试。生产调度由 API Worker 导出的 `ShopMessageScheduler` 执行；首次店铺同步、订阅或有效 Webhook 会唤醒对应账号，不依赖官网页面保持打开。当前账号免费 Cron 名额已用满，因此使用 SQLite Durable Object Alarm，无需删除其它 Worker 定时任务或升级套餐。

## 消息卡片与运营入口

- `/admin` 首页展示当前账号实际授权到期时间、店铺、飞书/Webhook 配置、任务计数及最近 20 条任务的接收/发送/重试时间、次数和受控错误码。计数按消息而非卡片累计；只含已验签、可见 BUYER 事件，不将平台拒绝的请求或忽略的事件算作接收成功。
- `/admin` 登录与官网内容管理继续保留。导航隐藏尚未接入真实业务的 Analytics/Users/Reports/Settings 模板入口；其旧路由保留，未删除 CMS。手机侧栏默认收起，展开时作为覆盖层，不挤压消息状态内容。此状态接口只查询当前账号，不是全租户管理员接口，且不返回加密凭据。
- 连续消息默认按第一个事件接收时间的 60 秒固定窗口合并，不合并不同会话。任务首次领取时冻结批次成员，重试不会附加新到达的消息；平台 UUID 按原始首条消息保持稳定。持久化 Alarm 每分钟执行，正常新增事件约 60–120 秒后尝试发送；限流、积压与重试会延长时间。将窗口设为 0 可关闭合并。
- 收件箱选择店铺/会话时更新 URL；飞书深链接在未登录时完整保留，登录后返回对应店铺会话。只接受本站规定产品/收件箱路径，拒绝外站跳转。
- 开启摘要后只影响尚未发送的新提醒，不补发历史已成功提醒。遮盖常见联系信息不等于完整匿名化，群成员仍会看到买家文本中的其它内容。
- 发布顺序：先迁移 0005，再构建和部署 API → App → Web。`bun run app:build`；`bun wrangler deploy --config apps/app/wrangler.jsonc --env ''`。已有 Secret 保留，新增合并配置可不填写，默认 60 秒。

## 当前边界

只读消息、飞书卡片和可选摘要已实现；图片/视频/卡片只显示类型。客服回复、标记已读、自动回复、飞书交互回写、用户自行配置多个飞书租户/群仍在规划。Webhook 接收仅实现 NEW_MESSAGE，未处理其它事件；撤销授权通过实际 API 拒绝发送，尚无撤销订阅/删除连接的产品界面。自动轮询补漏未实现，手动刷新消息可重新读取平台状态，不能声称 Webhook 永远不会遗漏。

## 本次修改文件

- API：`apps/api/routers/shop-messages.ts`、`apps/api/lib/shop-assistant/{http,client,messaging-repository,service,webhook,notifications,modules,alarm,scheduler}.ts`；接入与状态更新：`apps/api/routers/shop-assistant.ts`、`apps/api/lib/{app,context,env}.ts`、`apps/api/lib/shop-assistant/repository.ts`、`apps/api/worker.ts`。
- 运行配置：`apps/api/wrangler.jsonc`、`apps/api/types/cloudflare-env.d.ts`（Wrangler 生成）、`apps/api/.env.example`、`apps/web/wrangler.jsonc`。
- 官网：`apps/web/components/ShopInbox.tsx`、`apps/web/lib/shop-inbox.ts`、`apps/web/pages/[...lang]/shop-assistant/inbox.astro`、现有产品页面与文案 `shop-assistant.astro` / `lib/shop-assistant.ts`、`apps/web/package.json`、`bun.lock`（Zod 声明为直接依赖）。
- 数据库：`db/schema/shop-assistant.ts`、`db/migrations/0003_shop_messages.sql`、`db/migrations/0004_shop_event_idempotency.sql`、`db/migrations/meta/_journal.json`。
- 测试：`apps/api/tests/shop-messages.test.ts`、`apps/api/tests/shop-alarm.test.ts`、原授权测试兼容新 FK、`apps/web/lib/shop-inbox.test.ts`。
- 文档：本文件与 `docs/shop-assistant.md`。

## 2026-10-10 发布与验收记录

- 已发布 API `3aa0c723-3252-44d4-823d-50294b1916ef`、官网 `d0f2dd10-1385-4d60-9bbf-36635cd2f23d`。未创建 Git 提交或推送；本地原有编辑保留。
- 生产 additive migrations 0003/0004 已事务应用并读回迁移历史；原有 1 条真实授权连接保留，店铺映射和事件任务目前均为 0。没有向生产写入测试买家数据。
- 81 项相关测试通过，含 OAuth 33 项、消息/通知 37 项、Alarm 4 项、前端路由与 DTO 7 项。`bun tsc -b apps/api apps/web db`、修改 TS/TSX 文件 ESLint、`git diff --check`、API/Web 构建均通过。这不是全仓库所有应用的无错误证明。
- 已从真实 Cloudflare SQLite Durable Object 读回 `scheduled=true` 与实际 `lastRunAt`，确认持久化 Alarm 启动及执行；没有取消账号其它 Cron 任务。
- 线上浏览器验证英文/中文收件箱在 320/375/768/1280px 均为 200、无横向溢出、无 JavaScript 异常；未登录时显示真实 401 与登录/重试入口。
- 首页、中英文产品页、中文首页、现有登录页与授权状态接口均正常返回 200；消息接口未登录返回 401/no-store，未签名 JSON Webhook 返回 401，未接受伪造请求。
- 已检查 26 个官网构建 HTML/JS 和实际下载的入口文件，不含服务端 TikTok app secret 或 Token 加密密钥。
- **待平台配置**：真实账户再次检查仍返回 `authorization_scope_missing`。须开启 `seller.authorization.info`，保留 Customer Service，再从本站重新授权。目前不能宣称已成功读取真实客服会话或已订阅真实店铺 Webhook。
- **待飞书配置**：尚未提供自建应用 app ID/secret、chat ID 与本站 owner 配置；因此没有发送或声称发送成功的真实飞书通知。配置完成后需通过真实买家新消息验收 pending → sent 和群通知，不能用单元测试替代端到端验收。
- 临时迁移/诊断 Worker 已删除，原诊断 URL 返回 404；其本地临时凭据文件已移除。生产仅保留正式消息 API 与内部 Durable Object binding。

## 2026-10-11 飞书配置发布记录

- 已读取用户配置的 `.env.prod.local`，四项飞书变量通过格式检查，并以独立 Secrets 上传到 `dabang-dev-api`；远端名称检查确认四项齐全。未将其它本地环境变量整体覆盖到 Worker。
- 配置的通知所属账号原本没有店铺授权记录。经生产数据库核对，仅有一个实际授权账号，且与此前完成店铺授权的账号一致；已将 `FEISHU_NOTIFICATION_OWNER_USER_ID` 对齐到该账号，并同步修正本地私有环境文件，其余配置值保留。私有环境文件权限为 600。
- API 版本 `85b8578d-4208-492f-bbf7-b1ff89c2f806`、官网版本 `d1cd211f-847c-41b8-b2ea-929a5c52350c` 已发布。没有新增数据库迁移、Git 提交或推送。
- 真实飞书 tenant_access_token 获取成功，机器人信息接口成功；Token 与上游正文均未输出。目标群读取检查返回 HTTP 400 / 99991672（缺少群信息读取权限），因此本次没有宣称目标群投递已验证。
- 正式 API 的模块状态读回：customerService=implemented、newMessageWebhook=enabled、feishu=configured；对应账号 Durable Object 为 scheduled=true，并读到实际 lastRunAt。通知任务目前为空。
- 真实授权账号的 Token 仍只有 Customer Service 权限，缺少 `seller.authorization.info`。店铺同步、订阅与完整真实消息 → 飞书投递链路仍待补齐权限、重新授权后验收；没有生成测试店铺、买家消息或生产通知任务。
- 81 项相关测试、API/Web/DB 类型检查、API 与官网构建、diff 格式检查均通过；线上首页、中文首页、产品页及中英文收件箱页面与状态接口检查通过，消息接口未登录为 401。官网构建文件未包含飞书服务端配置值。本次是配置发布，未重复进行此前 320–1280px 的完整浏览器布局检查。
- 临时校验 Worker 已删除，临时 Secrets 与本地临时凭据文件已清理。

## 2026-10-11 店铺接口 105005 排查

- 从真实 Cloudflare 运行环境重复调用 Get Authorized Shops（`GET /authorization/202309/shops`），均返回 HTTP 401 / 105005；尚未进入 Customer Service 会话读取或店铺 Webhook 订阅步骤。
- 当前真实授权 Token 已包含 `seller.authorization.info` 和 `seller.customer_service`。这与上次发布时缺少卖家授权信息的状态不同；不能再将本次错误归为 Token 未授予该 scope。
- 官方 Common errors 文档将 105005 定义为应用或 Token 缺少接口所需 scope；IP 白名单错误为 36009033。当前页面通用提示同时列举权限、Token 与 IP，不足以区分这两个错误。
- 下一步需在 Partner Center 的当前应用 Manage API 中核对 Get Authorized Shops 对应权限包是否已开启、审核通过并对当前应用生效；若权限状态正常，用官方 API 测试工具测试该接口，并向平台支持提供接口、错误码及请求编号。本站无需新增数据库来修复此权限错误。
- 正式 API 状态读回为 feishu=configured，持久化调度 scheduled=true 且已有真实执行时间；通知任务仍为空。产品页“需配置”是通用功能说明，不代表当前账号服务端配置缺失；目前未确认任何真实买家消息或飞书投递成功。
- 本次未修改正式应用代码或重新发布正式 Worker，没有写入模拟店铺、客服消息、Webhook 订阅或通知任务。
- 本次临时诊断 Worker 已删除，本地诊断代码与凭据文件已移除；正式数据库和授权记录保留。

## 2026-10-12 改进文件

本次主要修改 `apps/api/lib/shop-assistant/{notification-card,notifications,messaging-repository}.ts`、`apps/api/routers/shop-messages.ts`、`db/schema/shop-assistant.ts` 与迁移 `0005_shop_notification_cards.sql`、`apps/web/components/ShopInbox.tsx` 和 `lib/shop-inbox.ts`、产品页登录返回地址、`apps/app/lib/{shop-operations,shop-return}.ts`、后台首页与登录路由；同时更新通知配置示例、数据库迁移索引及相关回归测试。

## 2026-10-12 发布与验收记录

- 本次 API：`cfd19a2a-f286-4b7a-97fd-095d2240dad3`；App：`d349b824-7d7c-45bf-848c-fd07b5d1b54f`；官网：`12d7ceec-1c90-4187-9b5a-7e45810fca32`，均已正式发布。没有创建 Git 提交或推送。
- 严格核对生产迁移历史后，事务执行 additive migration 0005；历史记录从 5 项增为 6 项，原 1 条授权、1 个店铺映射、3 条已发送任务保留。摘要开关默认 false，未替用户开启。
- 98 项相关测试、API/Web/DB 与 App 类型检查、修改 TS/TSX 的 ESLint、diff 检查、API/App/Web 构建通过。消息批次的并发领取、失败重试 UUID 与成员稳定性、隐私开关、按事件 ID 查找正文、摘要失败降级、登录返回路径均有验证。
- 本地隔离浏览器样例验证摘要开启、刷新保留会话、登录准确返回及运营 DTO；收件箱和后台在 320/375/768/1280px 无横向溢出，移动侧栏打开/关闭可用。样例只通过浏览器拦截返回，没有写生产数据库或发送飞书消息。
- 线上中英文收件箱 8 种语言/宽度组合检查通过，无 JS 异常。首页、中英文首页/产品页和登录页正常；未登录 shops/operations/conversations 为 401/no-store，未签名 Webhook 为 401。实际下载的后台 HTML、中文收件箱 HTML 和消息组件与本次本地构建逐字节一致。
- 生产 Durable Object 的持久化 Alarm 保持 scheduled=true，且读回实际最新运行时间。临时迁移 Worker 已删除，其路径返回 404，本地临时配置和凭据也已移除。
- 用户已确认之前的真实消息提醒可送达；本次改为卡片并添加可选摘要，但尚未用新买家消息完成卡片/摘要的生产端到端验收。登录收件箱，为目标店铺开启摘要，再产生一条真实买家新消息，正常约 60–120 秒后检查飞书卡片和后台 sent 记录。历史已发送提醒不会补发。
- 额外修改：`apps/app/components/layout/{index,sidebar,header,constants}.tsx/ts` 的手机导航与模板入口整理；`apps/api/tests/shop-notification-card.test.ts` 的文本长度、控制字符及配置回归检查；`apps/api/.env.example`、`.env.prod.local.example` 新增可选合并窗口。
- 最新 56 个公开构建 HTML/JS/CSS/Map 已检查，不包含本地真实 TikTok 密钥/加密密钥或飞书服务端配置值。
