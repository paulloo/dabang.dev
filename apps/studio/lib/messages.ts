import { defineMessages } from "@repo/i18n";
import type { PluginManifest } from "@repo/plugin-sdk";
import type { ToolCategory, ToolTag } from "./tool-catalog";

type Network = PluginManifest["network"];
type NetworkKey = "local" | "download" | "optional" | "network";

export function networkKey(network: Network): NetworkKey {
  if (network === false) return "local";
  if (network === "model-download-only") return "download";
  if (network === "optional-model-download") return "optional";
  return "network";
}

export const catalogMessages = defineMessages<{
  categories: Record<ToolCategory, string>;
  tags: Record<ToolTag, string>;
  badges: Record<NetworkKey, string>;
  network: Record<NetworkKey, string>;
}>({
  en: {
    categories: {
      Images: "Images",
      Video: "Video",
      Audio: "Audio",
      Documents: "Documents",
      Data: "Data",
      AI: "Labs (Experimental)",
      Other: "Other",
    },
    tags: {
      Batch: "Batch",
      "Local-only": "Local-only",
      "One-time download": "One-time download",
      "Optional model": "Optional model",
      Offline: "Offline",
    },
    badges: {
      local: "Local only",
      download: "One-time download",
      optional: "Local first",
      network: "Network opt-in",
    },
    network: {
      local: "No network access — files never leave this device.",
      download: "One-time model download, then fully on-device.",
      optional:
        "Local-first — optional one-time model download only if you use it.",
      network: "Requires network access.",
    },
  },
  zh: {
    categories: {
      Images: "图片",
      Video: "视频",
      Audio: "音频",
      Documents: "文档",
      Data: "数据",
      AI: "实验功能 (Labs)",
      Other: "其他",
    },
    tags: {
      Batch: "批量",
      "Local-only": "纯本地",
      "One-time download": "一次性下载",
      "Optional model": "可选模型",
      Offline: "离线可用",
    },
    badges: {
      local: "纯本地",
      download: "一次性下载",
      optional: "本地优先",
      network: "需联网",
    },
    network: {
      local: "不联网——文件永远不会离开这台设备。",
      download: "首次使用下载一次模型，之后完全在本机运行。",
      optional: "本地优先——只有用到可选功能时才一次性下载模型。",
      network: "需要网络连接。",
    },
  },
});

export const shellMessages = defineMessages({
  en: {
    skipLink: "Skip to main content",
    homeLabel: "Dabang Local home",
    toolNav: "Local tools",
    image: "Image",
    video: "Video",
    workflows: "Workflows",
    recipes: "Recipes",
    automations: "Automations",
    engines: "Engines",
    ai: "Local AI",
    trust: "Local processing",
    trustLocalRuntime: "Local Runtime connected",
    language: "Language",
  },
  zh: {
    skipLink: "跳到主要内容",
    homeLabel: "Dabang Local 首页",
    toolNav: "本地工具",
    image: "图片",
    video: "视频",
    workflows: "工作流",
    recipes: "Recipe 库",
    automations: "自动化",
    engines: "本地引擎",
    ai: "本地 AI",
    trust: "本地处理",
    trustLocalRuntime: "Local Runtime 已连接",
    language: "语言",
  },
});

export const homeMessages = defineMessages({
  en: {
    kicker: "Local workspace",
    titleLines: ["Your files.", "Your tools.", "On your device."],
    lede: "A private, composable workspace that runs where your files are. Images, video and AI all run in your browser — no upload, no account, just open and go.",
    runtimeLabel: "Local runtime",
    runtimeReady: "Workspace ready",
    runtimeBadge: "ON DEVICE",
    runtimeFacts: [
      ["Files", "Stay here"],
      ["Account", "Not needed"],
      ["Runtime", "Browser native"],
    ],
    toolsKicker: "Tools",
    toolsTitle: "Pick a capability",
    toolsCount: (n: number) => `${n} tool${n === 1 ? "" : "s"} · ready now`,
    searchPlaceholder: "Search tools — try “webp”, “video”, “exif”",
    searchLabel: "Search tools",
    filterLabel: "Filter by category",
    all: "All",
    noMatch: (query: string) => `No tools match “${query}”.`,
    clearSearch: "Clear search",
    nextLabel: "Workflows and templates",
    coming: "Coming soon",
    workflowsTitle: "Workflows",
    workflowsBody:
      "Chain tools into one repeatable flow — import → resize → convert → clean → export — and run it in a single pass.",
    flowSteps: ["Import", "Resize", "WebP", "Clean EXIF", "ZIP"],
    templatesTitle: "Templates",
    templatesBody:
      "One-click presets tuned for real scenarios, so the right settings are already chosen for you.",
    pdfKnowledgeBase: "PDF knowledge base",
    stripLabel: "Why local-first",
    strip: [
      ["No upload", "Files are processed on this device."],
      ["Transparent", "Progress, settings and output stay visible."],
      ["Instant", "No account, no cloud project to create."],
    ],
    footerBrand: "DABANG LOCAL · WORKSPACE",
    models: "Downloaded models",
    buildPlugin: "Build a plugin",
    open: "Open",
  },
  zh: {
    kicker: "本地工作台",
    titleLines: ["你的文件，", "你的工具，", "都在你的设备上。"],
    lede: "一个私密、可组合的工作台，就在文件所在的地方运行。图片、视频、AI 都在浏览器里完成 — 无需上传，无需账号，打开即用。",
    runtimeLabel: "本地运行环境",
    runtimeReady: "工作台已就绪",
    runtimeBadge: "本机运行",
    runtimeFacts: [
      ["文件", "留在本机"],
      ["账号", "无需注册"],
      ["运行时", "浏览器原生"],
    ],
    toolsKicker: "工具",
    toolsTitle: "选择一项能力",
    toolsCount: (n: number) => `${n} 个工具 · 即刻可用`,
    searchPlaceholder: "搜索工具 — 试试“webp”“视频”“exif”",
    searchLabel: "搜索工具",
    filterLabel: "按类别筛选",
    all: "全部",
    noMatch: (query: string) => `没有匹配“${query}”的工具。`,
    clearSearch: "清除搜索",
    nextLabel: "工作流与模板",
    coming: "即将推出",
    workflowsTitle: "工作流",
    workflowsBody:
      "把多个工具串成一条可复用的流程 — 导入 → 缩放 → 转换 → 清理 → 导出 — 一次跑完。",
    flowSteps: ["导入", "缩放", "WebP", "清除 EXIF", "ZIP"],
    templatesTitle: "模板",
    templatesBody: "针对真实场景调好的一键预设，合适的参数已经替你选好。",
    pdfKnowledgeBase: "PDF 知识库",
    stripLabel: "为什么本地优先",
    strip: [
      ["无需上传", "文件就在这台设备上处理。"],
      ["全程透明", "进度、设置和输出一目了然。"],
      ["即开即用", "无需账号，也不用创建云端项目。"],
    ],
    footerBrand: "DABANG LOCAL · 工作台",
    models: "已下载的模型",
    buildPlugin: "开发插件",
    open: "打开",
  },
});

export const modelsMessages = defineMessages({
  en: {
    title: "Downloaded models",
    intro:
      "Models live only in this device's browser cache and are never uploaded. After clearing, using the related feature downloads them again.",
    loading: "Reading the local cache…",
    unavailable:
      "This browser doesn't allow reading the cache (common in private browsing), so downloaded models can't be listed.",
    empty: "No models have been downloaded on this device yet.",
    total: (size: string) => `Using ${size} in total.`,
    clear: "Clear",
    clearLabel: (label: string) => `Clear ${label}`,
    clearFailed: (label: string) =>
      `Couldn't clear ${label}. Please try again.`,
  },
  zh: {
    title: "已下载的模型",
    intro:
      "模型只存在这台设备的浏览器缓存里，从不上传。清除后再次使用相关功能会重新下载。",
    loading: "正在读取本机缓存…",
    unavailable:
      "当前浏览器不允许读取缓存（无痕模式下常见），无法列出已下载的模型。",
    empty: "本机还没有下载过任何模型。",
    total: (size: string) => `共占用 ${size}。`,
    clear: "清除",
    clearLabel: (label: string) => `清除 ${label}`,
    clearFailed: (label: string) => `清除${label}失败，请重试。`,
  },
});
