import { defineMessages, getMessages, type Locale } from "@repo/i18n";
import { localizeImageCoreError } from "@repo/image-core";
import { localizeRenderError } from "@repo/watermark-core/controls";
import type { WatermarkQueueItem } from "./lib/batch";
import { WORKER_ERRORS, type WorkerErrorKey } from "./worker-errors";

type Status = WatermarkQueueItem["status"];

type ImageWatermarkMessages = {
  title: string;
  intro: string;
  workspaceAria: string;
  controlsAria: string;
  dropTitle: string;
  dropHint: string;
  skipped: (entries: readonly string[]) => string;
  rejectedEntry: (name: string, reason: string) => string;
  outputFormat: string;
  keepFormat: string;
  clearQueue: string;
  exporting: (done: number, total: number) => string;
  exportOne: string;
  exportZip: (count: number) => string;
  status: Record<Status, string>;
  rendering: string;
  renderFailed: string;
  remove: (name: string) => string;
  exportFailed: string;
  allFailed: string;
  zipName: (count: number) => string;
  preview: {
    empty: string;
    aria: string;
    freeAria: string;
    freeHint: string;
  };
  legacyPresetName: string;
  workerErrors: Record<WorkerErrorKey, string>;
};

export const imageWatermarkMessages = defineMessages<ImageWatermarkMessages>({
  en: {
    title: "Batch image watermark",
    intro:
      "Add a text or logo watermark to many images at once with one set of settings, then download them as a ZIP. Your images never leave the browser.",
    workspaceAria: "Watermark workspace",
    controlsAria: "Watermark settings",
    dropTitle: "Drop images here, as many as you like",
    dropHint: "JPG / PNG / WebP, up to 100 MB each",
    skipped: (entries) => `Skipped: ${entries.join(", ")}`,
    rejectedEntry: (name, reason) => `${name} (${reason})`,
    outputFormat: "Output format",
    keepFormat: "Keep original format",
    clearQueue: "Clear queue",
    exporting: (done, total) => `Exporting ${done}/${total}`,
    exportOne: "Export image",
    exportZip: (count) => `Export ZIP (${count})`,
    status: {
      pending: "Pending",
      processing: "Rendering…",
      done: "Done",
      error: "Failed",
    },
    rendering: "Rendering",
    renderFailed: "Render failed",
    remove: (name) => `Remove ${name}`,
    exportFailed: "Export failed. Please try again.",
    allFailed: "Every export failed. Check the errors and try again.",
    zipName: (count) =>
      `watermark-${count}-${count === 1 ? "image" : "images"}.zip`,
    preview: {
      empty: "Pick an image to preview the watermark",
      aria: "Watermark preview",
      freeAria:
        "Watermark preview. Drag or use the arrow keys to move the watermark",
      freeHint: "Drag or use the arrow keys to move the watermark",
    },
    legacyPresetName: "My watermark",
    // Same strings the worker throws, so English needs no mapping.
    workerErrors: { ...WORKER_ERRORS },
  },
  zh: {
    title: "批量图片加水印",
    intro:
      "为多张图片添加文字或 Logo 水印，一套参数批量应用，打包为 ZIP 下载。图片全程留在浏览器内，不会上传。",
    workspaceAria: "水印工作区",
    controlsAria: "水印参数",
    dropTitle: "拖入图片，可一次多张",
    dropHint: "支持 JPG / PNG / WebP，单张最大 100 MB",
    skipped: (entries) => `已跳过：${entries.join("、")}`,
    rejectedEntry: (name, reason) => `${name}（${reason}）`,
    outputFormat: "输出格式",
    keepFormat: "保持原格式",
    clearQueue: "清空队列",
    exporting: (done, total) => `导出中 ${done}/${total}`,
    exportOne: "导出图片",
    exportZip: (count) => `批量导出 ZIP（${count}）`,
    status: {
      pending: "待处理",
      processing: "渲染中…",
      done: "已完成",
      error: "失败",
    },
    rendering: "渲染中",
    renderFailed: "渲染失败",
    remove: (name) => `移除 ${name}`,
    exportFailed: "导出失败，请重试。",
    allFailed: "全部导出失败，请检查错误后重试。",
    zipName: (count) => `watermark-${count}张.zip`,
    preview: {
      empty: "选择一张图片开始预览水印效果",
      aria: "水印预览",
      freeAria: "水印预览，可拖拽或用方向键调整位置",
      freeHint: "拖拽或用方向键调整水印位置",
    },
    legacyPresetName: "我的水印",
    workerErrors: {
      renderFailed: "水印渲染失败，请重试。",
    },
  },
});

const WORKER_ERROR_KEYS = Object.keys(WORKER_ERRORS) as WorkerErrorKey[];

/**
 * Translates an error relayed from the worker (always English) into the given
 * or current locale. Unknown text passes through unchanged.
 */
export function localizeError(message: string, locale?: Locale): string {
  const key = WORKER_ERROR_KEYS.find((k) => WORKER_ERRORS[k] === message);
  if (key) return getMessages(imageWatermarkMessages, locale).workerErrors[key];
  return localizeRenderError(localizeImageCoreError(message, locale), locale);
}
