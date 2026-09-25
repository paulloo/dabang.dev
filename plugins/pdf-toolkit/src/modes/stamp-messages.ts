import { defineMessages } from "@repo/i18n";
import type { NumberPosition } from "../lib/page-number-options";

export const stampMessages = defineMessages<{
  preview: {
    aria: (page: number) => string;
    caption: (page: number) => string;
    failed: string;
    generating: string;
  };
  watermark: { aria: string; note: string };
  numbers: {
    aria: string;
    position: string;
    positionAria: string;
    positions: Record<NumberPosition, string>;
    template: string;
    templateHint: (n: string, total: string) => string;
    startAt: string;
    fontSize: string;
    margin: string;
    color: string;
    note: string;
  };
}>({
  en: {
    preview: {
      aria: (page) => `Preview of page ${page}`,
      caption: (page) => `Page ${page} preview`,
      failed: "Preview failed",
      generating: "Generating preview…",
    },
    watermark: {
      aria: "Watermark options",
      note: "The watermark is laid over each page as a transparent image and shares presets with the image tools.",
    },
    numbers: {
      aria: "Page number options",
      position: "Position",
      positionAria: "Page number position",
      positions: {
        tl: "Top left",
        tc: "Top center",
        tr: "Top right",
        bl: "Bottom left",
        bc: "Bottom center",
        br: "Bottom right",
      },
      template: "Template",
      templateHint: (n, total) =>
        `${n} is the page number, ${total} is the last page number.`,
      startAt: "Start at",
      fontSize: "Font size (pt)",
      margin: "Margin (pt)",
      color: "Color",
      note: "Numbers made only of digits and Latin letters are written as selectable text; anything with Chinese is written as a high-resolution image.",
    },
  },
  zh: {
    preview: {
      aria: (page) => `第 ${page} 页预览`,
      caption: (page) => `第 ${page} 页预览`,
      failed: "预览失败",
      generating: "正在生成预览…",
    },
    watermark: {
      aria: "水印参数",
      note: "水印以透明图像叠加在页面最上层，与图片工具的预设通用。",
    },
    numbers: {
      aria: "页码参数",
      position: "位置",
      positionAria: "页码位置",
      positions: {
        tl: "左上",
        tc: "上中",
        tr: "右上",
        bl: "左下",
        bc: "下中",
        br: "右下",
      },
      template: "模板",
      templateHint: (n, total) => `${n} 为页码，${total} 为最后一个页码。`,
      startAt: "起始编号",
      fontSize: "字号（pt）",
      margin: "边距（pt）",
      color: "颜色",
      note: "页码只由数字与英文组成时写入为可选中的文字；含中文时以高清图片写入。",
    },
  },
});
