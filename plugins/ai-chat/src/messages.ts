import { defineMessages } from "@repo/i18n";
import type { ModelRole } from "./config";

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
  modelRoles: Record<ModelRole, string>;
  starters: readonly string[];
  quickStarters: readonly string[];
  vram: (gb: number) => string;
  gpuFallback: string;
  noAnswer: string;
  generationFailed: (message: string) => string;
  titleLine1: string;
  titleLine2: string;
  intro: string;
  modelInfo: string;
  currentModel: string;
  selectModel: string;
  recommendedBadge: string;
  thinkingBadge: string;
  switchModelHint: string;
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
  instantModePlaceholder: string;
  inputLabel: string;
  stop: string;
  send: string;
  shortcuts: string;
  disclaimer: string;
  instantRouterBadge: string;
  instantRouterTitle: string;
  instantRouterBody: string;
  instantModeHint: string;
  capabilitiesStrip: string;
  toggleSidebar: string;
  showSidebar: string;
  hideSidebar: string;
  copyMessage: string;
  copiedMessage: string;
  copyCode: string;
  copiedCode: string;
  regenerate: string;
  showReasoning: string;
  hideReasoning: string;
  reasoningLabel: string;
  thinkingInProgress: string;
  attachImages: string;
  attachFiles: string;
  removeFile: string;
  attachedCount: (count: number) => string;
  dropFilesTitle: string;
  dropFilesBody: string;
  workflowMatchBadge: string;
  toolMatchBadge: string;
  runWorkflow: string;
  openWorkflow: string;
  openTool: string;
  backgroundRemovalOn: string;
  backgroundRemovalOff: string;
  workflowRunning: string;
  workflowCompleted: string;
  downloadResults: string;
  railKicker: string;
  railTitle: string;
  railReadyBadge: string;
  railInstantBadge: string;
  downloadBadge: string;
  loadModel: string;
  switchModel: string;
  modelActive: string;
  webgpuReady: string;
  routerSuffix: string;
  zeroUploadBadge: string;
  copyTranscript: string;
  copiedTranscript: string;
  filesStayNote: string;
  localOnlyBadge: string;
  attachedReady: (count: number) => string;
  quickIntents: readonly { readonly label: string; readonly prompt: string }[];
  instantChatLoadHint: (modelLabel: string) => string;
  instantChatUnsupported: string;
  loadModelInline: (modelLabel: string) => string;
  instantActionsHeading: string;
  chatStartersHeading: string;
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
    modelRoles: {
      balanced: "Balanced",
      fast: "Fast",
      strongest: "Strongest",
      direct: "Direct",
      ultralight: "Ultra-Light",
    },
    starters: [
      "Explain WebGPU in simple terms",
      "Help me plan my workday",
      "Write a short product launch blurb",
    ],
    quickStarters: [
      "Prepare Amazon main images with background removal",
      "Crop a photo for Xiaohongshu 3:4 post",
      "Strip EXIF and GPS metadata from photos",
      "Compress video to WebM locally",
      "Merge or split PDF and add page numbers",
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
    selectModel: "Local model",
    recommendedBadge: "Recommended",
    thinkingBadge: "Reasoning",
    switchModelHint:
      "Only the model you choose is downloaded and cached locally.",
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
      "Instant Router works immediately for workflows and tools. Load a WebGPU model anytime for open-ended local chat.",
    youAvatar: "Y",
    you: "You",
    runtimeStats: (stats) => `This run: ${stats}`,
    inputPlaceholder: "Ask a question or describe a file task…",
    inputDisabledPlaceholder: "Chat opens once the model is loaded",
    instantModePlaceholder:
      "Describe a file task (Amazon main image, strip EXIF, compress video) or load a model…",
    inputLabel: "Chat input",
    stop: "Stop generating",
    send: "Send message",
    shortcuts: "Enter to send · Shift + Enter for a new line",
    disclaimer: "The model can be wrong — double-check anything important",
    instantRouterBadge: "Instant Router",
    instantRouterTitle: "Instant local routing ready",
    instantRouterBody:
      "Route image workflows and local tools immediately with zero model download. Load a WebGPU model anytime for open-ended chat.",
    instantModeHint: "Instant Router active · Zero download required",
    capabilitiesStrip: "5 Image Workflows · 9 Local Tools · Zero Upload",
    toggleSidebar: "Toggle workspace rail",
    showSidebar: "Show rail",
    hideSidebar: "Hide rail",
    copyMessage: "Copy",
    copiedMessage: "Copied",
    copyCode: "Copy",
    copiedCode: "Copied",
    regenerate: "Regenerate",
    showReasoning: "Show reasoning",
    hideReasoning: "Hide reasoning",
    reasoningLabel: "Local reasoning",
    thinkingInProgress: "Reasoning locally…",
    attachImages: "Attach images",
    attachFiles: "Attach files",
    removeFile: "Remove file",
    attachedCount: (count) => `${count} file${count === 1 ? "" : "s"} attached`,
    dropFilesTitle: "Drop files to process locally",
    dropFilesBody:
      "Images, videos, and PDFs stay inside this browser — zero server upload.",
    workflowMatchBadge: "WORKFLOW",
    toolMatchBadge: "LOCAL TOOL",
    runWorkflow: "Run workflow locally",
    openWorkflow: "Open workflow",
    openTool: "Open Tool",
    backgroundRemovalOn: "Background removal ON",
    backgroundRemovalOff: "White canvas fit",
    workflowRunning: "Processing locally…",
    workflowCompleted: "Completed locally",
    downloadResults: "Download results",
    railKicker: "ON-DEVICE ASSISTANT",
    railTitle: "Local AI Workbench",
    railReadyBadge: "Model Ready",
    railInstantBadge: "Instant Mode",
    downloadBadge: "Download",
    loadModel: "Load Model",
    switchModel: "Switch Model",
    modelActive: "Active on GPU",
    webgpuReady: "WebGPU Ready",
    routerSuffix: "Local Workflow Router",
    zeroUploadBadge: "Zero-upload tab sandbox",
    copyTranscript: "Copy",
    copiedTranscript: "Copied",
    filesStayNote: "Files stay in your browser tab",
    localOnlyBadge: "Local only · 0 bytes uploaded",
    attachedReady: (count) =>
      count === 1 ? "1 file ready" : `${count} files ready`,
    quickIntents: [
      {
        label: "Amazon Main Image",
        prompt: "Prepare these for Amazon main listing",
      },
      {
        label: "TikTok Shop 1:1",
        prompt: "Prepare product photos for TikTok Shop 1:1",
      },
      {
        label: "Strip EXIF Privacy",
        prompt: "Strip EXIF GPS from photo",
      },
      {
        label: "Compress Video",
        prompt: "Compress video to WebM locally",
      },
    ],
    instantChatLoadHint: (modelLabel) =>
      `Instant Router handles Dabang workflows and local tools right away. Load **${modelLabel}** (or any model in the workbench rail) for open-ended conversation on this device.`,
    instantChatUnsupported:
      "Open-ended LLM chat needs WebGPU (latest Chrome or Edge with hardware acceleration). Instant Local Routing works right now for image workflows, EXIF privacy cleanup, redaction, PDF tools, and video processing.",
    loadModelInline: (modelLabel) => `Load ${modelLabel}`,
    instantActionsHeading: "Instant local workflows & tools",
    chatStartersHeading: "Local WebGPU conversation",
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
    modelRoles: {
      balanced: "均衡推荐",
      fast: "极速轻量",
      strongest: "最强推理",
      direct: "直出高速",
      ultralight: "超低显存",
    },
    starters: [
      "用简单的话解释 WebGPU 是什么",
      "帮我制定今天的工作计划",
      "写一段产品发布介绍",
    ],
    quickStarters: [
      "把商品图做成亚马逊主图并去背景",
      "做小红书 3:4 封面图",
      "清除照片 EXIF 和 GPS 定位",
      "压缩视频为本地 WebM",
      "合并或拆分 PDF 并加页码",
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
    selectModel: "选择本地模型",
    recommendedBadge: "推荐",
    thinkingBadge: "支持推理",
    switchModelHint: "仅会下载并缓存你确认选中的本地模型。",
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
    emptyIdle: "无需下载即可路由，或加载模型对话",
    emptyReadyBody:
      "现在可以开始提问或直接处理文件。回答速度取决于本机 GPU 性能。",
    emptyIdleBody:
      "即时路由可立即匹配本地工作流与工具；随时加载 WebGPU 模型即可开启自由多轮对话。",
    youAvatar: "你",
    you: "你",
    runtimeStats: (stats) => `本次运行：${stats}`,
    inputPlaceholder: "输入问题或描述图片、视频、PDF 处理需求…",
    inputDisabledPlaceholder: "模型加载完成后即可对话",
    instantModePlaceholder:
      "输入处理需求（如亚马逊主图、清除 EXIF、压缩视频），或加载模型对话…",
    inputLabel: "对话输入",
    stop: "停止生成",
    send: "发送消息",
    shortcuts: "Enter 发送 · Shift + Enter 换行",
    disclaimer: "模型可能产生不准确内容，请核实重要信息",
    instantRouterBadge: "即时路由",
    instantRouterTitle: "本地即时意图路由已就绪",
    instantRouterBody:
      "无需下载模型即可直接匹配图片工作流与本地工具；需要开放式问答时，可随时加载 WebGPU 本地模型。",
    instantModeHint: "即时路由运行中 · 无需下载模型",
    capabilitiesStrip: "5 套图片工作流 · 9 个本地工具 · 零上传",
    toggleSidebar: "切换侧边工作栏",
    showSidebar: "展开侧栏",
    hideSidebar: "收起侧栏",
    copyMessage: "复制",
    copiedMessage: "已复制",
    copyCode: "复制",
    copiedCode: "已复制",
    regenerate: "重新生成",
    showReasoning: "查看推理过程",
    hideReasoning: "收起推理过程",
    reasoningLabel: "本地推理",
    thinkingInProgress: "正在本地推理…",
    attachImages: "添加图片",
    attachFiles: "附加文件",
    removeFile: "移除文件",
    attachedCount: (count) => `已附加 ${count} 个文件`,
    dropFilesTitle: "拖放文件以本地处理",
    dropFilesBody: "图片、视频与 PDF 仅在当前浏览器本地处理，绝不上传服务器。",
    workflowMatchBadge: "本地工作流",
    toolMatchBadge: "本地工具",
    runWorkflow: "本地运行工作流",
    openWorkflow: "打开工作流",
    openTool: "打开工具",
    backgroundRemovalOn: "已开启去背景",
    backgroundRemovalOff: "纯白画布适配",
    workflowRunning: "正在本地处理…",
    workflowCompleted: "本地处理完成",
    downloadResults: "下载结果",
    railKicker: "端侧本地助手",
    railTitle: "本地 AI 工作台",
    railReadyBadge: "模型已就绪",
    railInstantBadge: "即时路由",
    downloadBadge: "需下载",
    loadModel: "加载模型",
    switchModel: "切换模型",
    modelActive: "GPU 运行中",
    webgpuReady: "WebGPU 就绪",
    routerSuffix: "本地工作流路由",
    zeroUploadBadge: "浏览器标签页沙盒 · 零上传",
    copyTranscript: "复制",
    copiedTranscript: "已复制",
    filesStayNote: "文件仅留在当前浏览器标签页",
    localOnlyBadge: "仅本机处理 · 0 字节上传",
    attachedReady: (count) => `已就绪 ${count} 个文件`,
    quickIntents: [
      {
        label: "亚马逊主图",
        prompt: "把这些商品图做成亚马逊主图",
      },
      {
        label: "TikTok Shop 1:1",
        prompt: "制作 TikTok Shop 商品白底图",
      },
      {
        label: "清除 EXIF 隐私",
        prompt: "清除照片 EXIF 和 GPS 定位",
      },
      {
        label: "压缩视频",
        prompt: "将视频本地压缩转为 WebM",
      },
    ],
    instantChatLoadHint: (modelLabel) =>
      `即时路由可立即运行本地工作流与工具。如需自由问答与多轮对话，请先在左侧工作栏加载 **${modelLabel}** 或其他本地模型。`,
    instantChatUnsupported:
      "自由对话需要浏览器支持 WebGPU（请使用开启硬件加速的最新版 Chrome 或 Edge）。即时本地路由当前已可用，可直接执行图片工作流、EXIF 隐私清理、打码、PDF 与视频本地工具。",
    loadModelInline: (modelLabel) => `加载 ${modelLabel}`,
    instantActionsHeading: "即时本地工作流与工具（免下载模型）",
    chatStartersHeading: "本地 WebGPU 自由对话",
  },
});

export type AiChatMessages = (typeof aiChatMessages)["en"];
