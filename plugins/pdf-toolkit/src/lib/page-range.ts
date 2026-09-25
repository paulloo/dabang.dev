import type { PdfError } from "./errors";

export type PageRangeToken = { raw: string; start: number; end: number };

export type PageRangeParse =
  | { ok: true; tokens: PageRangeToken[]; pages: number[] }
  | { ok: false; error: PdfError };

export function parsePageRange(
  input: string,
  pageCount: number,
): PageRangeParse {
  const compact = input.replace(/\s/g, "");
  if (!compact) return { ok: false, error: { code: "rangeRequired" } };

  const tokens: PageRangeToken[] = [];
  const pages: number[] = [];
  for (const raw of compact.split(/[,，]/)) {
    const single = /^-?\d+$/.exec(raw);
    const range = /^(-?\d+)-(\d*)$/.exec(raw);
    if (!single && !range) {
      return { ok: false, error: { code: "rangeUnrecognized", raw } };
    }

    const start = Number(single?.[0] ?? range?.[1]);
    const end = single ? start : range?.[2] ? Number(range[2]) : pageCount;
    if (start < 1 || end < 1) {
      return { ok: false, error: { code: "rangeStartsAtOne" } };
    }
    if (start > pageCount) {
      return {
        ok: false,
        error: { code: "pageOutOfRange", page: start, pageCount },
      };
    }
    if (end > pageCount) {
      return {
        ok: false,
        error: { code: "pageOutOfRange", page: end, pageCount },
      };
    }
    if (start > end) {
      return {
        ok: false,
        error: { code: "rangeReversed", start, end },
      };
    }

    tokens.push({ raw, start, end });
    for (let page = start; page <= end; page += 1) pages.push(page);
  }
  return { ok: true, tokens, pages };
}

export function toSplitSelection(
  parse: Extract<PageRangeParse, { ok: true }>,
): { merged: number[]; groups: number[][] } {
  const groups = parse.tokens.map(({ start, end }) =>
    Array.from({ length: end - start + 1 }, (_, index) => start + index),
  );
  return {
    merged: [...new Set(groups.flat())].sort((a, b) => a - b),
    groups,
  };
}

export function toReorderSequence(
  parse: Extract<PageRangeParse, { ok: true }>,
): { ok: true; order: number[] } | { ok: false; error: PdfError } {
  const seen = new Set<number>();
  for (const page of parse.pages) {
    if (seen.has(page)) {
      return { ok: false, error: { code: "rangeDuplicate", page } };
    }
    seen.add(page);
  }
  return { ok: true, order: parse.pages };
}

export function formatPageRange(pages: readonly number[]): string {
  const parts: string[] = [];
  for (let index = 0; index < pages.length; index += 1) {
    const start = pages[index];
    let end = start;
    while (index + 1 < pages.length && pages[index + 1] === end + 1) {
      end = pages[++index];
    }
    parts.push(start === end ? String(start) : `${start}-${end}`);
  }
  return parts.join(",");
}
