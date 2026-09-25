import { defineMessages, getMessages, type Locale } from "@repo/i18n";
import { localizeImageCoreError } from "@repo/image-core";
import { localizeModelError } from "@repo/model-core";
import { FACE_ERRORS, type FaceErrorKey } from "./lib/face-dispatch";
import type { Effect, Shape } from "./lib/regions";
import { WORKER_ERRORS, type WorkerErrorKey } from "./lib/worker-dispatch";
import type { MosaicTool } from "./RegionCanvas";

/** Sentinel stored when a non-Error was thrown; `localizeError` renders it per locale. */
export const GENERIC_ERROR = "Something went wrong. Please try again.";

type ImageMosaicMessages = {
  title: string;
  intro: string;
  workspaceAria: string;
  controlsAria: string;
  dropTitle: string;
  dropHint: string;
  rejected: (name: string, reason: string) => string;
  clampedNote: string;
  detectFaces: string;
  detecting: string;
  downloadingModel: string;
  downloadingPct: (percent: number) => string;
  downloadedAmount: (amount: string) => string;
  faceConfirm: string;
  noFaces: string;
  undo: string;
  undoTitle: string;
  redo: string;
  redoTitle: string;
  compare: string;
  replace: string;
  toolsAria: string;
  tools: Record<MosaicTool, string>;
  brushSize: string;
  exportFormat: string;
  quality: string;
  processing: string;
  exportImage: string;
  irreversibleNote: { before: string; emphasis: string; after: string };
  metadataNote: { text: string; link: string; end: string };
  canvas: {
    empty: string;
    regionAria: (effect: string) => string;
    brushHint: string;
    effects: Record<Effect, string>;
  };
  list: {
    brushNotice: string;
    empty: string;
    shapes: Record<Shape["kind"], string>;
    radius: (px: number) => string;
    effect: string;
    effects: Record<Effect, string>;
    strength: string;
    color: string;
    deleteRegion: (index: number) => string;
  };
  workerErrors: Record<WorkerErrorKey, string>;
  faceErrors: Record<FaceErrorKey, string>;
  genericError: string;
};

export const imageMosaicMessages = defineMessages<ImageMosaicMessages>({
  en: {
    title: "Image Redact",
    intro:
      "Box or brush over anything you want hidden, then pixelate, blur, or block it out. Everything runs on this device; your image is never uploaded.",
    workspaceAria: "Redaction workspace",
    controlsAria: "Redaction settings",
    dropTitle: "Drop an image here",
    dropHint: "JPG / PNG / WebP, up to 100 MB",
    rejected: (name, reason) => `${name}: ${reason}`,
    clampedNote:
      " · Over the pixel limit; the export will be scaled down proportionally",
    detectFaces: "Detect faces",
    detecting: "Detecting…",
    downloadingModel: "Downloading model…",
    downloadingPct: (percent) => `Downloading model… ${percent}%`,
    downloadedAmount: (amount) => `Downloaded ${amount}`,
    faceConfirm:
      "Face detection needs a one-time 227 KB model download, then works fully offline. Redacting itself never needs the network.",
    noFaces: "No faces detected. You can box them manually.",
    undo: "Undo",
    undoTitle: "Undo (Ctrl+Z)",
    redo: "Redo",
    redoTitle: "Redo (Ctrl+Shift+Z)",
    compare: "Hold to compare",
    replace: "Change image",
    toolsAria: "Tools",
    tools: { select: "Select", rect: "Box", brush: "Brush" },
    brushSize: "Brush size",
    exportFormat: "Export format",
    quality: "Quality",
    processing: "Processing…",
    exportImage: "Export image",
    irreversibleNote: {
      before: "Only ",
      emphasis: "solid blocks",
      after:
        " are irreversible. Pixelation and blur leave traces behind, and small text in particular can sometimes be recovered. Use a solid block for anything sensitive.",
    },
    metadataNote: {
      text: "Exporting also strips EXIF and other metadata. To clean metadata without changing the picture, use ",
      link: "Image Privacy",
      end: ".",
    },
    canvas: {
      empty: "Pick an image to start redacting",
      regionAria: (effect) => `Redacted area, ${effect}`,
      brushHint:
        "Brushed areas can only be selected, changed, or deleted in the list below; they can't be dragged on the canvas",
      effects: { mosaic: "pixelate", blur: "blur", solid: "solid block" },
    },
    list: {
      brushNotice:
        "Brushed areas can't be dragged on the image. Delete one here and brush again.",
      empty: "No redacted areas yet. Box or brush over the image to add one.",
      shapes: { rect: "Box", stroke: "Brushed area" },
      radius: (px) => `Radius ${px}px`,
      effect: "Effect",
      effects: { mosaic: "Pixelate", blur: "Blur", solid: "Solid block" },
      strength: "Strength",
      color: "Color",
      deleteRegion: (index) => `Delete area ${index}`,
    },
    // Same strings the workers throw, so English needs no mapping.
    workerErrors: { ...WORKER_ERRORS },
    faceErrors: { ...FACE_ERRORS },
    genericError: GENERIC_ERROR,
  },
  zh: {
    title: "图片打码",
    intro:
      "框选或涂抹要遮住的区域，马赛克、模糊或纯色遮盖任选，处理全程在本机完成，图片不会上传。",
    workspaceAria: "打码工作区",
    controlsAria: "打码参数",
    dropTitle: "拖入一张图片",
    dropHint: "支持 JPG / PNG / WebP，单张最大 100 MB",
    rejected: (name, reason) => `${name}：${reason}`,
    clampedNote: " · 超出像素上限，导出将等比缩小",
    detectFaces: "自动识别人脸",
    detecting: "识别中…",
    downloadingModel: "下载模型中…",
    downloadingPct: (percent) => `下载模型中…${percent}%`,
    downloadedAmount: (amount) => `已下载 ${amount}`,
    faceConfirm:
      "自动识别人脸需要一次性下载 227 KB 的模型，之后完全离线。打码本身不需要联网。",
    noFaces: "没有识别到人脸，可以手动框选。",
    undo: "撤销",
    undoTitle: "撤销（Ctrl+Z）",
    redo: "重做",
    redoTitle: "重做（Ctrl+Shift+Z）",
    compare: "按住对比原图",
    replace: "换一张",
    toolsAria: "工具",
    tools: { select: "选择", rect: "矩形", brush: "笔刷" },
    brushSize: "笔刷粗细",
    exportFormat: "导出格式",
    quality: "质量",
    processing: "处理中…",
    exportImage: "导出图片",
    irreversibleNote: {
      before: "只有",
      emphasis: "纯色块",
      after:
        "是不可逆的。马赛克与模糊仍保留残余信息，对小字号文字尤其可能被复原——遮盖敏感信息请用纯色块。",
    },
    metadataNote: {
      text: "导出会顺带清除原图的 EXIF 等元数据。若只想清理元数据而不改动画面，请用",
      link: "图片隐私清理",
      end: "。",
    },
    canvas: {
      empty: "选择一张图片开始打码",
      regionAria: (effect) => `遮盖区域，${effect}`,
      brushHint:
        "画笔涂抹的区域只能在下方列表里选中、改效果或删除，不支持在画布上拖动",
      effects: { mosaic: "马赛克", blur: "模糊", solid: "纯色遮盖" },
    },
    list: {
      brushNotice: "涂抹区域不能在画面上拖动，可在此处删除后重新涂抹。",
      empty: "还没有遮盖区域，框选或涂抹图片来添加一个。",
      shapes: { rect: "矩形区域", stroke: "涂抹区域" },
      radius: (px) => `半径 ${px}px`,
      effect: "效果",
      effects: { mosaic: "马赛克", blur: "模糊", solid: "纯色块" },
      strength: "强度",
      color: "颜色",
      deleteRegion: (index) => `删除第 ${index} 个区域`,
    },
    workerErrors: {
      processFailed: "图片处理失败，请换一张图片重试。",
      noImage: "请先选择一张图片。",
    },
    faceErrors: {
      failed: "人脸识别失败，请重试或手动框选。",
      noBackend: "当前浏览器不支持本地人脸识别引擎，请手动框选。",
      outOfMemory:
        "内存不足，无法完成人脸识别，请关闭其他标签页后重试，或手动框选。",
    },
    genericError: "处理失败，请重试。",
  },
});

function findKey<K extends string>(
  table: Readonly<Record<K, string>>,
  message: string,
): K | null {
  const keys = Object.keys(table) as K[];
  return keys.find((key) => table[key] === message) ?? null;
}

/**
 * Translates an error relayed from either worker (they always speak English)
 * into the given or current locale. Unknown text passes through unchanged.
 */
export function localizeError(message: string, locale?: Locale): string {
  const m = getMessages(imageMosaicMessages, locale);
  if (message === GENERIC_ERROR) return m.genericError;
  const workerKey = findKey(WORKER_ERRORS, message);
  if (workerKey) return m.workerErrors[workerKey];
  const faceKey = findKey(FACE_ERRORS, message);
  if (faceKey) return m.faceErrors[faceKey];
  return localizeModelError(localizeImageCoreError(message, locale), locale);
}
