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
