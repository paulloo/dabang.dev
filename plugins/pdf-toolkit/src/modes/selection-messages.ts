import { defineMessages } from "@repo/i18n";

export const selectionMessages = defineMessages<{
  range: {
    label: string;
    placeholder: string;
    groupingLegend: string;
    single: string;
    perRange: string;
    gridAria: string;
    pageAria: (page: number) => string;
    previewUnavailable: string;
    notes: { image: string; stamp: string; copy: string };
  };
  image: {
    format: string;
    resolution: string;
    customDpi: string;
    quality: (percent: number) => string;
    transparent: string;
    jpegNote: string;
  };
}>({
  en: {
    range: {
      label: "Page range",
      placeholder: "e.g. 1,5-12,30-",
      groupingLegend: "Output",
      single: "One combined file",
      perRange: "One file per range",
      gridAria: "Page selection",
      pageAria: (page) => `Page ${page}`,
      previewUnavailable:
        "Previews aren't available, but you can still work by page number.",
      notes: {
        image:
          "Exporting to images drops the text layer, so the result can't be searched or copied.",
        stamp:
          "Watermarks and page numbers are drawn on top of the selected pages.",
        copy: "Bookmarks, outlines and other document-level structure may not be kept when pages are copied.",
      },
    },
    image: {
      format: "Output format",
      resolution: "Resolution",
      customDpi: "Custom DPI",
      quality: (percent) => `Quality ${percent}%`,
      transparent: "Keep transparent background",
      jpegNote: "JPEG has no transparency, so the background is always white.",
    },
  },
  zh: {
    range: {
      label: "页码范围",
      placeholder: "例如：1,5-12,30-",
      groupingLegend: "导出方式",
      single: "合并为一份",
      perRange: "每个范围一份",
      gridAria: "页码选择",
      pageAria: (page) => `第 ${page} 页`,
      previewUnavailable: "无法生成预览，仍可按页码操作。",
      notes: {
        image: "导出为图片会丢失文字层，结果无法再检索或复制文本。",
        stamp: "水印与页码会叠加在所选页面的最上层。",
        copy: "复制页面时，书签、大纲等文档级结构可能不会保留。",
      },
    },
    image: {
      format: "输出格式",
      resolution: "分辨率",
      customDpi: "自定义 DPI",
      quality: (percent) => `画质 ${percent}%`,
      transparent: "保留透明背景",
      jpegNote: "JPEG 不支持透明通道，一律输出白底。",
    },
  },
});
