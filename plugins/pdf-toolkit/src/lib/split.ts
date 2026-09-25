import { pdfError } from "./errors";
import { PDFDocument } from "pdf-lib";
import { formatPageRange } from "./page-range";
import { loadPdf } from "./pdf-load";
import type { SplitGrouping, SplitOutput } from "../protocol";

function assertPages(groups: readonly number[][], pageCount: number): void {
  for (const page of groups.flat()) {
    if (!Number.isInteger(page) || page < 1 || page > pageCount) {
      throw pdfError({ code: "pageOutOfRange", page, pageCount });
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
    throw pdfError({ code: "selectOnePage" });
  }

  if (grouping === "single") {
    const pages = [...new Set(groups.flat())].sort((a, b) => a - b);
    return [
      {
        label: formatPageRange(pages),
        bytes: await copySelection(source, pages),
      },
    ];
  }
  return Promise.all(
    groups.map(async (group) => ({
      label: formatPageRange(group),
      bytes: await copySelection(source, group),
    })),
  );
}
