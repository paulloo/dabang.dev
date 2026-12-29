import { defineMessages } from "@repo/i18n";
import type { ProErrorCode } from "./protocol";

export const proMessages = defineMessages<{
  nav: string;
  eyebrow: string;
  title: string;
  lead: string;
  price: (amount: number, currency: string) => string;
  lifetime: string;
  perks: string[];
  freeNote: string;
  buy: string;
  pdfProBadge: string;
  pdfProTitle: string;
  pdfProLead: string;
  pdfProLifetime: string;
  pdfProPerks: string[];
  pdfProBuy: string;
  bundleBadge: string;
  bundleTitle: string;
  entitlementsRow: string;
  haveKey: string;
  keyLabel: string;
  keyPlaceholder: string;
  activate: string;
  activeTitle: string;
  keyRow: string;
  deviceRow: string;
  deviceLimit: (limit: number) => string;
  revalidate: string;
  deactivate: string;
  confirmDeactivate: string;
  localRuntimeTitle: string;
  localRuntimeHint: string;
  copyToken: string;
  copyCliCmd: string;
  copyKitInstallCmd: string;
  copied: string;
  localAuthTitle: string;
  localAuthHint: string;
  localAuthPlaceholder: string;
  localAuthConnect: string;
  localOfflineActivateTitle: string;
  localOfflineActivateHint: string;
  localOfflineTokenLabel: string;
  localOfflineTokenPlaceholder: string;
  localOfflineActivateBtn: string;
  localOpenWebPro: string;
  localActiveNote: string;
  localRefresh: string;
  localClear: string;
  localConfirmClear: string;
  unavailable: string;
  unverified: string;
  successTitle: string;
  successBody: string;
  claiming: string;
  backToTools: string;
  claimFailedHint: string;
  missingCheckout: string;
  errors: Record<ProErrorCode, string>;
}>({
  en: {
    nav: "Pro",
    eyebrow: "LIFETIME · LOCAL-FIRST",
    title: "Dabang Pro",
    lead: "Everything runs locally either way. Pro is for people who repeat the same jobs.",
    price: (amount, currency) => `${currency} ${amount}`,
    lifetime: "one-time · lifetime",
    perks: [
      "Unlimited named presets & JSON export/import in supported tools",
      "Unlimited saved local Recipes & portable pack sync across machines",
      "Watch Folder & Cron local automations with idempotent ledger",
      "Offline ES256 license on up to 3 devices — zero account required",
    ],
    freeNote:
      "Free keeps every tool and one preset per tool — nothing is size-limited.",
    buy: "Buy Pro",
    pdfProBadge: "AGENT KIT · EARLY BIRD",
    pdfProTitle: "Dabang PDF Pro",
    pdfProLead:
      "Deterministic local PDF execution kit for Claude Code, Codex, Cursor, and MCP workflows — zero cloud uploads.",
    pdfProLifetime: "one-time · early bird",
    pdfProPerks: [
      "pdf.redact — PII auto-redaction (email, phone, ID, card, SSN) + zero-leak audit JSON",
      "pdf.extract-tables — Coordinate-clustered structured JSON/CSV table extraction",
      "pdf.diff — Two-version PDF line/page/metadata diff JSON for agents",
      "pdf.organize, pdf.watermark, pdf.page-numbers, pdf.compress & smart pdf.ocr",
      "Offline ES256 v2 license on up to 3 devices — installs via `dabang kit install`",
    ],
    pdfProBuy: "Buy PDF Pro",
    bundleBadge: "FULL SUITE · LIFETIME",
    bundleTitle: "Dabang Pro (Full Bundle)",
    entitlementsRow: "Unlocked kits",
    haveKey: "Already bought? Enter your license key",
    keyLabel: "License key",
    keyPlaceholder: "XXXX-XXXX-XXXX-XXXX",
    activate: "Activate",
    activeTitle: "Pro is active on this device",
    keyRow: "Key",
    deviceRow: "This device",
    deviceLimit: (limit) =>
      `A key works on up to ${limit} devices. Deactivate a device to free a slot.`,
    revalidate: "Check license",
    deactivate: "Deactivate this device",
    confirmDeactivate: "Deactivate Pro on this device? Your presets stay.",
    localRuntimeTitle: "Use Pro in Local Runtime & CLI",
    localRuntimeHint:
      "Copy your offline ES256 token and paste it on Local Runtime's /pro or /automations page, or run the CLI import command. Offline verification does not consume an extra device slot.",
    copyToken: "Copy offline token",
    copyCliCmd: "Copy CLI import command",
    copyKitInstallCmd: "Copy PDF Pro install command",
    copied: "Copied ✓",
    localAuthTitle: "Connect to Local Runtime",
    localAuthHint:
      "Open Studio via the http://127.0.0.1:4173/?token=... URL printed by `dabang serve`, or paste the Session Token below to read your local ~/.dabang/license.json status.",
    localAuthPlaceholder: "Paste Session Token from `dabang serve`…",
    localAuthConnect: "Connect",
    localOfflineActivateTitle: "Already bought? Import offline ES256 token",
    localOfflineActivateHint:
      'Copy the offline ES256 token from app.dabang.dev/pro and paste it below, or run `npx dabang license import --token "..."`. Pure offline verification — uses 0 extra device slots.',
    localOfflineTokenLabel: "Offline ES256 token",
    localOfflineTokenPlaceholder: "eyJhbGciOiJFUzI1NiIs…",
    localOfflineActivateBtn: "Activate Local Pro",
    localOpenWebPro: "Buy or copy offline token on app.dabang.dev/pro →",
    localActiveNote:
      "Verified offline from ~/.dabang/license.json and shared across CLI, MCP, and every browser tab connected to this Local Runtime.",
    localRefresh: "Refresh status",
    localClear: "Clear local token",
    localConfirmClear:
      "Remove the offline license from ~/.dabang/license.json? This only clears the local file and does not release your online device slot on app.dabang.dev.",
    unavailable: "Pro isn't enabled in this build.",
    unverified:
      "Your saved license couldn't be verified. Please enter your license key again.",
    successTitle: "Thanks — Pro is active",
    successBody:
      "Your presets are now unlimited. The license key was also emailed to you for other devices.",
    claiming: "Activating your license…",
    backToTools: "Back to tools",
    claimFailedHint:
      "Your license key was also sent to your email — you can activate it on the Pro page.",
    missingCheckout:
      "This page is opened by the checkout. If you already paid, activate with the key from your email.",
    errors: {
      invalid_request: "Something in the request was off. Please try again.",
      invalid_key: "That license key wasn't recognised.",
      activation_limit_reached:
        "This key is already active on 3 devices. Deactivate one of them first.",
      license_inactive: "This license is no longer active.",
      wrong_product: "That key is for a different product.",
      checkout_not_completed: "The payment hasn't completed yet.",
      no_license_on_checkout: "The license isn't ready yet.",
      invalid_token: "Your saved license is invalid. Please activate again.",
      rate_limited: "Too many attempts. Please wait a minute.",
      upstream_unavailable:
        "Couldn't reach the license server. Check your connection and try again.",
      server_misconfigured:
        "The license server isn't configured. Please contact support.",
      not_found: "Not found.",
    },
  },
  zh: {
    nav: "Pro",
    eyebrow: "一次购买 · 本地优先",
    title: "Dabang Pro",
    lead: "无论是否付费，所有处理都在本地完成。Pro 为经常重复同类工作的人准备。",
    price: (amount, currency) => `${currency} ${amount}`,
    lifetime: "一次付费 · 永久使用",
    perks: [
      "所有支持的工具无限命名预设 + JSON 导入 / 导出",
      "无限保存本地 Recipe 编排库 + 便携同步包跨设备迁移",
      "Watch Folder 文件夹自动监听 + Cron 定时增量自动化",
      "ES256 离线签名凭证，免账号断网可用，最多 3 台设备",
    ],
    freeNote: "免费版保留全部工具，每个工具 1 个预设，不限制文件大小。",
    buy: "购买 Pro 全家桶",
    pdfProBadge: "AGENT 专业套件 · 早鸟价",
    pdfProTitle: "Dabang PDF Pro",
    pdfProLead:
      "面向 Claude Code / Codex / Cursor 与 MCP 的本地确定性 PDF 执行套件——零云端上传，零脚本调试。",
    pdfProLifetime: "一次买断 · 早鸟测试价",
    pdfProPerks: [
      "pdf.redact — 中英文 PII 敏感信息自动遮盖 + 零原文泄露审计报告",
      "pdf.extract-tables — 基于文本坐标聚类的结构化表格抽取（JSON / CSV）",
      "pdf.diff — 双版本合同/文档逐页行级差异与元数据变更 JSON",
      "pdf.organize、pdf.watermark、pdf.page-numbers、pdf.compress 与智能 pdf.ocr",
      "ES256 v2 离线授权（最多 3 台设备），通过 `dabang kit install` 离线安装使用",
    ],
    pdfProBuy: "购买 PDF Pro",
    bundleBadge: "全家桶 · 永久买断",
    bundleTitle: "Dabang Pro（全家桶）",
    entitlementsRow: "已解锁套件",
    haveKey: "已购买？输入 license key",
    keyLabel: "License key",
    keyPlaceholder: "XXXX-XXXX-XXXX-XXXX",
    activate: "激活",
    activeTitle: "本设备已激活 Pro",
    keyRow: "Key",
    deviceRow: "本设备",
    deviceLimit: (limit) =>
      `每个 key 最多用于 ${limit} 台设备，停用一台即可释放名额。`,
    revalidate: "重新校验",
    deactivate: "在此设备停用",
    confirmDeactivate: "确定在此设备停用 Pro？已保存的预设会保留。",
    localRuntimeTitle: "在本机 Local Runtime / CLI 中使用 Pro",
    localRuntimeHint:
      "复制离线 ES256 凭证后，粘贴到本机 Runtime 的「Pro」或「自动化」页面，或直接在终端运行 CLI 导入命令即可离线激活（不额外消耗设备名额）。",
    copyToken: "复制离线凭证",
    copyCliCmd: "复制 CLI 导入命令",
    copyKitInstallCmd: "复制 PDF Pro 安装命令",
    copied: "已复制 ✓",
    localAuthTitle: "需要连接本机 Local Runtime",
    localAuthHint:
      "请通过 `dabang serve` 输出的带 `?token=...` 链接打开，或在下方粘贴终端输出的 Session Token 以读取本机 `~/.dabang/license.json` 授权状态。",
    localAuthPlaceholder: "粘贴终端输出的 Session Token…",
    localAuthConnect: "连接",
    localOfflineActivateTitle: "已购买？导入离线 ES256 凭证",
    localOfflineActivateHint:
      '在 app.dabang.dev/pro 复制离线 ES256 凭证后粘贴到下方，或在终端运行 `npx dabang license import --token "..."`。纯离线验签，不会额外消耗设备名额。',
    localOfflineTokenLabel: "离线 ES256 凭证",
    localOfflineTokenPlaceholder: "eyJhbGciOiJFUzI1NiIs…",
    localOfflineActivateBtn: "离线激活本机 Pro",
    localOpenWebPro: "前往 app.dabang.dev/pro 购买或复制离线凭证 →",
    localActiveNote:
      "已从本机 `~/.dabang/license.json` 离线验签加载。本机 CLI、MCP 以及所有连接此 Local Runtime 的浏览器标签页共享同一份授权。",
    localRefresh: "刷新状态",
    localClear: "清除本机凭证",
    localConfirmClear:
      "确定移除本机 `~/.dabang/license.json` 离线凭证？此操作仅清除本地文件，不会停用官网已占用的设备名额。",
    unavailable: "此构建未启用 Pro。",
    unverified: "本地保存的授权无法验证，请重新输入 license key。",
    successTitle: "感谢购买，Pro 已激活",
    successBody:
      "预设已不限数量。license key 也已发到你的邮箱，可用于其他设备。",
    claiming: "正在激活授权…",
    backToTools: "返回工具",
    claimFailedHint:
      "license key 也已发送到你的邮箱，可以在 Pro 页面手动激活。",
    missingCheckout: "此页面由结账流程打开。如已付款，请用邮件中的 key 激活。",
    errors: {
      invalid_request: "请求有误，请重试。",
      invalid_key: "无法识别这个 license key。",
      activation_limit_reached:
        "此 key 已在 3 台设备上激活，请先停用其中一台。",
      license_inactive: "此授权已失效。",
      wrong_product: "这个 key 属于其他产品。",
      checkout_not_completed: "付款尚未完成。",
      no_license_on_checkout: "授权尚未生成。",
      invalid_token: "本地授权无效，请重新激活。",
      rate_limited: "尝试次数过多，请稍等一分钟。",
      upstream_unavailable: "无法连接授权服务器，请检查网络后重试。",
      server_misconfigured: "授权服务器未配置，请联系支持。",
      not_found: "未找到。",
    },
  },
});
