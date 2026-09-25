import { defineMessages } from "@repo/i18n";
import type { Mode, SettingsField } from "./lib/adjust-options";

type Fact = { title: string; detail: string };

export type ImageAdjustMessages = {
  hero: {
    titleLine1: string;
    titleLine2: string;
    copy: string;
    factsLabel: string;
    facts: { live: Fact; filters: Fact; privacy: Fact };
  };
  workspaceLabel: string;
  previewLabel: string;
  rendering: string;
  dropZone: { title: string; hint: string };
  rejected: (name: string, reason: string) => string;
  clampedNote: string;
  compare: string;
  replace: string;
  asideLabel: string;
  modeLabel: string;
  modes: Record<Mode, string>;
  /** Appended to the exported filename. */
  fileSuffix: Record<Mode, string>;
  sliders: {
    blurRadius: string;
    sharpenRadius: string;
    amount: string;
    threshold: string;
    thresholdHint: string;
    quality: string;
  };
  exportFormat: string;
  processing: string;
  exportImage: string;
  exportNote: (maxSide: number) => string;
  fieldErrors: Record<SettingsField, (min: number, max: number) => string>;
  errors: { failed: string; noImage: string; retry: string };
};

export const imageAdjustMessages = defineMessages<ImageAdjustMessages>({
  en: {
    hero: {
      titleLine1: "Blur and sharpen,",
      titleLine2: "exactly as you see it.",
      copy: "Drag a slider to preview Gaussian blur or unsharp masking live, then export at full resolution. Your image never leaves the browser.",
      factsLabel: "Highlights",
      facts: {
        live: { title: "Live preview", detail: "Computed in a Worker" },
        filters: {
          title: "Gaussian blur / sharpen",
          detail: "Separable box approximation",
        },
        privacy: {
          title: "No upload requests",
          detail: "Files stay on device",
        },
      },
    },
    workspaceLabel: "Image adjust workspace",
    previewLabel: "Adjustment preview",
    rendering: "Rendering",
    dropZone: {
      title: "Drop an image here",
      hint: "JPG / PNG / WebP, up to 100 MB",
    },
    rejected: (name, reason) => `${name}: ${reason}`,
    clampedNote:
      " · Over the pixel limit — export will be scaled down proportionally",
    compare: "Hold to compare",
    replace: "Change image",
    asideLabel: "Adjustment settings",
    modeLabel: "Adjustment mode",
    modes: { blur: "Blur", sharpen: "Sharpen" },
    fileSuffix: { blur: "-blurred", sharpen: "-sharpened" },
    sliders: {
      blurRadius: "Blur radius",
      sharpenRadius: "Sharpen radius",
      amount: "Amount",
      threshold: "Threshold",
      thresholdHint:
        "Raise the threshold to avoid amplifying noise in flat areas",
      quality: "Quality",
    },
    exportFormat: "Export format",
    processing: "Processing…",
    exportImage: "Export image",
    exportNote: (maxSide) =>
      `Export is recomputed at full resolution; the preview is a proxy capped at ${maxSide}px on the longest side.`,
    fieldErrors: {
      blurRadius: (min, max) => `Blur radius must be between ${min} and ${max}`,
      sharpenRadius: (min, max) =>
        `Sharpen radius must be between ${min} and ${max}`,
      sharpenAmount: (min, max) =>
        `Sharpen amount must be between ${min} and ${max}`,
      threshold: (min, max) => `Threshold must be between ${min} and ${max}`,
    },
    errors: {
      failed: "Couldn't process this image. Try a different one.",
      noImage: "Choose an image first.",
      retry: "Something went wrong. Please try again.",
    },
  },
  zh: {
    hero: {
      titleLine1: "模糊与锐化，",
      titleLine2: "所见即所得。",
      copy: "拖动滑杆即时预览高斯模糊与反锐化遮罩效果，确认后按原分辨率导出。图片全程留在浏览器内，不会上传。",
      factsLabel: "产品特点",
      facts: {
        live: { title: "实时预览", detail: "Worker 内计算" },
        filters: { title: "高斯模糊 / 锐化", detail: "可分离盒式近似" },
        privacy: { title: "无上传请求", detail: "文件留在设备" },
      },
    },
    workspaceLabel: "图片调整工作区",
    previewLabel: "调整效果预览",
    rendering: "渲染中",
    dropZone: {
      title: "拖入一张图片",
      hint: "支持 JPG / PNG / WebP，单张最大 100 MB",
    },
    rejected: (name, reason) => `${name}：${reason}`,
    clampedNote: " · 超出像素上限，导出将等比缩小",
    compare: "按住对比原图",
    replace: "换一张",
    asideLabel: "调整参数",
    modeLabel: "调整模式",
    modes: { blur: "模糊", sharpen: "锐化" },
    fileSuffix: { blur: "-模糊", sharpen: "-锐化" },
    sliders: {
      blurRadius: "模糊半径",
      sharpenRadius: "锐化半径",
      amount: "强度",
      threshold: "阈值",
      thresholdHint: "提高阈值可避免平坦区域的噪点被放大",
      quality: "质量",
    },
    exportFormat: "导出格式",
    processing: "处理中…",
    exportImage: "导出图片",
    exportNote: (maxSide) =>
      `导出按原图分辨率重新计算，预览仅为最长边 ${maxSide}px 的代理图。`,
    fieldErrors: {
      blurRadius: (min, max) => `模糊半径需在 ${min} 到 ${max} 之间`,
      sharpenRadius: (min, max) => `锐化半径需在 ${min} 到 ${max} 之间`,
      sharpenAmount: (min, max) => `锐化强度需在 ${min} 到 ${max} 之间`,
      threshold: (min, max) => `阈值需在 ${min} 到 ${max} 之间`,
    },
    errors: {
      failed: "图片处理失败，请换一张图片重试。",
      noImage: "请先选择一张图片。",
      retry: "处理失败，请重试。",
    },
  },
});
