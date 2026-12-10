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
    outputMode: string;
    perPage: string;
    stitch: string;
    stitchDirection: string;
    vertical: string;
    horizontal: string;
    grid: string;
    gridLayout: string;
    gridColumns: string;
    gridRows: string;
    gridRowsAuto: string;
    gridSummary: (pages: number, cols: number, rows: number) => string;
    gridExpandedSummary: (
      pages: number,
      cols: number,
      effectiveRows: number,
    ) => string;
    stitchGap: string;
    stitchGapNone: string;
    stitchNote: string;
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
      outputMode: "Output layout",
      perPage: "One image per page (ZIP)",
      stitch: "Stitch into one image",
      stitchDirection: "Stitch layout",
      vertical: "Vertical (long image)",
      horizontal: "Horizontal (side by side)",
      grid: "Grid (rows × columns)",
      gridLayout: "Grid rows & columns",
      gridColumns: "Columns",
      gridRows: "Rows (optional)",
      gridRowsAuto: "Auto",
      gridSummary: (pages, cols, rows) =>
        `${pages} selected page(s) → ${cols} col × ${rows} row`,
      gridExpandedSummary: (pages, cols, effectiveRows) =>
        `${pages} selected pages exceed the chosen grid; rows will auto-expand to ${cols} col × ${effectiveRows} row so no page is dropped.`,
      stitchGap: "Page gap",
      stitchGapNone: "None (0 px)",
      stitchNote:
        "All selected pages are combined into one image in order and auto-scaled if they exceed browser canvas limits.",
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
      outputMode: "导出方式",
      perPage: "逐页导出（多页打包 ZIP）",
      stitch: "拼成一张图",
      stitchDirection: "拼接排版",
      vertical: "纵向长图",
      horizontal: "横向拼接",
      grid: "网格（几行几列）",
      gridLayout: "行列设置",
      gridColumns: "列数",
      gridRows: "行数（留空自动）",
      gridRowsAuto: "自动",
      gridSummary: (pages, cols, rows) =>
        `当前已选 ${pages} 页 → 排为 ${cols} 列 × ${rows} 行`,
      gridExpandedSummary: (pages, cols, effectiveRows) =>
        `当前已选 ${pages} 页超出所填行列容量，导出时将自动扩展为 ${cols} 列 × ${effectiveRows} 行（不丢页）。`,
      stitchGap: "页间距",
      stitchGapNone: "无缝（0 px）",
      stitchNote:
        "按所选页码顺序拼成单张图片；若总尺寸超过浏览器画布上限将自动等比缩放。",
      format: "输出格式",
      resolution: "分辨率",
      customDpi: "自定义 DPI",
      quality: (percent) => `画质 ${percent}%`,
      transparent: "保留透明背景",
      jpegNote: "JPEG 不支持透明通道，一律输出白底。",
    },
  },
});
