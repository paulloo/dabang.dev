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
    updated: "Last updated 3 November 2026",
    back: "Back to home",
    sections: [
      {
        heading: "Your files",
        body: [
          "Image, video, PDF and AI tools in Dabang Local Studio run in your browser using WebAssembly and WebGPU. Your files are not uploaded to our servers, and we cannot see them.",
          "Local AI models are downloaded to your browser cache the first time you use them. That download is the only network request those tools make.",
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
    updated: "最后更新于 2026 年 11 月 3 日",
    back: "返回首页",
    sections: [
      {
        heading: "你的文件",
        body: [
          "Dabang Local Studio 中的图片、视频、PDF 和 AI 工具通过 WebAssembly 与 WebGPU 在浏览器内运行。你的文件不会上传到我们的服务器，我们也无法看到它们。",
          "本地 AI 模型会在首次使用时下载到浏览器缓存，这是这些工具唯一的网络请求。",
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
