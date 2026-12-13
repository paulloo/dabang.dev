import { defineMessages } from "@repo/i18n";
import type { TargetFormat } from "./lib/convert-formats";

type StepCopy = { title: string; body: string };

export type ImageConvertMessages = {
  hero: {
    eyebrow: string;
    titleLine1: string;
    titleLine2: string;
    copy: string;
    factsLabel: string;
    facts: {
      formats: { title: string; detail: string };
      batch: { title: string; detail: string };
      privacy: { title: string; detail: string };
    };
  };
  workspaceLabel: string;
  dropZone: { title: string; hint: string };
  rejectedItem: (name: string, reason: string) => string;
  skipped: (count: number, list: string) => string;
  noImages: string;
  summary: {
    downloadAll: (count: number) => string;
  };
  zipName: (format: TargetFormat, count: number) => string;
  queue: {
    processing: string;
    processingEllipsis: string;
    failed: string;
    downloadTitle: (formatLabel: string) => string;
    downloadLabel: (filename: string) => string;
    retry: string;
    remove: string;
    change: (saved: boolean, percent: string) => string;
    clampedNote: string;
  };
  settings: {
    heading: string;
    formatLabel: string;
    formatNotes: Record<TargetFormat, string>;
    quality: string;
    smaller: string;
    sharper: string;
    backgroundLabel: string;
    backgroundHelp: string;
    swatchLabels: Record<string, string>;
    customColor: string;
    icoSizeLabel: string;
    icoSizeAuto: string;
    icoSizeHelp: string;
    localTitle: string;
    localBody: string;
    processingProgress: (done: number, total: number) => string;
    start: (count: number) => string;
    clear: string;
  };
  issues: {
    format: string;
    quality: (min: number, max: number) => string;
    background: string;
    icoSize: string;
  };
  errors: {
    failed: string;
    decode: string;
  };
  explainer: {
    label: string;
    heading: string;
    steps: readonly [StepCopy, StepCopy, StepCopy];
  };
  footer: {
    product: string;
    stack: string;
  };
};

export const imageConvertMessages = defineMessages<ImageConvertMessages>({
  en: {
    hero: {
      eyebrow: "LOCAL-FIRST IMAGE TOOL",
      titleLine1: "Convert image formats,",
      titleLine2: "entirely on your device.",
      copy: "Batch-convert JPG, PNG, WebP, GIF, BMP, AVIF, and ICO to PNG, JPEG, WebP, BMP, or ICO right in your browser. Tune quality, transparent backdrop, or icon size with zero uploads.",
      factsLabel: "Highlights",
      facts: {
        formats: {
          title: "5 output formats",
          detail: "PNG · JPG · WebP · BMP · ICO",
        },
        batch: { title: "Batch queue + ZIP", detail: "Worker off main thread" },
        privacy: {
          title: "No upload requests",
          detail: "Files stay on device",
        },
      },
    },
    workspaceLabel: "Image format converter workspace",
    dropZone: {
      title: "Drop images here — several at once is fine",
      hint: "JPG / PNG / WebP / GIF / BMP / AVIF / ICO, up to 100 MB each",
    },
    rejectedItem: (name, reason) => `${name} (${reason})`,
    skipped: (count, list) =>
      `Skipped ${count} ${count === 1 ? "file" : "files"}: ${list}`,
    noImages: "Choose some images first.",
    summary: {
      downloadAll: (count) => `Download all as ZIP (${count})`,
    },
    zipName: (format, count) =>
      `dabang-${format}-${count}-${count === 1 ? "image" : "images"}.zip`,
    queue: {
      processing: "Converting",
      processingEllipsis: "Converting…",
      failed: "Conversion failed",
      downloadTitle: (formatLabel) => `Download ${formatLabel}`,
      downloadLabel: (filename) => `Download ${filename}`,
      retry: "Retry",
      remove: "Remove",
      change: (saved, percent) => `${saved ? "saved" : "grew"} ${percent}%`,
      clampedNote: "scaled to pixel limit",
    },
    settings: {
      heading: "Output format",
      formatLabel: "Target format",
      formatNotes: {
        png: "Lossless · alpha",
        jpeg: "Small photo · no alpha",
        webp: "Modern web · alpha",
        bmp: "Uncompressed bitmap",
        ico: "Favicon · ≤256px",
      },
      quality: "Quality",
      smaller: "Smaller",
      sharper: "Sharper",
      backgroundLabel: "Transparent background fill",
      backgroundHelp:
        "JPEG and BMP have no transparency channel. Transparent areas will be flattened onto this colour.",
      swatchLabels: {
        "#ffffff": "White",
        "#000000": "Black",
        "#f4f0e8": "Warm paper",
      },
      customColor: "Custom background colour",
      icoSizeLabel: "Icon size",
      icoSizeAuto: "Auto (fit ≤256px)",
      icoSizeHelp:
        "Fixed sizes centre your image inside a square transparent icon; Auto preserves aspect ratio up to 256px.",
      localTitle: "Files never leave your device",
      localBody:
        "All decoding and encoding run inside a local Web Worker in your browser.",
      processingProgress: (done, total) => `Converting ${done}/${total}`,
      start: (count) => (count > 0 ? `Convert (${count})` : "Convert"),
      clear: "Clear queue",
    },
    issues: {
      format: "Unsupported target format.",
      quality: (min, max) =>
        `Quality must be a whole number from ${min} to ${max}.`,
      background: "Background colour must be a valid 6-digit hex colour.",
      icoSize: "Choose a supported ICO icon size.",
    },
    errors: {
      failed: "Couldn't convert this image. Try a different file or format.",
      decode:
        "This browser couldn't decode the source image. Try PNG, JPEG, or WebP.",
    },
    explainer: {
      label: "How it works",
      heading: "Three steps. No server.",
      steps: [
        {
          title: "Pick images",
          body: "Drop one or many images into the queue — nothing is uploaded.",
        },
        {
          title: "Convert locally",
          body: "A Web Worker decodes pixels and encodes PNG, JPEG, WebP, BMP, or ICO.",
        },
        {
          title: "Save",
          body: "Download converted files individually or bundle the whole batch as a ZIP.",
        },
      ],
    },
    footer: {
      product: "Dabang Local Image · Format Converter",
      stack: "OffscreenCanvas + libwebp + Pure TS",
    },
  },
  zh: {
    hero: {
      eyebrow: "本地优先图片工具",
      titleLine1: "图片格式转换，",
      titleLine2: "全程留在你的设备。",
      copy: "在浏览器中将 JPG、PNG、WebP、GIF、BMP、AVIF、ICO 批量转换为 PNG、JPEG、WebP、BMP 或 ICO。支持质量调节、透明背景填充与图标尺寸设置，零上传。",
      factsLabel: "产品特点",
      facts: {
        formats: {
          title: "5 种输出格式",
          detail: "PNG · JPG · WebP · BMP · ICO",
        },
        batch: { title: "批量队列 + ZIP", detail: "Worker 后台转换" },
        privacy: { title: "无上传请求", detail: "文件留在设备" },
      },
    },
    workspaceLabel: "图片格式转换工作区",
    dropZone: {
      title: "拖入需要转换的图片，可一次多张",
      hint: "支持 JPG / PNG / WebP / GIF / BMP / AVIF / ICO，单张最大 100 MB",
    },
    rejectedItem: (name, reason) => `${name}（${reason}）`,
    skipped: (count, list) => `已跳过 ${count} 个文件：${list}`,
    noImages: "请先选择图片。",
    summary: {
      downloadAll: (count) => `下载全部 ZIP（${count}）`,
    },
    zipName: (format, count) => `dabang-${format}-${count}张.zip`,
    queue: {
      processing: "转换中",
      processingEllipsis: "转换中…",
      failed: "转换失败",
      downloadTitle: (formatLabel) => `下载 ${formatLabel}`,
      downloadLabel: (filename) => `下载 ${filename}`,
      retry: "重试",
      remove: "移除",
      change: (saved, percent) => `${saved ? "节省" : "增加"} ${percent}%`,
      clampedNote: "已按像素上限等比缩放",
    },
    settings: {
      heading: "输出格式",
      formatLabel: "目标格式",
      formatNotes: {
        png: "无损 · 支持透明",
        jpeg: "照片体积小 · 无透明",
        webp: "现代网页 · 支持透明",
        bmp: "无压缩位图",
        ico: "网站/系统图标 · ≤256px",
      },
      quality: "输出质量",
      smaller: "更小",
      sharper: "更清晰",
      backgroundLabel: "透明区域填充色",
      backgroundHelp:
        "JPEG 和 BMP 不支持透明通道，原图的透明区域将填充为此背景色。",
      swatchLabels: {
        "#ffffff": "纯白",
        "#000000": "纯黑",
        "#f4f0e8": "暖纸色",
      },
      customColor: "自定义填充颜色",
      icoSizeLabel: "图标尺寸",
      icoSizeAuto: "自动（等比 ≤256px）",
      icoSizeHelp:
        "固定尺寸会将图片等比居中放入透明正方形图标；自动模式保持原比例并限制最长边不超过 256px。",
      localTitle: "文件不会离开设备",
      localBody: "所有解码与格式编码都在浏览器本地 Web Worker 中完成。",
      processingProgress: (done, total) => `正在转换 ${done}/${total}`,
      start: (count) => `开始转换${count > 0 ? `（${count}）` : ""}`,
      clear: "清空队列",
    },
    issues: {
      format: "不支持的目标格式。",
      quality: (min, max) => `输出质量必须是 ${min} 到 ${max} 之间的整数。`,
      background: "背景颜色必须是有效的 6 位十六进制色值。",
      icoSize: "请选择支持的 ICO 图标尺寸。",
    },
    errors: {
      failed: "图片转换失败，请更换文件或目标格式重试。",
      decode: "当前浏览器无法解码该图片，请尝试 PNG、JPEG 或 WebP 格式。",
    },
    explainer: {
      label: "工作方式",
      heading: "只有三步，没有服务器。",
      steps: [
        {
          title: "拖入图片",
          body: "一次选择单张或批量图片加入队列，文件不会上传。",
        },
        {
          title: "本地转换",
          body: "Web Worker 解码像素并重新编码为 PNG、JPEG、WebP、BMP 或 ICO。",
        },
        {
          title: "保存结果",
          body: "可单张下载，也可一键打包为 ZIP 保存到本地。",
        },
      ],
    },
    footer: {
      product: "Dabang Local Image · 图片格式转换",
      stack: "OffscreenCanvas + libwebp + Pure TS",
    },
  },
});
