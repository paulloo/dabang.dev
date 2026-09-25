import { defineMessages, getMessages } from "@repo/i18n";
import type { Locale } from "@repo/i18n";
import { IMAGE_CORE_ERRORS, type ImageCoreErrorCode } from "./io/errors";

/** What the failure note in the batch summary counts. */
export type BatchNoun = "image" | "file";

export const imageCoreMessages = defineMessages<{
  validation: {
    webType: string;
    webSize: string;
    wideType: string;
    wideSize: string;
  };
  errors: Record<ImageCoreErrorCode, string>;
  summary: {
    succeeded: string;
    before: string;
    after: string;
    saved: string;
    grew: string;
    failedNote: (count: number, noun: BatchNoun) => string;
  };
  dropZone: {
    title: string;
    choose: string;
    moreTitle: string;
    selected: (count: number, multiple: boolean) => string;
  };
}>({
  en: {
    validation: {
      webType: "Only JPEG, PNG and WebP are supported",
      webSize: "File is over the 100 MB limit",
      wideType: "Unsupported format",
      wideSize: "Over 100 MB",
    },
    errors: { ...IMAGE_CORE_ERRORS },
    summary: {
      succeeded: "Done",
      before: "Before",
      after: "After",
      saved: "Saved",
      grew: "Grew",
      failedNote: (count, noun) =>
        `${count} ${noun}${count === 1 ? "" : "s"} failed — retry ${count === 1 ? "it" : "them"} individually.`,
    },
    dropZone: {
      title: "Drop images here — several at once is fine",
      choose: "Choose images",
      moreTitle: "Add more images",
      selected: (count, multiple) =>
        `${count} ${count === 1 ? "image" : "images"} selected${multiple ? " · multi-select supported" : ""}`,
    },
  },
  zh: {
    validation: {
      webType: "仅支持 JPEG、PNG、WebP",
      webSize: "文件超过 100MB 上限",
      wideType: "格式不支持",
      wideSize: "超过 100 MB",
    },
    errors: {
      noCanvas: "当前浏览器不支持图片处理画布",
      unsupportedOutput: "当前浏览器不支持该输出格式，请改用 PNG 或 JPEG。",
      unreadableSize: "无法读取图片尺寸，该文件可能已损坏。",
      invalidSize: "图片尺寸无效。",
      pixelMismatch: "像素数据与图片尺寸不匹配。",
    },
    summary: {
      succeeded: "成功",
      before: "处理前",
      after: "处理后",
      saved: "节省",
      grew: "增加",
      failedNote: (count, noun) =>
        `${count} ${noun === "file" ? "个" : "张"}处理失败，可单独重试。`,
    },
    dropZone: {
      title: "拖入图片，可一次多张",
      choose: "选择图片",
      moreTitle: "继续添加图片",
      selected: (count, multiple) =>
        `已选 ${count} 张${multiple ? " · 支持一次多选" : ""}`,
    },
  },
});

const ERROR_CODES = Object.keys(IMAGE_CORE_ERRORS) as ImageCoreErrorCode[];

/**
 * Translates an error message thrown by image-core's worker-safe modules into
 * the current locale. Workers always throw the English text, so callers on the
 * main thread pass `error.message` through here; unknown messages come back
 * unchanged.
 */
export function localizeImageCoreError(
  message: string,
  locale?: Locale,
): string {
  const code = ERROR_CODES.find((key) => IMAGE_CORE_ERRORS[key] === message);
  return code ? getMessages(imageCoreMessages, locale).errors[code] : message;
}
