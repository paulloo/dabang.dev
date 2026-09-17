export type Mode =
  | "merge"
  | "split"
  | "reorder"
  | "organize"
  | "watermark"
  | "numbers"
  | "image";

export const MODES: readonly Mode[] = [
  "merge",
  "split",
  "reorder",
  "organize",
  "watermark",
  "numbers",
  "image",
];

export const MODE_LABELS: Record<Mode, string> = {
  merge: "合并",
  split: "拆分 / 提取",
  reorder: "重排 / 删除",
  organize: "页面编辑",
  watermark: "水印",
  numbers: "页码",
  image: "转图片",
};

export const EXPORT_LABELS: Record<Mode, string> = {
  merge: "导出合并结果",
  split: "导出所选页面",
  reorder: "导出重排结果",
  organize: "导出编辑结果",
  watermark: "导出加水印的 PDF",
  numbers: "导出加页码的 PDF",
  image: "导出图片",
};
