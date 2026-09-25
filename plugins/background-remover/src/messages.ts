import { defineMessages, formatList, type Locale } from "@repo/i18n";
import { localizeModelError } from "@repo/model-core";
import { bgErrorKeyOf, type BgErrorKey } from "./errors";

export type SkippedFile = { name: string; reason: string };

export const bgMessages = defineMessages<{
  errors: Record<BgErrorKey, string>;
  skippedEntry: (name: string, reason: string) => string;
  skipped: (list: string) => string;
  gpuFallback: (reason: string) => string;
  unknownReason: string;
  webGpuOk: string;
  heroTitle: string;
  heroBody: (sizeMb: number) => string;
  segmentationModel: string;
  cache: { cached: string; missing: string; checking: string };
  loadCached: string;
  downloadAndLoad: string;
  cancelDownload: string;
  clearModel: string;
  dropTitle: string;
  dropHint: string;
  original: string;
  result: string;
  processing: string;
  waiting: string;
  pending: string;
  download: string;
  remove: (name: string) => string;
  background: string;
  transparent: string;
  solid: string;
  backgroundColor: string;
  format: string;
  start: (count: number) => string;
  downloadZip: (count: number) => string;
  outputSuffix: string;
  zipName: string;
}>({
  en: {
    errors: {
      canvasUnsupported:
        "This browser doesn't support the image-processing canvas.",
      capabilityPending: "Still checking what this device can do.",
      notLoaded: "The model isn't loaded yet.",
      maskFormat: "The model returned an unsupported mask format.",
      outOfMemory:
        "Out of GPU memory. Close other tabs or try a smaller image.",
      inferenceFailed: "Local inference failed. Please try again.",
      invalidPixels: "Invalid image pixel dimensions.",
      invalidPreprocess: "Invalid model preprocessing config.",
      invalidMask: "Invalid model mask size.",
      invalidColor: "Invalid background color.",
      invalidComposite: "Image and mask sizes don't match.",
      processingFailed: "Processing failed. Please try again.",
    },
    skippedEntry: (name, reason) => `${name} (${reason})`,
    skipped: (list) => `Skipped: ${list}`,
    gpuFallback: (reason) =>
      `WebGPU couldn't run this model, so it fell back to the CPU — processing will be noticeably slower. Reason: ${reason}`,
    unknownReason: "unknown",
    webGpuOk: "WebGPU is available — inference runs on your GPU.",
    heroTitle: "Remove backgrounds locally. No uploads.",
    heroBody: (sizeMb) =>
      `One-time ~${sizeMb} MB model download; after that, make transparent cutouts and white-background product shots offline.`,
    segmentationModel: "Segmentation model",
    cache: {
      cached: "Cached",
      missing: "Not downloaded",
      checking: "Checking",
    },
    loadCached: "Load local model",
    downloadAndLoad: "Download and load model",
    cancelDownload: "Cancel download",
    clearModel: "Delete downloaded model",
    dropTitle: "Drop or choose images",
    dropHint: "JPEG · PNG · WebP, batch supported",
    original: "Original",
    result: "Background removed",
    processing: "Processing…",
    waiting: "Waiting",
    pending: "Pending",
    download: "Download",
    remove: (name) => `Remove ${name}`,
    background: "Background",
    transparent: "Transparent",
    solid: "Solid color",
    backgroundColor: "Background color",
    format: "Format",
    start: (count) => `Remove backgrounds (${count})`,
    downloadZip: (count) => `Download ZIP (${count})`,
    outputSuffix: "-no-bg",
    zipName: "background-removed.zip",
  },
  zh: {
    errors: {
      canvasUnsupported: "当前浏览器不支持图片处理画布",
      capabilityPending: "正在检测设备能力",
      notLoaded: "模型尚未加载",
      maskFormat: "模型返回了不支持的遮罩格式",
      outOfMemory: "显存不足，请尝试关闭其他标签页，或改用较小的图片。",
      inferenceFailed: "本地推理失败，请重试。",
      invalidPixels: "图片像素尺寸无效",
      invalidPreprocess: "模型预处理配置无效",
      invalidMask: "模型遮罩尺寸无效",
      invalidColor: "背景颜色无效",
      invalidComposite: "图片或遮罩尺寸无效",
      processingFailed: "处理失败，请重试。",
    },
    skippedEntry: (name, reason) => `${name}（${reason}）`,
    skipped: (list) => `已跳过：${list}`,
    gpuFallback: (reason) =>
      `WebGPU 无法运行该模型，已回退到 CPU 模式，处理会明显变慢。原因：${reason}`,
    unknownReason: "未知",
    webGpuOk: "WebGPU 可用，推理在显卡中运行。",
    heroTitle: "本地抠图，图片不上传",
    heroBody: (sizeMb) =>
      `仅首次下载约 ${sizeMb} MB 模型；之后可离线处理透明图与电商白底图。`,
    segmentationModel: "分割模型",
    cache: { cached: "已缓存", missing: "未下载", checking: "检查中" },
    loadCached: "加载本地模型",
    downloadAndLoad: "下载并加载模型",
    cancelDownload: "取消下载",
    clearModel: "清除已下载模型",
    dropTitle: "拖入或选择图片",
    dropHint: "JPEG · PNG · WebP，支持批量",
    original: "原图",
    result: "抠图结果",
    processing: "处理中…",
    waiting: "等待处理",
    pending: "待处理",
    download: "下载",
    remove: (name) => `移除 ${name}`,
    background: "背景",
    transparent: "透明",
    solid: "纯色",
    backgroundColor: "背景颜色",
    format: "格式",
    start: (count) => `开始抠图 (${count})`,
    downloadZip: (count) => `下载 ZIP (${count})`,
    outputSuffix: "-无背景",
    zipName: "抠图结果.zip",
  },
});

export type BgMessages = (typeof bgMessages)["en"];

/** Turns a stored error code / raw message into text for the given locale. */
export function describeError(
  message: string,
  m: BgMessages,
  locale: Locale,
): string {
  const key = bgErrorKeyOf(message);
  if (key) return m.errors[key];
  return localizeModelError(message, locale) || m.errors.processingFailed;
}

export function describeSkipped(
  files: readonly SkippedFile[],
  m: BgMessages,
  locale: Locale,
): string {
  const entries = files.map(({ name, reason }) => m.skippedEntry(name, reason));
  return m.skipped(formatList(entries, locale));
}
