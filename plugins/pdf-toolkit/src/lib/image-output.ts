import { pdfBaseName, uniqueName } from "./pdf-batch";

export function buildPageImageName(
  pdfName: string,
  page: number,
  extension: string,
): string {
  return `${pdfBaseName(pdfName)}-第${page}页.${extension}`;
}

export function buildZipName(pdfName: string): string {
  return `${pdfBaseName(pdfName)}-图片.zip`;
}

type PageBytes = { page: number; bytes: Uint8Array };

/**
 * zip 条目是普通对象，同名键会静默覆盖——那意味着用户少拿到一页却收不到任何提示，
 * 所以这里走 `uniqueName` 兜底而不是信任调用方给的页码不重复。
 */
export function buildZipEntries(
  pdfName: string,
  outputs: readonly PageBytes[],
  extension: string,
): Record<string, Uint8Array> {
  const used = new Set<string>();
  const entries: Record<string, Uint8Array> = {};
  for (const output of outputs) {
    const name = uniqueName(
      buildPageImageName(pdfName, output.page, extension),
      used,
    );
    used.add(name);
    entries[name] = output.bytes;
  }
  return entries;
}
