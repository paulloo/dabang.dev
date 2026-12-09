import type { Locale } from "@/lib/i18n";

export interface LegalDocument {
  title: string;
  summary: string;
  updated: string;
  back: string;
  sections: readonly { heading: string; body: readonly string[] }[];
}

type LegalKind = "privacy" | "terms";

const privacy: Record<Locale, LegalDocument> = {
  en: {
    title: "Privacy policy",
    summary:
      "The tools on dabang.dev work on files inside your browser. This page explains the little data the site itself does handle.",
    updated: "Last updated 9 December 2026",
    back: "Back to home",
    sections: [
      {
        heading: "Your files",
        body: [
          "Image, video, PDF and AI tools in Dabang Local Studio run in your browser using WebAssembly and WebGPU. Your files are not uploaded to our servers, and we cannot see them.",
          "Local AI models are downloaded to your browser cache the first time you use them. That download is the only network request those tools make for processing.",
        ],
      },
      {
        heading: "Analytics and operational logs",
        body: [
          "The marketing site (dabang.dev) uses cookieless Cloudflare Web Analytics to measure aggregate page traffic.",
          "Dabang Local Studio (app.dabang.dev) collects lightweight, privacy-first usage statistics (tool ID, coarse file-size bucket, processing duration, coarse error category, and browser capability flags) so we know which tools are working and where errors happen. We never collect filenames, file contents, EXIF metadata, AI chat text, exact file sizes, exact resolutions, full referrer URLs, or IP addresses.",
          "To measure weekly return usage without cookies or cross-site tracking, Studio stores a random anonymous identifier (dabang.analytics.aid) in your browser's localStorage and sends events only to our own domain (/e). You can turn statistics off at any time using the Stats toggle in the Studio header — doing so immediately deletes the identifier and stops all telemetry requests. If your browser sends Do Not Track (DNT) or Global Privacy Control (GPC), statistics are disabled by default. Raw Analytics Engine events expire after 3 months; aggregated visitor records are retained for at most 400 days.",
          "Our Cloudflare Workers also record structured operational and sanitized client error logs (pathname only, with query strings, filenames, and personal data redacted, and no IP addresses stored) to diagnose production outages.",
        ],
      },
      {
        heading: "Email subscriptions",
        body: [
          "If you subscribe to build notes, we store your email address to send you occasional updates. We do not sell it or share it for advertising.",
          "To be removed, email hello@dabang.dev and we will delete your address.",
        ],
      },
      {
        heading: "Payments and licenses",
        body: [
          "Pro licenses are sold through a third party payment provider. The provider handles your payment details; we receive only what is needed to issue and verify a license.",
        ],
      },
      {
        heading: "Contact",
        body: ["Questions about privacy can go to hello@dabang.dev."],
      },
    ],
  },
  zh: {
    title: "隐私政策",
    summary:
      "dabang.dev 上的工具在你的浏览器内处理文件。本页说明网站本身会处理的少量数据。",
    updated: "最后更新于 2026 年 12 月 9 日",
    back: "返回首页",
    sections: [
      {
        heading: "你的文件",
        body: [
          "Dabang Local Studio 中的图片、视频、PDF 和 AI 工具通过 WebAssembly 与 WebGPU 在浏览器内运行。你的文件不会上传到我们的服务器，我们也无法看到它们。",
          "本地 AI 模型会在首次使用时下载到浏览器缓存，这是这些工具处理文件时唯一的网络请求。",
        ],
      },
      {
        heading: "使用统计与运行日志",
        body: [
          "官网（dabang.dev）使用无 Cookie 的 Cloudflare Web Analytics 统计整体页面访问量。",
          "Dabang Local Studio（app.dabang.dev）采用隐私优先的轻量产品统计，仅采集工具标识、文件大小区间分桶、处理耗时、枚举错误类别及浏览器能力位，用于发现故障工具。我们绝不采集文件名、文件内容、EXIF 信息、AI 对话内容、精确文件字节数、精确分辨率、完整来源 URL 或 IP 地址。",
          "为在不依赖 Cookie 与跨站追踪的前提下衡量留存，Studio 会在浏览器 localStorage 中保存一个随机匿名标识（dabang.analytics.aid），且仅向自有域名（/e）上报。你可以随时点击 Studio 顶部栏的「统计」开关一键关闭——关闭后会立即清除该标识并完全停止发送请求。如果浏览器开启了 Do Not Track（DNT）或 Global Privacy Control（GPC），统计会默认关闭。原始事件在 Cloudflare Analytics Engine 中保留 3 个月，汇总访客记录最长保留 400 天。",
          "服务端 Cloudflare Workers 会记录结构化运行日志与经脱敏处理的客户端异常日志（仅记录路径，剥离查询参数、文件名及个人敏感信息，不落库 IP），仅用于线上故障排查。",
        ],
      },
      {
        heading: "邮件订阅",
        body: [
          "如果你订阅开发笔记，我们会保存你的邮箱地址，用于不定期发送更新。我们不会出售该地址，也不会将其用于广告。",
          "如需退订，请发邮件至 hello@dabang.dev，我们会删除你的地址。",
        ],
      },
      {
        heading: "支付与授权",
        body: [
          "Pro 授权通过第三方支付服务商销售。支付信息由服务商处理，我们只接收签发和验证授权所需的信息。",
        ],
      },
      {
        heading: "联系我们",
        body: ["有关隐私的问题请发送至 hello@dabang.dev。"],
      },
    ],
  },
};

const terms: Record<Locale, LegalDocument> = {
  en: {
    title: "Terms of service",
    summary: "Plain terms for using dabang.dev and the tools published on it.",
    updated: "Last updated 3 November 2026",
    back: "Back to home",
    sections: [
      {
        heading: "Using the tools",
        body: [
          "The tools are provided as they are. They run on your device, so results depend on your browser, hardware and files. Keep a copy of anything important before you process it.",
        ],
      },
      {
        heading: "Your content",
        body: [
          "You keep all rights to your files. Because processing happens locally, we do not receive, store or review them.",
        ],
      },
      {
        heading: "Pro licenses",
        body: [
          "A Pro license unlocks paid features on the device where it is activated. Refund requests can be sent to hello@dabang.dev and are handled case by case.",
        ],
      },
      {
        heading: "Changes",
        body: [
          "We may update these terms as the products change. The date at the top shows the latest revision.",
        ],
      },
    ],
  },
  zh: {
    title: "服务条款",
    summary: "使用 dabang.dev 及其发布的工具时适用的简明条款。",
    updated: "最后更新于 2026 年 11 月 3 日",
    back: "返回首页",
    sections: [
      {
        heading: "使用工具",
        body: [
          "工具按现状提供。它们在你的设备上运行，结果取决于浏览器、硬件和文件本身。处理重要文件前请先保留一份副本。",
        ],
      },
      {
        heading: "你的内容",
        body: [
          "你保留文件的全部权利。由于处理在本地完成，我们不会接收、存储或审查这些文件。",
        ],
      },
      {
        heading: "Pro 授权",
        body: [
          "Pro 授权会在激活它的设备上解锁付费功能。退款请求可发送至 hello@dabang.dev，我们会逐案处理。",
        ],
      },
      {
        heading: "条款变更",
        body: ["随着产品变化，我们可能更新这些条款。页面顶部的日期表示最近一次修订。"],
      },
    ],
  },
};

export function getLegalDocument(kind: LegalKind, locale: Locale): LegalDocument {
  return (kind === "privacy" ? privacy : terms)[locale];
}
