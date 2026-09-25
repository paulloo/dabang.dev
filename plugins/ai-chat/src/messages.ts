import { defineMessages } from "@repo/i18n";

export type LoadStage =
  | "empty"
  | "fetchingParams"
  | "startFetch"
  | "readingCache"
  | "loadingWasm"
  | "compilingShaders"
  | "initializing"
  | "finished";

export type ErrorKind = "webgpu" | "memory" | "network" | "unknown";

export type LoadNoteKey =
  | "checkingDevice"
  | "noWebGpu"
  | "checkingCache"
  | "cached"
  | "firstDownload"
  | "cacheUnknown"
  | "preparing"
  | "ready"
  | "failed";

export type EngineStatusKey =
  | "checking"
  | "unsupported"
  | "ready"
  | "loading"
  | "loaded"
  | "error";

export type CacheStatusKey = "checking" | "cached" | "missing" | "unknown";

export const aiChatMessages = defineMessages<{
  elapsedSeconds: (seconds: number) => string;
  elapsedMinutes: (minutes: number, seconds: number) => string;
  stages: Record<LoadStage, string>;
  errors: Record<ErrorKind, string>;
  loadNotes: Record<LoadNoteKey, string>;
  status: Record<EngineStatusKey, string>;
  cache: Record<CacheStatusKey, string>;
  starters: readonly string[];
  vram: (gb: number) => string;
  gpuFallback: string;
  noAnswer: string;
  generationFailed: (message: string) => string;
  titleLine1: string;
  titleLine2: string;
  intro: string;
  modelInfo: string;
  currentModel: string;
  quantization: string;
  context: string;
  vramLabel: string;
  deviceCheck: string;
  deviceChecking: string;
  deviceUnavailable: string;
  devicePassed: string;
  noWebGpuDetected: string;
  detectingGpu: string;
  webGpuAvailable: (vendor: string) => string;
  loadInterrupted: string;
  checkCache: string;
  modelCached: string;
  readyToLoad: string;
  progressLabel: string;
  elapsed: (time: string) => string;
  reload: string;
  checkingLocalCache: string;
  loadFromCache: string;
  downloadAndLoad: string;
  consentCached: string;
  consentMissing: string;
  consentPending: string;
  unsupportedTitle: string;
  unsupportedBody: string;
  privacyTitle: string;
  privacyBody: string;
  chatLabel: string;
  session: string;
  assistantTitle: string;
  clearChat: string;
  emptyReady: string;
  emptyIdle: string;
  emptyReadyBody: string;
  emptyIdleBody: string;
  youAvatar: string;
  you: string;
  runtimeStats: (stats: string) => string;
  inputPlaceholder: string;
  inputDisabledPlaceholder: string;
  inputLabel: string;
  stop: string;
  send: string;
  shortcuts: string;
  disclaimer: string;
}>({
  en: {
    elapsedSeconds: (seconds) => `${seconds}s`,
    elapsedMinutes: (minutes, seconds) => `${minutes}m ${seconds}s`,
    stages: {
      empty: "Loading model resources…",
      fetchingParams: "Downloading model weights…",
      startFetch: "Starting weight download…",
      readingCache: "Reading the local model cache…",
      loadingWasm: "Loading the inference engine…",
      compilingShaders: "Compiling GPU shaders…",
      initializing: "Initializing the local model…",
      finished: "Model initialized",
    },
    errors: {
      webgpu:
        "WebGPU is unavailable. Make sure hardware acceleration is on and use the latest Chrome or Edge.",
      memory:
        "Not enough GPU or system memory to load this model. Close GPU-heavy apps and try again.",
      network:
        "The model files failed to download. Check your connection and site permissions, then try again.",
      unknown: "Something went wrong. Reload the page and try again.",
    },
    loadNotes: {
      checkingDevice: "Checking your browser and GPU…",
      noWebGpu: "This browser doesn't provide WebGPU",
      checkingCache: "Checking the browser model cache…",
      cached: "The model is saved in this browser",
      firstDownload: "First use needs a model download",
      cacheUnknown: "Couldn't confirm the cache — it will be checked on load",
      preparing: "Preparing local inference…",
      ready: "Model ready — chat runs on this device",
      failed: "Model failed to load",
    },
    status: {
      checking: "Checking",
      unsupported: "Not supported",
      ready: "Ready to load",
      loading: "Loading",
      loaded: "Running locally",
      error: "Needs retry",
    },
    cache: {
      checking: "Checking",
      cached: "Cached",
      missing: "Not cached",
      unknown: "Unknown",
    },
    starters: [
      "Explain WebGPU in simple terms",
      "Help me plan my workday",
      "Write a short product launch blurb",
    ],
    vram: (gb) => `~${gb} GB`,
    gpuFallback: "Available GPU",
    noAnswer: "No usable answer this time — try rephrasing your question.",
    generationFailed: (message) => `Generation failed: ${message}`,
    titleLine1: "Your browser",
    titleLine2: "is the AI runtime.",
    intro:
      "Once the model is downloaded, your questions and answers stay on this device. No account, no API key, no inference server.",
    modelInfo: "Model info",
    currentModel: "Current model",
    quantization: "Quantization",
    context: "Context",
    vramLabel: "VRAM",
    deviceCheck: "Device check",
    deviceChecking: "Checking",
    deviceUnavailable: "Unavailable",
    devicePassed: "Passed",
    noWebGpuDetected: "No WebGPU detected",
    detectingGpu: "Detecting GPU",
    webGpuAvailable: (vendor) => `${vendor} · WebGPU available`,
    loadInterrupted: "Load interrupted",
    checkCache: "Checking cache",
    modelCached: "Model cached",
    readyToLoad: "Ready",
    progressLabel: "Model loading progress",
    elapsed: (time) => `${time} elapsed — keep this page open`,
    reload: "Reload model",
    checkingLocalCache: "Checking local cache…",
    loadFromCache: "Load from local cache",
    downloadAndLoad: "Download and load model",
    consentCached:
      "This only initializes the model on your GPU — nothing is downloaded again.",
    consentMissing:
      "This downloads the model files and saves them in this site's browser cache.",
    consentPending: "You can load the model once the cache check finishes.",
    unsupportedTitle: "This device can't run it yet",
    unsupportedBody:
      "Use the latest Chrome or Edge with hardware acceleration on, over HTTPS or localhost.",
    privacyTitle: "Private by design",
    privacyBody: "Chats are never sent to Dabang servers",
    chatLabel: "Local AI chat",
    session: "Session",
    assistantTitle: "Local assistant",
    clearChat: "Clear chat",
    emptyReady: "The model is ready",
    emptyIdle: "Download once, then run locally",
    emptyReadyBody: "Ask away. Response speed depends on this device's GPU.",
    emptyIdleBody:
      "The first load downloads the model. After that, inference doesn't rely on any cloud AI service.",
    youAvatar: "Y",
    you: "You",
    runtimeStats: (stats) => `This run: ${stats}`,
    inputPlaceholder: "Ask a question…",
    inputDisabledPlaceholder: "Chat opens once the model is loaded",
    inputLabel: "Chat input",
    stop: "Stop generating",
    send: "Send message",
    shortcuts: "Enter to send · Shift + Enter for a new line",
    disclaimer: "The model can be wrong — double-check anything important",
  },
  zh: {
    elapsedSeconds: (seconds) => `${seconds} 秒`,
    elapsedMinutes: (minutes, seconds) => `${minutes} 分 ${seconds} 秒`,
    stages: {
      empty: "正在加载模型资源…",
      fetchingParams: "正在下载模型参数…",
      startFetch: "开始下载模型参数…",
      readingCache: "正在读取本地模型缓存…",
      loadingWasm: "正在加载推理引擎…",
      compilingShaders: "正在编译 GPU 程序…",
      initializing: "正在初始化本地模型…",
      finished: "模型初始化完成",
    },
    errors: {
      webgpu:
        "无法使用 WebGPU。请确认浏览器已开启硬件加速，并使用最新版 Chrome 或 Edge。",
      memory: "显存或内存不足，无法加载当前模型。请关闭占用显卡的程序后重试。",
      network: "模型文件下载失败。请检查网络连接和站点访问权限后重试。",
      unknown: "发生未知错误，请重新加载页面后再试。",
    },
    loadNotes: {
      checkingDevice: "正在检查浏览器与显卡能力…",
      noWebGpu: "当前浏览器未提供 WebGPU",
      checkingCache: "正在检查浏览器模型缓存…",
      cached: "模型已保存在当前浏览器",
      firstDownload: "首次使用需要下载模型",
      cacheUnknown: "无法确认缓存状态，加载时将自动检查",
      preparing: "正在准备本地推理环境…",
      ready: "模型已就绪，对话将在本机运行",
      failed: "模型加载失败",
    },
    status: {
      checking: "正在检测",
      unsupported: "设备不兼容",
      ready: "等待加载",
      loading: "正在加载",
      loaded: "本地运行中",
      error: "需要重试",
    },
    cache: {
      checking: "检查中",
      cached: "已缓存",
      missing: "未缓存",
      unknown: "状态未知",
    },
    starters: [
      "用简单的话解释 WebGPU 是什么",
      "帮我制定今天的工作计划",
      "写一段产品发布介绍",
    ],
    vram: (gb) => `约 ${gb} GB`,
    gpuFallback: "可用 GPU",
    noAnswer: "本次没有生成有效内容，请换一种问法重试。",
    generationFailed: (message) => `生成失败：${message}`,
    titleLine1: "你的浏览器，",
    titleLine2: "就是 AI 运行环境。",
    intro:
      "模型下载到本地后，问题与回答都留在当前设备。无需账号、无需 API Key、无需推理服务器。",
    modelInfo: "模型信息",
    currentModel: "当前模型",
    quantization: "量化",
    context: "上下文",
    vramLabel: "显存需求",
    deviceCheck: "设备检查",
    deviceChecking: "检测中",
    deviceUnavailable: "不可用",
    devicePassed: "通过",
    noWebGpuDetected: "未检测到 WebGPU",
    detectingGpu: "正在识别 GPU",
    webGpuAvailable: (vendor) => `${vendor} · WebGPU 可用`,
    loadInterrupted: "加载中断",
    checkCache: "检查缓存",
    modelCached: "模型已缓存",
    readyToLoad: "准备就绪",
    progressLabel: "模型加载进度",
    elapsed: (time) => `已用时 ${time}，请保持页面开启`,
    reload: "重新加载模型",
    checkingLocalCache: "正在检查本地缓存…",
    loadFromCache: "从本地缓存加载",
    downloadAndLoad: "下载并加载模型",
    consentCached: "点击后只初始化模型并占用 GPU，不会重新下载模型参数。",
    consentMissing: "点击后会下载模型文件，并保存在当前网站的浏览器缓存中。",
    consentPending: "缓存检查完成后即可加载模型。",
    unsupportedTitle: "此设备暂时无法运行",
    unsupportedBody:
      "请使用启用了硬件加速的最新版 Chrome 或 Edge，并通过 HTTPS 或 localhost 访问。",
    privacyTitle: "本地隐私",
    privacyBody: "对话不会发送到 Dabang 服务器",
    chatLabel: "本地 AI 对话",
    session: "会话",
    assistantTitle: "本地助手",
    clearChat: "清空对话",
    emptyReady: "模型已准备好",
    emptyIdle: "一次下载，之后本地使用",
    emptyReadyBody: "现在可以开始提问。回答速度取决于本机 GPU 性能。",
    emptyIdleBody: "首次加载需要下载模型。完成后，推理过程不依赖云端 AI 服务。",
    youAvatar: "你",
    you: "你",
    runtimeStats: (stats) => `本次运行：${stats}`,
    inputPlaceholder: "输入你的问题…",
    inputDisabledPlaceholder: "模型加载完成后即可对话",
    inputLabel: "对话输入",
    stop: "停止生成",
    send: "发送消息",
    shortcuts: "Enter 发送 · Shift + Enter 换行",
    disclaimer: "模型可能产生不准确内容，请核实重要信息",
  },
});

export type AiChatMessages = (typeof aiChatMessages)["en"];
