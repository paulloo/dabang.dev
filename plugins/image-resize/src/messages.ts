import { defineMessages } from "@repo/i18n";
import type { PreviewHandle } from "./lib/preview-drag";
import type {
  FitMode,
  OutputFormatChoice,
  ResizeMode,
  SideAxis,
} from "./lib/resize-plan";

type StepCopy = { title: string; body: string };

export type ImageResizeMessages = {
  hero: {
    eyebrow: string;
    titleLine1: string;
    titleLine2: string;
    copy: string;
    factsLabel: string;
    facts: {
      modes: { title: string; detail: string };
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
    clampedNote: string;
    previewSelect: (filename: string) => string;
  };
  preview: {
    ariaLabel: string;
    label: string;
    reset: string;
    originalTag: (width: number, height: number) => string;
    hint: string;
    draggingHud: (width: number, height: number, percent: number) => string;
    handleLabel: (handle: PreviewHandle) => string;
  };
  settings: {
    heading: string;
    modeLabel: string;
    modes: Record<ResizeMode, string>;
    quickPresets: string;
    presetLabels: Record<string, string>;
    width: string;
    height: string;
    lockAspect: string;
    swapDimensions: string;
    fitLabel: string;
    fits: Record<FitMode, { label: string; hint: string }>;
    sideAxisLabel: string;
    sideAxes: Record<SideAxis, string>;
    sideLengthLabel: string;
    sideLengthHelp: string;
    percentLabel: string;
    percentHelp: string;
    noUpscale: string;
    noUpscaleHelp: string;
    formatLabel: string;
    formats: Record<OutputFormatChoice, string>;
    quality: string;
    smaller: string;
    sharper: string;
    backgroundLabel: string;
    backgroundHelpPad: string;
    backgroundHelpJpeg: string;
    transparentPad: string;
    swatchLabels: Record<string, string>;
    customColor: string;
    localTitle: string;
    localBody: string;
    processingProgress: (done: number, total: number) => string;
    start: (count: number) => string;
    clear: string;
  };
  issues: {
    mode: string;
    width: (min: number, max: number) => string;
    height: (min: number, max: number) => string;
    fit: string;
    sideAxis: string;
    sideLength: (min: number, max: number) => string;
    percent: (min: number, max: number) => string;
    format: string;
    quality: (min: number, max: number) => string;
    background: string;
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

export const imageResizeMessages = defineMessages<ImageResizeMessages>({
  en: {
    hero: {
      eyebrow: "LOCAL-FIRST IMAGE TOOL",
      titleLine1: "Resize images,",
      titleLine2: "down to the exact pixel.",
      copy: "Batch-resize photos by exact dimensions, width/height/longest side, or percentage right in your browser. Choose fit, crop, pad, or stretch — keeping the original format by default with zero uploads.",
      factsLabel: "Highlights",
      facts: {
        modes: { title: "3 resize modes", detail: "Exact · Side · Percent" },
        batch: { title: "Live size preview", detail: "Batch queue + ZIP" },
        privacy: {
          title: "No upload requests",
          detail: "Files stay on device",
        },
      },
    },
    workspaceLabel: "Image resize workspace",
    dropZone: {
      title: "Drop images here — several at once is fine",
      hint: "JPG / PNG / WebP / GIF / BMP / AVIF, up to 100 MB each",
    },
    rejectedItem: (name, reason) => `${name} (${reason})`,
    skipped: (count, list) =>
      `Skipped ${count} ${count === 1 ? "file" : "files"}: ${list}`,
    noImages: "Choose some images first.",
    summary: {
      downloadAll: (count) => `Download all as ZIP (${count})`,
    },
    zipName: (count) =>
      `dabang-resized-${count}-${count === 1 ? "image" : "images"}.zip`,
    queue: {
      processing: "Resizing",
      processingEllipsis: "Resizing…",
      failed: "Resize failed",
      downloadTitle: "Download resized image",
      downloadLabel: (filename) => `Download ${filename}`,
      retry: "Retry",
      remove: "Remove",
      change: (saved, percent) => `${saved ? "saved" : "grew"} ${percent}%`,
      clampedNote: "clamped to pixel limit",
      previewSelect: (filename) => `Preview ${filename}`,
    },
    preview: {
      ariaLabel: "Interactive resize preview",
      label: "Interactive preview",
      reset: "Reset size",
      originalTag: (width, height) => `Original ${width}×${height}`,
      hint: "Drag edges or corners to resize · Hold Shift to lock aspect ratio",
      draggingHud: (width, height, percent) =>
        `${width} × ${height} px · ${percent}%`,
      handleLabel: (handle) => `Drag ${handle.toUpperCase()} handle to resize`,
    },
    settings: {
      heading: "Resize settings",
      modeLabel: "Resize mode",
      modes: {
        exact: "Exact W×H",
        side: "Single side",
        percent: "Percentage",
      },
      quickPresets: "Quick sizes",
      presetLabels: {
        "square-1080": "1:1 Social",
        "portrait-3-4": "3:4 Portrait",
        "hd-16-9": "16:9 HD",
        "vertical-9-16": "9:16 Cover",
        "og-1200": "OG Share",
        "ecom-800": "E-com 800",
      },
      width: "Width",
      height: "Height",
      lockAspect: "Lock aspect ratio",
      swapDimensions: "Swap width and height",
      fitLabel: "Fit strategy",
      fits: {
        inside: {
          label: "Fit inside",
          hint: "Keep aspect ratio within W×H",
        },
        cover: {
          label: "Crop to fill",
          hint: "Exact W×H, centre-cropped",
        },
        pad: {
          label: "Pad to fit",
          hint: "Exact W×H, centred with margin",
        },
        stretch: {
          label: "Stretch",
          hint: "Exact W×H, ignore aspect",
        },
      },
      sideAxisLabel: "Constrain",
      sideAxes: {
        longest: "Longest side",
        width: "Width",
        height: "Height",
      },
      sideLengthLabel: "Target length",
      sideLengthHelp:
        "The other side is calculated automatically to keep each image's aspect ratio.",
      percentLabel: "Scale",
      percentHelp:
        "Scales both width and height proportionally for every image in the queue.",
      noUpscale: "Do not enlarge smaller images",
      noUpscaleHelp:
        "Keep original size when an image is already smaller than the target.",
      formatLabel: "Output format",
      formats: {
        source: "Keep original format",
        png: "PNG (lossless)",
        jpeg: "JPEG",
        webp: "WebP",
      },
      quality: "Quality",
      smaller: "Smaller",
      sharper: "Sharper",
      backgroundLabel: "Fill / pad colour",
      backgroundHelpPad:
        "Fills the margins around the image in Pad mode (and transparency when exporting JPEG).",
      backgroundHelpJpeg:
        "JPEG has no alpha channel — transparent regions will be flattened onto this colour.",
      transparentPad: "Transparent margins (PNG / WebP)",
      swatchLabels: {
        "#ffffff": "White",
        "#000000": "Black",
        "#f4f0e8": "Warm paper",
      },
      customColor: "Custom fill colour",
      localTitle: "Files never leave your device",
      localBody:
        "Resizing and encoding run inside a local Web Worker in your browser.",
      processingProgress: (done, total) => `Resizing ${done}/${total}`,
      start: (count) => (count > 0 ? `Resize (${count})` : "Resize"),
      clear: "Clear queue",
    },
    issues: {
      mode: "Unsupported resize mode.",
      width: (min, max) =>
        `Width must be a whole number from ${min} to ${max}.`,
      height: (min, max) =>
        `Height must be a whole number from ${min} to ${max}.`,
      fit: "Unsupported fit strategy.",
      sideAxis: "Unsupported axis selection.",
      sideLength: (min, max) =>
        `Target length must be a whole number from ${min} to ${max}.`,
      percent: (min, max) =>
        `Scale percentage must be a whole number from ${min}% to ${max}%.`,
      format: "Unsupported output format.",
      quality: (min, max) =>
        `Quality must be a whole number from ${min} to ${max}.`,
      background: "Fill colour must be a valid 6-digit hex colour.",
    },
    errors: {
      failed: "Couldn't resize this image. Try a different file or size.",
      decode:
        "This browser couldn't decode the source image. Try PNG, JPEG, or WebP.",
    },
    explainer: {
      label: "How it works",
      heading: "Three steps. No server.",
      steps: [
        {
          title: "Pick images",
          body: "Drop one or many images into the queue and preview target dimensions immediately.",
        },
        {
          title: "Resize locally",
          body: "A Web Worker scales, crops, or pads on an OffscreenCanvas with high-quality smoothing.",
        },
        {
          title: "Save",
          body: "Download resized images individually or pack the whole batch into a single ZIP.",
        },
      ],
    },
    footer: {
      product: "Dabang Local Image · Image Resize",
      stack: "OffscreenCanvas + libwebp",
    },
  },
  zh: {
    hero: {
      eyebrow: "本地优先图片工具",
      titleLine1: "图片尺寸修改，",
      titleLine2: "精确到每一个像素。",
      copy: "在浏览器本地批量修改图片尺寸：支持指定宽高、按宽/高/最长边或百分比缩放，提供等比适应、居中裁剪、留白补边与拉伸模式，默认保持原格式，零上传。",
      factsLabel: "产品特点",
      facts: {
        modes: { title: "3 种缩放模式", detail: "指定宽高 · 单边 · 百分比" },
        batch: { title: "目标尺寸预览", detail: "批量队列 + ZIP" },
        privacy: { title: "无上传请求", detail: "文件留在设备" },
      },
    },
    workspaceLabel: "图片尺寸修改工作区",
    dropZone: {
      title: "拖入需要修改尺寸的图片，可一次多张",
      hint: "支持 JPG / PNG / WebP / GIF / BMP / AVIF，单张最大 100 MB",
    },
    rejectedItem: (name, reason) => `${name}（${reason}）`,
    skipped: (count, list) => `已跳过 ${count} 个文件：${list}`,
    noImages: "请先选择图片。",
    summary: {
      downloadAll: (count) => `下载全部 ZIP（${count}）`,
    },
    zipName: (count) => `dabang-resized-${count}张.zip`,
    queue: {
      processing: "调整中",
      processingEllipsis: "调整中…",
      failed: "调整失败",
      downloadTitle: "下载修改后的图片",
      downloadLabel: (filename) => `下载 ${filename}`,
      retry: "重试",
      remove: "移除",
      change: (saved, percent) => `${saved ? "节省" : "增加"} ${percent}%`,
      clampedNote: "已按像素上限等比限制",
      previewSelect: (filename) => `预览 ${filename}`,
    },
    preview: {
      ariaLabel: "交互式尺寸预览",
      label: "实时拖拽预览",
      reset: "还原原尺寸",
      originalTag: (width, height) => `原图 ${width}×${height}`,
      hint: "拖动边框或四角调整尺寸 · 按住 Shift 等比缩放",
      draggingHud: (width, height, percent) =>
        `${width} × ${height} px · ${percent}%`,
      handleLabel: (handle) => `拖动 ${handle.toUpperCase()} 手柄调整尺寸`,
    },
    settings: {
      heading: "尺寸设置",
      modeLabel: "调整方式",
      modes: {
        exact: "指定宽高",
        side: "按单边",
        percent: "百分比",
      },
      quickPresets: "常用尺寸预设",
      presetLabels: {
        "square-1080": "1:1 方图",
        "portrait-3-4": "3:4 小红书",
        "hd-16-9": "16:9 横屏",
        "vertical-9-16": "9:16 竖屏",
        "og-1200": "分享封面",
        "ecom-800": "电商主图",
      },
      width: "宽度",
      height: "高度",
      lockAspect: "锁定宽高比",
      swapDimensions: "互换宽高",
      fitLabel: "适配方式",
      fits: {
        inside: {
          label: "等比限框",
          hint: "保持原比例，不超过目标宽高",
        },
        cover: {
          label: "裁剪填充",
          hint: "精确目标尺寸，居中裁切多余边",
        },
        pad: {
          label: "留白补边",
          hint: "精确目标尺寸，居中填充背景",
        },
        stretch: {
          label: "拉伸填满",
          hint: "精确目标尺寸，不锁定原比例",
        },
      },
      sideAxisLabel: "限定基准",
      sideAxes: {
        longest: "最长边",
        width: "按宽度",
        height: "按高度",
      },
      sideLengthLabel: "目标长度",
      sideLengthHelp: "另一边按每张图的原始比例自动计算，不会拉伸变形。",
      percentLabel: "缩放比例",
      percentHelp: "按相同百分比等比缩放队列中每一张图片的宽高。",
      noUpscale: "不放大比目标更小的原图",
      noUpscaleHelp: "原图本身已小于目标尺寸时，保持原尺寸不强行拉大。",
      formatLabel: "输出格式",
      formats: {
        source: "保持原格式",
        png: "PNG（无损）",
        jpeg: "JPEG",
        webp: "WebP",
      },
      quality: "输出质量",
      smaller: "更小",
      sharper: "更清晰",
      backgroundLabel: "背景 / 补边颜色",
      backgroundHelpPad:
        "补边模式下用于填充四周留白（导出 JPEG 时也会填充透明区域）。",
      backgroundHelpJpeg:
        "JPEG 不支持透明通道，原图的透明区域将填充为此背景色。",
      transparentPad: "补边保持透明（PNG / WebP）",
      swatchLabels: {
        "#ffffff": "纯白",
        "#000000": "纯黑",
        "#f4f0e8": "暖纸色",
      },
      customColor: "自定义填充色",
      localTitle: "文件不会离开设备",
      localBody: "所有缩放、裁剪与编码都在浏览器本地 Web Worker 中完成。",
      processingProgress: (done, total) => `正在调整 ${done}/${total}`,
      start: (count) => `开始调整${count > 0 ? `（${count}）` : ""}`,
      clear: "清空队列",
    },
    issues: {
      mode: "不支持的调整模式。",
      width: (min, max) => `宽度必须是 ${min} 到 ${max} 之间的整数。`,
      height: (min, max) => `高度必须是 ${min} 到 ${max} 之间的整数。`,
      fit: "不支持的适配方式。",
      sideAxis: "不支持的基准边选项。",
      sideLength: (min, max) => `目标长度必须是 ${min} 到 ${max} 之间的整数。`,
      percent: (min, max) => `缩放比例必须是 ${min}% 到 ${max}% 之间的整数。`,
      format: "不支持的输出格式。",
      quality: (min, max) => `输出质量必须是 ${min} 到 ${max} 之间的整数。`,
      background: "背景颜色必须是有效的 6 位十六进制色值。",
    },
    errors: {
      failed: "图片尺寸调整失败，请更换文件或目标尺寸重试。",
      decode: "当前浏览器无法解码该图片，请尝试 PNG、JPEG 或 WebP 格式。",
    },
    explainer: {
      label: "工作方式",
      heading: "只有三步，没有服务器。",
      steps: [
        {
          title: "拖入图片",
          body: "选择单张或批量图片加入队列，即时预览每张图调整后的目标像素。",
        },
        {
          title: "本地缩放",
          body: "Web Worker 使用 OffscreenCanvas 高质量重采样完成缩放、裁剪或补边。",
        },
        {
          title: "保存结果",
          body: "可单张下载，也可一键打包为 ZIP 保存到本地。",
        },
      ],
    },
    footer: {
      product: "Dabang Local Image · 图片尺寸修改",
      stack: "OffscreenCanvas + libwebp",
    },
  },
});
