/** Worker 端防御：主线程已校验过选择，这里只拦截不该出现的输入。 */
export function assertPageSelection(
  pages: readonly number[],
  pageCount: number,
): void {
  if (pages.length === 0) throw new Error("请至少选择一页");
  for (const page of pages) {
    if (!Number.isInteger(page) || page < 1 || page > pageCount) {
      throw new Error(`第 ${page} 页超出范围（共 ${pageCount} 页）`);
    }
  }
}
