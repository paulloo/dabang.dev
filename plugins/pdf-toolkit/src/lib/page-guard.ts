import { pdfError } from "./errors";
/** Worker 端防御：主线程已校验过选择，这里只拦截不该出现的输入。 */
export function assertPageSelection(
  pages: readonly number[],
  pageCount: number,
): void {
  if (pages.length === 0) throw pdfError({ code: "selectOnePage" });
  for (const page of pages) {
    if (!Number.isInteger(page) || page < 1 || page > pageCount) {
      throw pdfError({ code: "pageOutOfRange", page, pageCount });
    }
  }
}
