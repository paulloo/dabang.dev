/**
 * @file Marketing-site locales. English lives at `/`, Chinese under `/zh/`;
 * each locale is a statically built page so both are crawlable and linkable.
 */

export const LOCALES = ["en", "zh"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";

export const HTML_LANG: Readonly<Record<Locale, string>> = {
  en: "en",
  zh: "zh-CN",
};

export const OG_LOCALE: Readonly<Record<Locale, string>> = {
  en: "en_US",
  zh: "zh_CN",
};

/** Route params for `[...lang]` pages: `undefined` renders the unprefixed English page. */
export function localeStaticPaths(): {
  params: { lang: string | undefined };
}[] {
  return LOCALES.map((locale) => ({
    params: { lang: locale === DEFAULT_LOCALE ? undefined : locale },
  }));
}

export function parseLocale(param: string | undefined): Locale {
  return param === "zh" ? "zh" : DEFAULT_LOCALE;
}

/** Prefix an absolute site path with the locale segment, e.g. `/` → `/zh/`. */
export function localizePath(path: string, locale: Locale): string {
  if (locale === DEFAULT_LOCALE) return path;
  return path === "/" ? `/${locale}/` : `/${locale}${path}`;
}

interface Dictionary {
  meta: { titleSuffix: string; description: string };
  nav: {
    work: string;
    approach: string;
    about: string;
    contact: string;
    cta: string;
    menu: string;
    primary: string;
    primaryMobile: string;
    home: (company: string) => string;
    skip: string;
    switchLabel: string;
    switchTo: string;
  };
  footer: {
    site: string;
    contact: string;
    buildNotes: string;
    privacy: string;
    terms: string;
    location: string;
    builtWith: string;
  };
  hero: {
    eyebrow: string;
    /** Used when the CMS has no copy, and always for non-English locales (CMS content is English-only). */
    title: string;
    summary: string;
    explore: string;
    startProject: string;
    playgroundTitle: string;
    playgroundSub: string;
    chooseTool: string;
    tabs: { image: string; video: string; ai: string };
    networkOff: string;
    input: string;
    ready: string;
    smaller: (pct: number) => string;
    processingLocally: string;
    encodingLocally: string;
    aiLocally: string;
    openImage: string;
    openVideo: string;
    openAi: string;
    you: string;
    prompt: string;
    localAi: string;
    onDevice: string;
    answer: string;
    footerReady: string;
    footerFiles: string;
    independent: string;
    browserNative: string;
  };
  tagline: { label: string; text: string };
  approach: { label: string; title: string; lede: string };
  work: {
    label: string;
    title: string;
    lede: string;
    emptyLead: string;
    emptyCta: string;
    status: Record<string, string>;
  };
  about: {
    label: string;
    title: string;
    /** Replaces the CMS founder bio for non-English locales. */
    bio: string;
    based: string;
    basedBody: string;
    workingWith: string;
    workingWithBody: string;
  };
  contact: { label: string; title: string; lede: string };
  subscribe: {
    label: string;
    title: string;
    lede: string;
    count: (formatted: string) => string;
    emailLabel: string;
    button: string;
    submitting: string;
    exists: string;
    error: string;
    success: string;
  };
}

const en: Dictionary = {
  meta: {
    titleSuffix: "Independent Product Studio",
    description:
      "A one-person studio that builds fast, private, browser-native tools and products. Files stay on your device — no servers, no uploads.",
  },
  nav: {
    work: "Work",
    approach: "Approach",
    about: "About",
    contact: "Contact",
    cta: "Start a project",
    menu: "Menu",
    primary: "Primary",
    primaryMobile: "Primary mobile",
    home: (company) => `${company} home`,
    skip: "Skip to content",
    switchLabel: "中文",
    switchTo: "切换到中文",
  },
  footer: {
    site: "Site",
    contact: "Contact",
    buildNotes: "Build notes",
    privacy: "Privacy",
    terms: "Terms",
    location: "Wujiang, Suzhou · remote-friendly",
    builtWith: "built local-first · Astro · Cloudflare",
  },
  hero: {
    eyebrow: "Independent product studio",
    title: "I build fast, private tools for the web.",
    summary:
      "A one-person studio shipping browser-native products that run where your files are.",
    explore: "Explore the tools",
    startProject: "Start a project",
    playgroundTitle: "Local Playground",
    playgroundSub: "Try the idea, then open the real tool",
    chooseTool: "Choose a local tool",
    tabs: { image: "Image", video: "Video", ai: "Local AI" },
    networkOff: "Network off",
    input: "Input",
    ready: "Ready",
    smaller: (pct) => `${pct}% smaller`,
    processingLocally: "Processing locally",
    encodingLocally: "Encoding locally",
    aiLocally: "Running AI locally",
    openImage: "Open Image Optimize",
    openVideo: "Open Video Compress",
    openAi: "Open Local AI",
    you: "You",
    prompt: "Turn this rough idea into a clear product brief.",
    localAi: "Local AI",
    onDevice: "On-device",
    answer:
      "A focused tool that solves one job quickly, privately, and without an account.",
    footerReady: "Ready",
    footerFiles: "Files never leave this device",
    independent: "Independent",
    browserNative: "Browser-native",
  },
  tagline: {
    label: "How it works",
    text: "Your files never leave your device. Every tool here runs in the browser tab you already have open, so there is nothing to upload and no server to trust.",
  },
  approach: {
    label: "Approach",
    title: "What I can build for you",
    lede: "Small, sharp scopes shipped end to end — from the data model to the pixels — with a bias toward tools that are fast, private, and genuinely useful.",
  },
  work: {
    label: "Selected work",
    title: "Things I've actually shipped",
    lede: "Each of these runs in production. The proof is that you can open them.",
    emptyLead: "The first case studies are being written up. In the meantime,",
    emptyCta: "tell me what you're building",
    status: { active: "shipping", concept: "in progress", paused: "paused" },
  },
  about: {
    label: "About",
    title: "One person, whole stack",
    bio: "Independent developer exploring AI products, SaaS tools, and ecommerce.",
    based: "Based",
    basedBody: "Wujiang, Suzhou — building for a global audience.",
    workingWith: "Working with",
    workingWithBody:
      "Founders and teams who need something built well, and quickly.",
  },
  contact: {
    label: "Contact",
    title: "Have something to build?",
    lede: "Tell me the problem in a couple of sentences. If it's a fit, you'll hear back within a day or two.",
  },
  subscribe: {
    label: "Build notes",
    title: "The systems behind a one-person studio",
    lede: "An occasional email on what I'm shipping and what I learned doing it. No noise.",
    count: (formatted) => `${formatted} people already reading.`,
    emailLabel: "Email address",
    button: "Subscribe",
    submitting: "Submitting…",
    exists: "You're already on the list.",
    error: "Couldn't subscribe just now — try again shortly.",
    success: "You're in. Talk soon.",
  },
};

const zh: Dictionary = {
  meta: {
    titleSuffix: "独立产品工作室",
    description:
      "一人工作室，打造快速、私密、在浏览器里原生运行的工具与产品。文件留在你的设备上 —— 不经服务器，无需上传。",
  },
  nav: {
    work: "作品",
    approach: "服务",
    about: "关于",
    contact: "联系",
    cta: "开始合作",
    menu: "菜单",
    primary: "主导航",
    primaryMobile: "移动端主导航",
    home: (company) => `${company} 首页`,
    skip: "跳到正文",
    switchLabel: "EN",
    switchTo: "Switch to English",
  },
  footer: {
    site: "站点",
    contact: "联系",
    buildNotes: "开发笔记",
    privacy: "隐私政策",
    terms: "服务条款",
    location: "苏州吴江 · 支持远程合作",
    builtWith: "本地优先构建 · Astro · Cloudflare",
  },
  hero: {
    eyebrow: "独立产品工作室",
    title: "我为 Web 打造快速、私密的工具。",
    summary:
      "一人工作室，交付在浏览器里原生运行的产品 —— 文件在哪里，工具就在哪里运行。",
    explore: "体验工具",
    startProject: "开始合作",
    playgroundTitle: "本地演示台",
    playgroundSub: "先体验思路，再打开真正的工具",
    chooseTool: "选择一个本地工具",
    tabs: { image: "图片", video: "视频", ai: "本地 AI" },
    networkOff: "已断网",
    input: "输入",
    ready: "完成",
    smaller: (pct) => `体积减小 ${pct}%`,
    processingLocally: "正在本地处理",
    encodingLocally: "正在本地编码",
    aiLocally: "正在本地运行 AI",
    openImage: "打开图片优化",
    openVideo: "打开视频压缩",
    openAi: "打开本地 AI",
    you: "你",
    prompt: "把这个粗略的想法整理成一份清晰的产品简报。",
    localAi: "本地 AI",
    onDevice: "本机运行",
    answer: "一个专注的工具：快速、私密地解决一件事，而且无需注册账号。",
    footerReady: "就绪",
    footerFiles: "文件从不离开这台设备",
    independent: "独立开发",
    browserNative: "浏览器原生",
  },
  tagline: {
    label: "工作方式",
    text: "你的文件从不离开设备。这里的每个工具都在你已经打开的浏览器标签页里运行，不需要上传，也不必信任任何服务器。",
  },
  approach: {
    label: "服务",
    title: "我能为你打造什么",
    lede: "小而精的范围，端到端交付 —— 从数据模型到像素细节 —— 偏爱快速、私密、真正有用的工具。",
  },
  work: {
    label: "精选作品",
    title: "真正上线的东西",
    lede: "每一个都在生产环境运行。最好的证明，就是你能直接打开它们。",
    emptyLead: "第一批案例正在整理中。在此之前，",
    emptyCta: "说说你正在做什么",
    status: { active: "已上线", concept: "开发中", paused: "已暂停" },
  },
  about: {
    label: "关于",
    title: "一个人，全栈",
    bio: "独立开发者，探索 AI 产品、SaaS 工具与电商。",
    based: "所在地",
    basedBody: "苏州吴江 —— 面向全球用户开发。",
    workingWith: "合作对象",
    workingWithBody: "需要把东西做好、又要做得快的创始人和团队。",
  },
  contact: {
    label: "联系",
    title: "有想做的东西？",
    lede: "用几句话告诉我你的问题。如果合适，一两天内就会收到回复。",
  },
  subscribe: {
    label: "开发笔记",
    title: "一人工作室背后的系统",
    lede: "不定期的邮件，分享我在做什么、学到了什么。没有噪音。",
    count: (formatted) => `已有 ${formatted} 人在读。`,
    emailLabel: "邮箱地址",
    button: "订阅",
    submitting: "提交中…",
    exists: "你已经在订阅列表里了。",
    error: "暂时无法订阅 —— 请稍后再试。",
    success: "订阅成功，回头见。",
  },
};

const dictionaries: Readonly<Record<Locale, Dictionary>> = { en, zh };

export function getDictionary(locale: Locale): Dictionary {
  return dictionaries[locale];
}
