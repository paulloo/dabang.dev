import { defineMessages, formatList } from "@repo/i18n";
import type { Mode } from "./modes/mode";

export type OutputKind =
  | "pages"
  | "reordered"
  | "edited"
  | "watermarked"
  | "numbered";

const pagesEn = (count: number): string =>
  count === 1 ? "1 page" : `${count} pages`;

/** File-name fragments. Only the parts we add are translated, never the user's own file name. */
export const fileNameMessages = defineMessages<{
  merged: string;
  split: string;
  images: string;
  stitched: string;
  page: (page: number) => string;
  outputs: Record<OutputKind, string>;
}>({
  en: {
    merged: "merged",
    split: "split",
    images: "images",
    stitched: "stitched",
    page: (page) => `page-${page}`,
    outputs: {
      pages: "pages",
      reordered: "reordered",
      edited: "edited",
      watermarked: "watermarked",
      numbered: "numbered",
    },
  },
  zh: {
    merged: "合并结果",
    split: "拆分",
    images: "图片",
    stitched: "拼接",
    page: (page) => `第${page}页`,
    outputs: {
      pages: "页面",
      reordered: "重排",
      edited: "已编辑",
      watermarked: "水印",
      numbered: "页码",
    },
  },
});

export type FileNameMessages = (typeof fileNameMessages)["en"];

export const shellMessages = defineMessages<{
  hero: { title: string; subtitle: string };
  tabsAria: string;
  modes: Record<Mode, string>;
  exportLabels: Record<Mode, string>;
  processing: string;
  rendering: (done: number, total: number) => string;
  loadingPanel: string;
  confirmSwitch: string;
  confirmRemove: string;
  clampedNotice: (count: number, dpi: number) => string;
  clampedStitchNotice: (dpi: number) => string;
  skipped: (items: readonly string[]) => string;
  skippedItem: (name: string, reason: string) => string;
  importZone: { title: string; hint: string };
  fileList: {
    reading: string;
    info: (pages: number, megabytes: string) => string;
    choose: (name: string) => string;
    moveUp: string;
    moveDown: string;
    remove: (name: string) => string;
  };
  thumb: { blank: string; failed: string };
}>({
  en: {
    hero: {
      title: "Merge, split, edit, watermark and number PDFs",
      subtitle:
        "Everything runs in your browser. Nothing is uploaded, and no network is used.",
    },
    tabsAria: "Tool mode",
    modes: {
      merge: "Merge",
      split: "Split / Extract",
      reorder: "Reorder / Delete",
      organize: "Edit pages",
      watermark: "Watermark",
      numbers: "Page numbers",
      image: "To images",
    },
    exportLabels: {
      merge: "Export merged PDF",
      split: "Export selected pages",
      reorder: "Export reordered PDF",
      organize: "Export edited PDF",
      watermark: "Export watermarked PDF",
      numbers: "Export numbered PDF",
      image: "Export images",
    },
    processing: "Processing…",
    rendering: (done, total) => `Rendering page ${done} of ${total}`,
    loadingPanel: "Loading options…",
    confirmSwitch: "Switching files will discard your page edits. Continue?",
    confirmRemove: "Removing this file will discard your page edits. Continue?",
    clampedNotice: (count, dpi) =>
      `${pagesEn(count)} exceeded the per-page pixel limit and ${count === 1 ? "was" : "were"} scaled down proportionally below ${dpi} DPI.`,
    clampedStitchNotice: (dpi) =>
      `The stitched image exceeded browser canvas limits and was scaled down proportionally below ${dpi} DPI.`,
    skipped: (items) => `Skipped: ${formatList(items, "en")}`,
    skippedItem: (name, reason) => `${name} (${reason})`,
    importZone: {
      title: "Drop or choose PDFs",
      hint: "Select multiple files, up to 100MB each",
    },
    fileList: {
      reading: "Reading…",
      info: (pages, megabytes) => `${pagesEn(pages)} · ${megabytes} MB`,
      choose: (name) => `Select ${name}`,
      moveUp: "Move up",
      moveDown: "Move down",
      remove: (name) => `Remove ${name}`,
    },
    thumb: { blank: "Blank page", failed: "Preview failed" },
  },
  zh: {
    hero: {
      title: "PDF 合并、拆分、编辑、水印与页码",
      subtitle: "所有文件只在浏览器本地处理，不上传、不联网。",
    },
    tabsAria: "处理模式",
    modes: {
      merge: "合并",
      split: "拆分 / 提取",
      reorder: "重排 / 删除",
      organize: "页面编辑",
      watermark: "水印",
      numbers: "页码",
      image: "转图片",
    },
    exportLabels: {
      merge: "导出合并结果",
      split: "导出所选页面",
      reorder: "导出重排结果",
      organize: "导出编辑结果",
      watermark: "导出加水印的 PDF",
      numbers: "导出加页码的 PDF",
      image: "导出图片",
    },
    processing: "处理中…",
    rendering: (done, total) => `正在渲染 ${done} / ${total} 页`,
    loadingPanel: "正在加载参数面板…",
    confirmSwitch: "切换文件会丢弃当前的页面编辑，继续吗？",
    confirmRemove: "移除该文件会丢弃当前的页面编辑，继续吗？",
    clampedNotice: (count, dpi) =>
      `有 ${count} 页超出单页像素上限，已按比例降到 ${dpi} DPI 以下导出。`,
    clampedStitchNotice: (dpi) =>
      `拼接后的图片尺寸超出浏览器画布上限，已按比例降到 ${dpi} DPI 以下导出。`,
    skipped: (items) => `已跳过：${items.join("、")}`,
    skippedItem: (name, reason) => `${name}（${reason}）`,
    importZone: {
      title: "拖入或选择 PDF",
      hint: "支持多选，单份最大 100MB",
    },
    fileList: {
      reading: "读取中…",
      info: (pages, megabytes) => `${pages} 页 · ${megabytes} MB`,
      choose: (name) => `选择 ${name}`,
      moveUp: "上移",
      moveDown: "下移",
      remove: (name) => `移除 ${name}`,
    },
    thumb: { blank: "空白页", failed: "预览失败" },
  },
});

export type ShellMessages = (typeof shellMessages)["en"];
