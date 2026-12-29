# Dabang PDF Pro — Creem 商品与 Cloudflare Worker 配置手册

本手册记录在 Creem 后台创建 **`Dabang PDF Pro`** 独立商业套件商品，并接入 `apps/studio` Cloudflare Worker（ES256 JWS v2 `entitlements[]`）的完整字段与上线步骤。

---

## 1. Creem 后台商品创建字段（Test 模式与 Prod 模式各建一条）

登录 Creem 后台（先在 **Test Mode** 创建并联调通过，再在 **Live Mode** 建正式商品），按以下表单逐项填写：

| 表单字段                    | 推荐填写值                                                                                                                                                                                                                                                                                                                                                    | 说明                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **Product Name**            | `Dabang PDF Pro`                                                                                                                                                                                                                                                                                                                                              | 与 `/pro` 页面标题、CLI 提示保持一致                                                                        |
| **Description**             | `Local-first PDF execution kit for AI Agents (Claude Code, Codex, Cursor, MCP). Includes offline PII redaction with zero-leak audit reports, structured table extraction (JSON/CSV), two-version PDF diff, rotation-aware organize/page-numbers/watermark, compression, and smart OCR. 100% local, zero cloud uploads. Lifetime license for up to 3 devices.` | 面向开发者与合规审计买家的清晰交付说明                                                                      |
| **Billing Type**            | `One-time payment`（一次性买断）                                                                                                                                                                                                                                                                                                                              | 符合“本地确定性工具优先买断制”原则，消除订阅疲劳                                                            |
| **Price**                   | `$19.00 USD`（早鸟测试价）                                                                                                                                                                                                                                                                                                                                    | 与 [pro-config.ts](../apps/studio/lib/pro/pro-config.ts) 中 `PDF_PRO_PRICE` 一致；验证通过后可调至 `$29–39` |
| **Tax Mode**                | `Exclusive` 或 `Inclusive`（按现有 `Dabang Pro` 商品保持一致）                                                                                                                                                                                                                                                                                                | 由 Creem 作为 Merchant of Record 自动代收各国 VAT/GST                                                       |
| **Tax Category**            | `SaaS / Software`（Digital Software License）                                                                                                                                                                                                                                                                                                                 | 与现有 `prod_59h4Li7pxpjafTWiCkCWZX` 保持一致                                                               |
| **License Key**             | **开启（Enabled）**                                                                                                                                                                                                                                                                                                                                           | 必须开启！Worker 会在 `/claim` 和 `/activate` 校验并签发 ES256 JWS v2                                       |
| **Activation Limit**        | `3`                                                                                                                                                                                                                                                                                                                                                           | 单人多机（办公电脑 + 个人本 + CI/备用机），支持随时 `deactivate` 释放名额                                   |
| **License Expiration**      | `Never`（永久有效）                                                                                                                                                                                                                                                                                                                                           | 买断制无过期时间；后续年费/企业版可单独建带过期策略的 SKU                                                   |
| **Default Success URL**     | `https://app.dabang.dev/pro/success`                                                                                                                                                                                                                                                                                                                          | 与 `wrangler.jsonc` 的 `PRO_SUCCESS_URL` 一致；Creem 会自动附加 `?checkout_id=...`                          |
| **Custom Fields / Account** | 不需要（关闭）                                                                                                                                                                                                                                                                                                                                                | 坚持免账号体系（仅 Creem 结账邮箱用于重发 License Key）                                                     |
| **Product Cover Image**     | 可复用 `docs/launch/dabang-pro-product-cover.jpg` 或替换 PDF Pro 专属封面                                                                                                                                                                                                                                                                                     | 16:9 PNG/JPG                                                                                                |

创建完成后，分别记录：

- **Test Mode Product ID**：例如 `prod_test_pdf_xxx`
- **Live Mode Product ID**：例如 `prod_live_pdf_xxx`

---

## 2. Cloudflare Worker 配置（`apps/studio`）

现有 Worker 代码（[worker/config.ts](../apps/studio/worker/config.ts) & [worker/pro-routes.ts](../apps/studio/worker/pro-routes.ts)）已原生支持 `PRO_PRODUCT_CATALOG_JSON` 多商品映射与 ES256 JWS v2 签发，**无需新增任何 Secret**（复用现有的 `CREEM_API_KEY` 与 `PRO_SIGNING_JWK`）。

### 2.1 生产环境 `apps/studio/wrangler.jsonc`

在 `apps/studio/wrangler.jsonc` 的 `"vars"` 中添加 `PRO_PRODUCT_CATALOG_JSON`（将 `<LIVE_PDF_PRO_PRODUCT_ID>` 替换为第 1 步获取的 Live Product ID）：

```jsonc
  "vars": {
    "CREEM_API_BASE": "https://api.creem.io",
    "CREEM_PRO_PRODUCT_ID": "prod_59h4Li7pxpjafTWiCkCWZX",
    "PRO_PRODUCT_CATALOG_JSON": "{\"pdf-pro\":{\"productId\":\"<LIVE_PDF_PRO_PRODUCT_ID>\",\"entitlements\":[\"pdf-pro\"],\"edition\":\"kit\"}}",
    "PRO_SUCCESS_URL": "https://app.dabang.dev/pro/success",
    "PRO_MODE": "prod",
    "PRO_SIGNING_KID": "pro-prod-1"
  },
```

> **向下兼容保证**：
>
> - `CREEM_PRO_PRODUCT_ID`（既有 `$39` 全家桶 `prod_59h4Li7pxpjafTWiCkCWZX`）继续有效，签发 v1 Token 自动享有全量 Pro 权益（含 `pdf-pro` + `automation-pro`）。
> - `pdf-pro` SKU 签发 **JWS v2** Token：`{ v: 2, entitlements: ["pdf-pro"], edition: "kit", mode: "prod", ... }`，仅解锁 `PDF Pro` 套件，不影响后续独立销售 `QA Pro` / `Image Pro`。

### 2.2 本地 Test Mode 联调（`apps/studio/.dev.vars`）

```dotenv
CREEM_API_BASE=https://test-api.creem.io
CREEM_API_KEY=creem_test_xxx
CREEM_PRO_PRODUCT_ID=prod_test_bundle_xxx
PRO_PRODUCT_CATALOG_JSON={"pdf-pro":{"productId":"prod_test_pdf_xxx","entitlements":["pdf-pro"],"edition":"kit"}}
PRO_SUCCESS_URL=http://localhost:5173/pro/success
PRO_MODE=test
PRO_SIGNING_KID=pro-test-1
PRO_SIGNING_JWK={"kty":"EC","crv":"P-256",...}
```

---

## 3. 部署与全链路验收清单

1. **部署 Studio + Worker**：
   ```bash
   bun studio:build
   bun studio:deploy
   ```
2. **验证 `/pro?kit=pdf-pro` 结账跳转**：
   - 打开 `https://app.dabang.dev/pro?kit=pdf-pro`，确认高亮显示 **Dabang PDF Pro ($19)** 卡片；
   - 点击 **Buy PDF Pro**，确认 `POST /api/pro/checkout` 请求体为 `{"locale":"...","product":"pdf-pro"}` 并正确跳转至 Creem 结账页。
3. **验证激活与离线 CLI 导入**：
   - 支付完成跳转 `/pro/success` → 自动 `/api/pro/claim` 签发 ES256 JWS v2；
   - 在 `/pro` 页面查看 `Unlocked kits: pdf-pro`，点击 **Copy CLI command**；
   - 本机终端运行：
     ```bash
     dabang license import --token "<ES256_JWS_V2>"
     dabang license status --json
     dabang kit install <path-or-url-to-kit-pdf-pro> --sha256 <sha256>
     dabang pdf redact --dir ./docs --input sample.pdf --json
     ```
4. **后续扩展多套件只需追加 JSON 条目（零代码修改）**：
   ```json
   {
     "pdf-pro": {
       "productId": "prod_xxx",
       "entitlements": ["pdf-pro"],
       "edition": "kit"
     },
     "qa-pro": {
       "productId": "prod_yyy",
       "entitlements": ["qa-pro"],
       "edition": "kit"
     },
     "bundle-pro": {
       "productId": "prod_zzz",
       "entitlements": ["pdf-pro", "image-pro", "qa-pro", "automation-pro"],
       "edition": "bundle"
     }
   }
   ```
