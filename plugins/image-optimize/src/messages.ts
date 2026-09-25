import { defineMessages } from "@repo/i18n";
import type { SettingsIssue } from "./lib/encode-settings";
import type { WasmErrorCode } from "./protocol";

type StepCopy = { title: string; body: string };

export type ImageOptimizeMessages = {
  hero: {
    titleLine1: string;
    titleLine2: string;
    copy: string;
    factsLabel: string;
    facts: {
      speed: { title: string; detail: string };
      formats: { title: string; detail: string };
      privacy: { title: string; detail: string };
    };
  };
  workspaceLabel: string;
  dropZone: { title: string; hint: string };
  rejectedItem: (name: string, reason: string) => string;
  skipped: (count: number, list: string) => string;
  noImages: string;
  summary: {
    succeeded: string;
    before: string;
    after: string;
    saved: string;
    grew: string;
    downloadAll: (count: number) => string;
    failedNote: (count: number) => string;
  };
  zipName: (count: number) => string;
  queue: {
    processing: string;
    processingEllipsis: string;
    failed: string;
    downloadTitle: string;
    downloadLabel: (filename: string) => string;
    retry: string;
    remove: string;
    change: (saved: boolean, percent: string) => string;
  };
  settings: {
    heading: string;
    targetWidth: string;
    targetWidthHelp: string;
    quality: string;
    smaller: string;
    sharper: string;
    advanced: string;
    method: string;
    methodLabels: Record<number, string>;
    faster: string;
    smallerFile: string;
    methodHelp: string;
    sharpYuv: string;
    sharpYuvHelp: string;
    localTitle: string;
    localBody: string;
    processingProgress: (done: number, total: number) => string;
    start: (count: number) => string;
    clear: string;
  };
  issues: Record<SettingsIssue, (min: number, max: number) => string>;
  errors: { failed: string } & Record<WasmErrorCode, string> & {
      decode: (detail: string) => string;
    };
  explainer: {
    label: string;
    heading: string;
    steps: readonly [StepCopy, StepCopy, StepCopy];
  };
};

export const imageOptimizeMessages = defineMessages<ImageOptimizeMessages>({
  en: {
    hero: {
      titleLine1: "Lighter product images,",
      titleLine2: "privacy that stays on your machine.",
      copy: "Batch-resize common bitmaps and convert them to WebP in the browser with Rust and WebAssembly. No uploads, no backend.",
      factsLabel: "Highlights",
      facts: {
        speed: { title: "Fast local processing", detail: "Rust + libwebp" },
        formats: { title: "7 input formats", detail: "Batch queue" },
        privacy: {
          title: "No upload requests",
          detail: "Files stay on device",
        },
      },
    },
    workspaceLabel: "Image workspace",
    dropZone: {
      title: "Drop product images here — several at once is fine",
      hint: "JPG / PNG / BMP / WebP / GIF / TIFF / ICO, up to 100 MB each",
    },
    rejectedItem: (name, reason) => `${name} (${reason})`,
    skipped: (count, list) =>
      `Skipped ${count} ${count === 1 ? "file" : "files"}: ${list}`,
    noImages: "Choose some images first.",
    summary: {
      succeeded: "Done",
      before: "Before",
      after: "After",
      saved: "Saved",
      grew: "Grew",
      downloadAll: (count) => `Download all as ZIP (${count})`,
      failedNote: (count) =>
        `${count} ${count === 1 ? "image" : "images"} failed — retry ${count === 1 ? "it" : "them"} individually.`,
    },
    zipName: (count) =>
      `dabang-webp-${count}-${count === 1 ? "image" : "images"}.zip`,
    queue: {
      processing: "Processing",
      processingEllipsis: "Processing…",
      failed: "Processing failed",
      downloadTitle: "Download WebP",
      downloadLabel: (filename) => `Download ${filename}`,
      retry: "Retry",
      remove: "Remove",
      change: (saved, percent) => `${saved ? "saved" : "grew"} ${percent}%`,
    },
    settings: {
      heading: "Output settings",
      targetWidth: "Target width",
      targetWidthHelp:
        "Applied to every image in the queue; height follows each image's aspect ratio.",
      quality: "Quality",
      smaller: "Smaller",
      sharper: "Sharper",
      advanced: "Advanced settings",
      method: "Compression effort",
      methodLabels: {
        0: "Fastest",
        1: "Very fast",
        2: "Fast",
        3: "Quick",
        4: "Balanced",
        5: "Small",
        6: "Smallest",
      },
      faster: "Faster encode",
      smallerFile: "Smaller file",
      methodHelp:
        "Spends more time hunting for savings at the same quality. Photos can shrink by 40% or more; very noisy images barely change.",
      sharpYuv: "Sharp chroma sampling",
      sharpYuvHelp:
        "Reduces colour bleed on saturated edges. Slower to encode.",
      localTitle: "Files never leave your device",
      localBody:
        "Image bytes only move between Wasm modules inside your browser.",
      processingProgress: (done, total) => `Processing ${done}/${total}`,
      start: (count) => (count > 0 ? `Start (${count})` : "Start"),
      clear: "Clear queue",
    },
    issues: {
      targetWidth: (min, max) =>
        `Target width must be a whole number from ${min} to ${max}.`,
      quality: (min, max) =>
        `Quality must be a whole number from ${min} to ${max}.`,
      method: (min, max) =>
        `Compression effort must be a whole number from ${min} to ${max}.`,
    },
    errors: {
      failed: "Couldn't process this image. Try a different one.",
      empty: "The image is empty.",
      tooLarge: "Images can't exceed 100 MB.",
      unsupported:
        "Only JPG, PNG, BMP, WebP, GIF, TIFF and ICO images are supported.",
      invalidWidth: "Target width must be between 1 and 8192 pixels.",
      tooTall: "At this width the image would be taller than 8192 pixels.",
      decode: (detail) => `Couldn't decode the image: ${detail}`,
    },
    explainer: {
      label: "How it works",
      heading: "Three steps. No server.",
      steps: [
        {
          title: "Read",
          body: "Your browser reads the local file as binary data.",
        },
        {
          title: "Compute",
          body: "Rust Wasm decodes and resizes; libwebp encodes the WebP.",
        },
        {
          title: "Download",
          body: "The browser creates temporary links to save one image or a ZIP.",
        },
      ],
    },
  },
  zh: {
    hero: {
      titleLine1: "商品图变轻，",
      titleLine2: "隐私不离开电脑。",
      copy: "使用 Rust 与 WebAssembly 在浏览器中批量缩放常用位图并转换为 WebP。无需上传，也不依赖后端服务。",
      factsLabel: "产品特点",
      facts: {
        speed: { title: "本地高速处理", detail: "Rust + libwebp" },
        formats: { title: "7 种输入格式", detail: "支持批量队列" },
        privacy: { title: "无上传请求", detail: "文件留在设备" },
      },
    },
    workspaceLabel: "图片处理工作区",
    dropZone: {
      title: "拖入商品图片，可一次多张",
      hint: "支持 JPG / PNG / BMP / WebP / GIF / TIFF / ICO，单张最大 100 MB",
    },
    rejectedItem: (name, reason) => `${name}（${reason}）`,
    skipped: (count, list) => `已跳过 ${count} 个文件：${list}`,
    noImages: "请先选择图片。",
    summary: {
      succeeded: "成功",
      before: "处理前",
      after: "处理后",
      saved: "节省",
      grew: "增加",
      downloadAll: (count) => `下载全部 ZIP（${count}）`,
      failedNote: (count) => `${count} 张处理失败，可单独重试。`,
    },
    zipName: (count) => `dabang-webp-${count}张.zip`,
    queue: {
      processing: "处理中",
      processingEllipsis: "处理中…",
      failed: "处理失败",
      downloadTitle: "下载 WebP",
      downloadLabel: (filename) => `下载 ${filename}`,
      retry: "重试",
      remove: "移除",
      change: (saved, percent) => `${saved ? "节省" : "增加"} ${percent}%`,
    },
    settings: {
      heading: "输出设置",
      targetWidth: "目标宽度",
      targetWidthHelp: "应用于队列中的每一张图，高度按各自比例自动计算。",
      quality: "图片质量",
      smaller: "更小",
      sharper: "更清晰",
      advanced: "高级设置",
      method: "压缩强度",
      methodLabels: {
        0: "最快",
        1: "很快",
        2: "较快",
        3: "偏快",
        4: "均衡",
        5: "偏小",
        6: "最小",
      },
      faster: "编码更快",
      smallerFile: "文件更小",
      methodHelp:
        "在同一质量档下多花时间找压缩空间。照片类图片可小 40% 以上，噪点很重的图几乎没有效果。",
      sharpYuv: "锐利色度采样",
      sharpYuvHelp: "改善饱和色边缘的溢色，编码更慢。",
      localTitle: "文件不会离开设备",
      localBody: "图片字节只在浏览器的 Wasm 模块之间流转。",
      processingProgress: (done, total) => `正在处理 ${done}/${total}`,
      start: (count) => `开始处理${count > 0 ? `（${count}）` : ""}`,
      clear: "清空队列",
    },
    issues: {
      targetWidth: (min, max) => `目标宽度必须是 ${min} 到 ${max} 之间的整数。`,
      quality: (min, max) => `图片质量必须是 ${min} 到 ${max} 之间的整数。`,
      method: (min, max) => `压缩强度必须是 ${min} 到 ${max} 之间的整数。`,
    },
    errors: {
      failed: "图片处理失败，请换一张图片重试。",
      empty: "图片内容为空",
      tooLarge: "图片不能超过 100 MB",
      unsupported: "仅支持 JPG、PNG、BMP、WebP、GIF、TIFF 和 ICO 图片",
      invalidWidth: "目标宽度必须在 1 到 8192 像素之间",
      tooTall: "按当前宽度计算出的图片高度超过 8192 像素",
      decode: (detail) => `图片解码失败：${detail}`,
    },
    explainer: {
      label: "工作方式",
      heading: "只有三步，没有服务器。",
      steps: [
        { title: "读取", body: "浏览器读取本地文件为二进制数据。" },
        {
          title: "计算",
          body: "Rust Wasm 解码并缩放，libwebp 完成 WebP 编码。",
        },
        { title: "下载", body: "浏览器生成临时链接供你单张或打包保存。" },
      ],
    },
  },
});
