import { pdfError } from "./errors";
import { PDFDocument } from "pdf-lib";
import { loadPdf } from "./pdf-load";

export async function reorderPdf(
  bytes: Uint8Array,
  order: readonly number[],
): Promise<Uint8Array> {
  const source = await loadPdf(bytes);
  const pageCount = source.getPageCount();
  if (order.length === 0) throw pdfError({ code: "reorderKeepOnePage" });
  for (const page of order) {
    if (!Number.isInteger(page) || page < 1 || page > pageCount) {
      throw pdfError({ code: "pageOutOfRange", page, pageCount });
    }
  }
  const output = await PDFDocument.create();
  const copied = await output.copyPages(
    source,
    order.map((page) => page - 1),
  );
  for (const page of copied) output.addPage(page);
  return output.save();
}
