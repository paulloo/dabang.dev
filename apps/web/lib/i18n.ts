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
    followX: string;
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
    follow: string;
    playgroundTitle: string;
    playgroundSub: string;
    chooseTool: string;
    tabs: { image: string; video: string; workflow: string };
    networkOff: string;
    input: string;
    ready: string;
    smaller: (pct: number) => string;
    processingLocally: string;
    encodingLocally: string;
    workflowLocally: string;
    openImage: string;
    openVideo: string;
    openWorkflow: string;
    workflowInputLabel: string;
    workflowInputTitle: string;
    workflowInputMeta: string;
    workflowLabel: string;
    workflowSteps: string;
    workflowOutputMeta: string;
    zeroUploaded: string;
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
    titleSuffix: "Dabang Local · Indie Software Studio",
    description:
      "Dabang Local — private, composable tools that run where your files are. Browser-native file workflows with zero uploads, built by Dabang.dev.",
  },
  nav: {
    work: "Work",
    approach: "Focus",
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
    followX: "Follow on X",
    privacy: "Privacy",
    terms: "Terms",
    location: "Wujiang, Suzhou · remote-friendly",
    builtWith: "built local-first · Astro · Cloudflare",
  },
  hero: {
    eyebrow: "Dabang Local",
    title: "Private, composable tools that run where your files are.",
    summary:
      "Run image tools and multi-step file workflows right in your browser. Zero uploads, offline-ready, and no account required.",
    explore: "Open Dabang Local",
    startProject: "Start a project",
    follow: "Follow the build",
    playgroundTitle: "Dabang Local",
    playgroundSub: "Preview a capability, then open the workspace",
    chooseTool: "Choose a local capability",
    tabs: { image: "Image", video: "Video", workflow: "Workflow" },
    networkOff: "Network off",
    input: "Input",
    ready: "Ready",
    smaller: (pct) => `${pct}% smaller`,
    processingLocally: "Processing locally",
    encodingLocally: "Encoding locally",
    workflowLocally: "Running workflow locally",
    openImage: "Open Image Optimize",
    openVideo: "Open Video Compress",
    openWorkflow: "Open Workflow",
    workflowInputLabel: "Batch input",
    workflowInputTitle: "12 product photos",
    workflowInputMeta: "38.4 MB · JPG / PNG",
    workflowLabel: "Local pipeline",
    workflowSteps: "Resize → WebP → Strip EXIF → ZIP",
    workflowOutputMeta: "catalog-ready.zip · 7.8 MB",
    zeroUploaded: "0 bytes uploaded",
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
    label: "Focus",
    title: "What I'm building",
    lede: "Local-first tools, composable workflows, and focused products shipped end to end—from the runtime to the pixels.",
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
    bio: "Independent software studio building Dabang Local—browser-native, local-first tools and composable file workflows.",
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
    titleSuffix: "Dabang Local · 独立软件工作室",
    description:
      "Dabang Local —— 在本地运行的安全、可组合文件工作空间。浏览器原生处理文件与工作流，零上传，由 Dabang.dev 独立打造。",
  },
  nav: {
    work: "作品",
    approach: "方向",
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
    followX: "在 X 上关注",
    privacy: "隐私政策",
    terms: "服务条款",
    location: "苏州吴江 · 支持远程合作",
    builtWith: "本地优先构建 · Astro · Cloudflare",
  },
  hero: {
    eyebrow: "Dabang Local",
    title: "在本地运行的安全、可组合文件工作空间。",
    summary:
      "直接在浏览器中处理图片并运行多步文件工作流。零上传、支持离线、无需注册账号。",
    explore: "打开 Dabang Local",
    startProject: "开始合作",
    follow: "关注开发过程",
    playgroundTitle: "Dabang Local",
    playgroundSub: "先预览能力，再打开工作空间",
    chooseTool: "选择本地能力",
    tabs: { image: "图片", video: "视频", workflow: "工作流" },
    networkOff: "已断网",
    input: "输入",
    ready: "完成",
    smaller: (pct) => `体积减小 ${pct}%`,
    processingLocally: "正在本地处理",
    encodingLocally: "正在本地编码",
    workflowLocally: "正在本地运行工作流",
    openImage: "打开图片优化",
    openVideo: "打开视频压缩",
    openWorkflow: "打开工作流",
    workflowInputLabel: "批量输入",
    workflowInputTitle: "12 张商品原图",
    workflowInputMeta: "38.4 MB · JPG / PNG",
    workflowLabel: "本地工作流",
    workflowSteps: "Resize → WebP → Strip EXIF → ZIP",
    workflowOutputMeta: "catalog-ready.zip · 7.8 MB",
    zeroUploaded: "0 字节上传",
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
    label: "方向",
    title: "我在做什么",
    lede: "本地优先工具、可组合工作流与小而精的产品，从底层运行时到界面像素端到端交付。",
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
    bio: "独立软件工作室，专注打造 Dabang Local —— 浏览器原生、本地优先的文件工具与可组合工作流。",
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
