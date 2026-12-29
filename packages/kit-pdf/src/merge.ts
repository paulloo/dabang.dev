import { PDFDocument } from "pdf-lib";
import { loadPdf } from "./pdf-load";

export async function mergePdfs(
  files: readonly Uint8Array[],
): Promise<Uint8Array> {
  const output = await PDFDocument.create();
  for (const bytes of files) {
    const source = await loadPdf(bytes);
    const pages = await output.copyPages(source, source.getPageIndices());
    for (const page of pages) output.addPage(page);
  }
  return output.save();
}
