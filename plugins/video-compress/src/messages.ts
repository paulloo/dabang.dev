import { defineMessages } from "@repo/i18n";
import type { QualityLevel } from "@repo/video-core";

export const compressMessages = defineMessages<{
  dropHint: string;
  resolution: Record<string, string>;
  quality: Record<QualityLevel, string>;
  invalidResolution: string;
  sourceLog: (width: number, height: number, codec: string) => string;
  unknownCodec: string;
  hero: { titleLine1: string; titleLine2: string; copy: string };
  factsLabel: string;
  facts: {
    hardware: string;
    webm: string;
    noUpload: string;
    staysOnDevice: string;
  };
  workspaceLabel: string;
  downloadTitle: string;
  settings: {
    heading: string;
    maxResolution: string;
    resolutionHelp: string;
    quality: string;
    qualityHelp: string;
    localTitle: string;
    localBody: string;
    processing: (done: number, total: number) => string;
    start: string;
    startCount: (count: number) => string;
    clear: string;
    engineNote: string;
  };
  explainer: {
    label: string;
    title: string;
    steps: ReadonlyArray<{ title: string; body: string }>;
  };
  subline: {
    failed: string;
    probing: string;
    encoding: string;
    preparing: string;
    change: (saved: boolean, percent: string) => string;
  };
}>({
  en: {
    dropHint:
      "MP4 / MOV / MKV / WebM / AVI and more, up to 2 GB each · depends on what your browser can decode",
    resolution: {
      "0": "Original resolution",
      "1920": "1080p (longest side 1920)",
      "1280": "720p (longest side 1280)",
      "854": "480p (longest side 854)",
      "640": "360p (longest side 640)",
    },
    quality: {
      low: "Smaller file",
      medium: "Balanced",
      high: "Higher quality",
    },
    invalidResolution: "Invalid resolution setting.",
    sourceLog: (width, height, codec) =>
      `Source: ${width}×${height} (${codec})`,
    unknownCodec: "unknown",
    hero: {
      titleLine1: "Smaller videos,",
      titleLine2: "privacy that stays put.",
      copy: "Hardware-accelerated encoding with your browser's native WebCodecs turns videos into web-ready WebM. No upload, no backend.",
    },
    factsLabel: "Highlights",
    facts: {
      hardware: "Hardware-accelerated",
      webm: "Converts to WebM",
      noUpload: "No uploads",
      staysOnDevice: "Files stay on device",
    },
    workspaceLabel: "Video workspace",
    downloadTitle: "Download WebM",
    settings: {
      heading: "Output settings",
      maxResolution: "Max resolution",
      resolutionHelp:
        "Only shrinks larger sources, never upscales. Height follows the aspect ratio.",
      quality: "Quality",
      qualityHelp:
        "Higher quality means a larger file. Audio is always converted to Opus.",
      localTitle: "Your files never leave this device",
      localBody: "Videos go straight to your browser's native codecs.",
      processing: (done, total) => `Processing ${done}/${total}`,
      start: "Start compressing",
      startCount: (count) => ` (${count})`,
      clear: "Clear queue",
      engineNote:
        "Uses your browser's native WebCodecs — no encoder download, usually hardware-accelerated. Whether a codec such as HEVC/H.265 works depends on your browser and OS; you'll get a clear message if it doesn't.",
    },
    explainer: {
      label: "How it works",
      title: "Three steps. No server.",
      steps: [
        {
          title: "Read",
          body: "Your browser reads the local video as binary data.",
        },
        {
          title: "Encode",
          body: "WebCodecs transcodes it to WebM with hardware acceleration.",
        },
        {
          title: "Download",
          body: "Your browser creates temporary links so you can save each file.",
        },
      ],
    },
    subline: {
      failed: "Failed",
      probing: "Reading video info…",
      encoding: "Encoding…",
      preparing: "Preparing encoder…",
      change: (saved, percent) => `${percent}% ${saved ? "smaller" : "larger"}`,
    },
  },
  zh: {
    dropHint:
      "支持 MP4 / MOV / MKV / WebM / AVI 等，单个最大 2 GB · 由浏览器解码能力决定",
    resolution: {
      "0": "原始分辨率",
      "1920": "1080p (最长边 1920)",
      "1280": "720p (最长边 1280)",
      "854": "480p (最长边 854)",
      "640": "360p (最长边 640)",
    },
    quality: { low: "更小体积", medium: "均衡", high: "更高画质" },
    invalidResolution: "分辨率设置无效。",
    sourceLog: (width, height, codec) => `源：${width}×${height}（${codec}）`,
    unknownCodec: "未知",
    hero: {
      titleLine1: "视频变小，",
      titleLine2: "隐私不离开电脑。",
      copy: "使用浏览器原生 WebCodecs 硬件加速编码，把视频转换为适合网页播放的 WebM。无需上传，也不依赖后端服务。",
    },
    factsLabel: "产品特点",
    facts: {
      hardware: "硬件加速",
      webm: "转 WebM 格式",
      noUpload: "无上传请求",
      staysOnDevice: "文件留在设备",
    },
    workspaceLabel: "视频处理工作区",
    downloadTitle: "下载 WebM",
    settings: {
      heading: "输出设置",
      maxResolution: "最大分辨率",
      resolutionHelp: "仅在源视频更大时缩小，绝不放大，高度按比例自动计算。",
      quality: "画质",
      qualityHelp: "画质越高，输出体积越大。音频统一转为 Opus。",
      localTitle: "文件不会离开设备",
      localBody: "视频直接交给浏览器原生编解码器处理。",
      processing: (done, total) => `正在处理 ${done}/${total}`,
      start: "开始压缩",
      startCount: (count) => `（${count}）`,
      clear: "清空队列",
      engineNote:
        "使用浏览器原生 WebCodecs，无需下载编码器，通常有硬件加速。能否处理某个编码（如 HEVC/H.265）取决于你的浏览器与系统支持，不支持时会明确提示。",
    },
    explainer: {
      label: "工作方式",
      title: "只有三步，没有服务器。",
      steps: [
        { title: "读取", body: "浏览器读取本地视频为二进制数据。" },
        { title: "编码", body: "WebCodecs 硬件加速转码为 WebM。" },
        { title: "下载", body: "浏览器生成临时链接供你逐个保存。" },
      ],
    },
    subline: {
      failed: "处理失败",
      probing: "读取视频信息…",
      encoding: "编码中…",
      preparing: "准备编码器…",
      change: (saved, percent) => `${saved ? "节省" : "增加"} ${percent}%`,
    },
  },
});
