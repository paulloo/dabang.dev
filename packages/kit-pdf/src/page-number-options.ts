/** @file 页码参数：类型、默认值、校验与编号规则（spec 015 FR-011 ~ FR-013）。 */

import type { PdfError } from "./errors";

export const NUMBER_POSITIONS = ["tl", "tc", "tr", "bl", "bc", "br"] as const;
export type NumberPosition = (typeof NUMBER_POSITIONS)[number];

export type PageNumberOptions = {
  position: NumberPosition;
  /** 必须包含 `{n}`；可含 `{total}`。 */
  template: string;
  startAt: number;
  /** pt */
  fontSize: number;
  /** pt，距页面可见边缘 */
  margin: number;
  /** `#rrggbb` */
  color: string;
};

export const PAGE_NUMBER_LIMITS = {
  templateLength: 40,
  startAt: { min: 0, max: 9999 },
  fontSize: { min: 6, max: 48 },
  margin: { min: 0, max: 144 },
} as const;

export const DEFAULT_PAGE_NUMBER_OPTIONS: PageNumberOptions = {
  position: "bc",
  template: "{n} / {total}",
  startAt: 1,
  fontSize: 10,
  margin: 24,
  color: "#333333",
};

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function inRange(
  value: number,
  { min, max }: { min: number; max: number },
): boolean {
  return Number.isFinite(value) && value >= min && value <= max;
}

/** 返回第一条错误；合法时返回 null。 */
export function validatePageNumberOptions(
  options: PageNumberOptions,
): PdfError | null {
  const limits = PAGE_NUMBER_LIMITS;
  if (!options.template.includes("{n}")) return { code: "templateMissingN" };
  if (options.template.length > limits.templateLength) {
    return { code: "templateTooLong", max: limits.templateLength };
  }
  if (
    !Number.isInteger(options.startAt) ||
    !inRange(options.startAt, limits.startAt)
  ) {
    return { code: "startAtRange", ...limits.startAt };
  }
  if (!inRange(options.fontSize, limits.fontSize))
    return { code: "fontSizeRange", ...limits.fontSize };
  if (!inRange(options.margin, limits.margin))
    return { code: "marginRange", ...limits.margin };
  if (!HEX_COLOR.test(options.color)) return { code: "colorFormat" };
  return null;
}

export function formatPageNumber(
  template: string,
  number: number,
  total: number,
): string {
  return template
    .replaceAll("{n}", String(number))
    .replaceAll("{total}", String(total));
}

export type NumberedPages = {
  entries: { page: number; number: number }[];
  /** 最后一个编号（FR-012）。 */
  total: number;
};

export function numberPages(
  pages: readonly number[],
  startAt: number,
): NumberedPages {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  return {
    entries: sorted.map((page, index) => ({ page, number: startAt + index })),
    total: startAt + sorted.length - 1,
  };
}

export function parseHexColor(hex: string): {
  r: number;
  g: number;
  b: number;
} {
  const channel = (offset: number) =>
    parseInt(hex.slice(offset, offset + 2), 16) / 255;
  return { r: channel(1), g: channel(3), b: channel(5) };
}
