import { PDFDocument } from "pdf-lib";
import { formatPageRange } from "./page-range";
import { loadPdf } from "./pdf-load";
import type { SplitGrouping, SplitOutput } from "../protocol";

function assertPages(groups: readonly number[][], pageCount: number): void {
  for (const page of groups.flat()) {
    if (!Number.isInteger(page) || page < 1 || page > pageCount) {
      throw new Error(`第 ${page} 页超出范围（共 ${pageCount} 页）`);
    }
  }
}

async function copySelection(
  source: Awaited<ReturnType<typeof loadPdf>>,
  pages: readonly number[],
): Promise<Uint8Array> {
  const output = await PDFDocument.create();
  const copied = await output.copyPages(
    source,
    pages.map((page) => page - 1),
  );
  for (const page of copied) output.addPage(page);
  return output.save();
}

export async function splitPdf(
  bytes: Uint8Array,
  groups: number[][],
  grouping: SplitGrouping,
): Promise<SplitOutput[]> {
  const source = await loadPdf(bytes);
  assertPages(groups, source.getPageCount());
  if (groups.length === 0 || groups.some((group) => group.length === 0)) {
    throw new Error("请至少选择一页");
  }

  if (grouping === "single") {
    const pages = [...new Set(groups.flat())].sort((a, b) => a - b);
    return [{ label: "页面", bytes: await copySelection(source, pages) }];
  }
  return Promise.all(
    groups.map(async (group) => ({
      label: formatPageRange(group),
      bytes: await copySelection(source, group),
    })),
  );
}
